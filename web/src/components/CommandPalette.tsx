"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Search, Star, X } from "lucide-react";
import { CATEGORY_SHORT_LABEL } from "@/lib/hyperliquid";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtCompactUsd, type MarketsPayload } from "./types";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  data: MarketsPayload;
  watchlist: string[];
  onToggleWatchlist: (id: string) => void;
  onSelectVault: (coin: string) => void;
}

interface PaletteEntry {
  id: string;
  section: "Flagship" | "Saved" | "Funding Arb" | "Markets";
  title: string;
  subtitle: string;
  apr: number;
  logoUrl?: string;
  useBrandIcon?: boolean;
  badge?: string;
}

export function CommandPalette({
  open,
  onClose,
  data,
  watchlist,
  onToggleWatchlist,
  onSelectVault,
}: CommandPaletteProps) {
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      document.body.style.overflow = prevOverflow;
      clearTimeout(timer);
    };
  }, [open]);

  const watchSet = useMemo(() => new Set(watchlist), [watchlist]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    const metaMatches =
      !q ||
      "yxusd auto rotating meta dollar yieldx".includes(q) ||
      q.includes("yxusd");

    if (metaMatches) {
      list.push({
        id: "yxUSD",
        section: "Flagship",
        title: "yxUSD Auto Vault",
        subtitle: `Auto-rotating across ${data.yxUsd.activeSleevesCount} sleeves`,
        apr: data.yxUsd.blendedAprPct,
        useBrandIcon: true,
        badge: "AUTO",
      });
    }

    if (!q && watchlist.length > 0) {
      for (const id of watchlist) {
        if (id === "yxUSD") continue;
        if (id.startsWith("arb:")) {
          const arb = data.crossVenueArbs.find((a) => a.id === id);
          if (!arb) continue;
          list.push({
            id: arb.id,
            section: "Saved",
            title: `${arb.canonicalSymbol} Arb`,
            subtitle: `${arb.longLeg.dex} ↔ ${arb.shortLeg.dex} · Min OI ${fmtCompactUsd(arb.minOiUsd)}`,
            apr: arb.netSpreadAprPct,
            logoUrl: arb.logoUrl,
            badge: "ARB",
          });
        } else {
          const m = data.hyperliquid.markets.find((x) => x.coin === id);
          if (!m) continue;
          list.push({
            id: m.coin,
            section: "Saved",
            title: m.symbol,
            subtitle: `${CATEGORY_SHORT_LABEL[m.category]} · ${m.dex} · OI ${fmtCompactUsd(m.openInterestUsd)}`,
            apr: m.fundingAprPct,
            logoUrl: m.logoUrl,
          });
        }
      }
    }

    const arbMatches = data.crossVenueArbs
      .filter((a) => {
        if (!q) return true;
        return (
          a.canonicalSymbol.toLowerCase().includes(q) ||
          a.longLeg.coin.toLowerCase().includes(q) ||
          a.shortLeg.coin.toLowerCase().includes(q) ||
          a.longLeg.dex.toLowerCase().includes(q) ||
          a.shortLeg.dex.toLowerCase().includes(q) ||
          "arb arbitrage funding spread".includes(q)
        );
      })
      .slice(0, q ? 8 : 4);

    for (const a of arbMatches) {
      list.push({
        id: a.id,
        section: "Funding Arb",
        title: `${a.canonicalSymbol} Cross-Venue Arb`,
        subtitle: `Long ${a.longLeg.coin} · Short ${a.shortLeg.coin}`,
        apr: a.netSpreadAprPct,
        logoUrl: a.logoUrl,
        badge: "ARB",
      });
    }

    const marketMatches = data.hyperliquid.markets
      .filter((m) => {
        if (!q) return true;
        return (
          m.symbol.toLowerCase().includes(q) ||
          m.coin.toLowerCase().includes(q) ||
          m.dex.toLowerCase().includes(q) ||
          CATEGORY_SHORT_LABEL[m.category].toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.openInterestUsd - a.openInterestUsd)
      .slice(0, q ? 10 : 6);

    for (const m of marketMatches) {
      list.push({
        id: m.coin,
        section: "Markets",
        title: m.symbol,
        subtitle: `${CATEGORY_SHORT_LABEL[m.category]} · ${m.dex} · OI ${fmtCompactUsd(m.openInterestUsd)}`,
        apr: m.fundingAprPct,
        logoUrl: m.logoUrl,
      });
    }

    return list;
  }, [data, query, watchlist]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(entries.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && entries[activeIndex]) {
        e.preventDefault();
        onSelectVault(entries[activeIndex].id);
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, entries, activeIndex, onClose, onSelectVault]);

  if (!mounted || !open) return null;

  let lastSection = "";

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-black/60 px-3 pt-14 backdrop-blur-sm sm:pt-24"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search vaults and markets"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 bg-inset px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-fgMuted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search yxUSD, arb pairs, or ${data.hyperliquid.markets.length} markets...`}
            className="min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-fgMuted outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="rounded-lg p-1 text-fgMuted hover:text-fg"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-surface px-2 py-1 font-mono text-[10px] text-fgMuted transition hover:text-fg"
          >
            ESC
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          {entries.length === 0 ? (
            <div className="py-12 text-center text-xs text-fgMuted">
              No vaults, arb pairs, or markets match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="space-y-1">
              {entries.map((item, idx) => {
                const showHeader = item.section !== lastSection;
                lastSection = item.section;
                const active = idx === activeIndex;
                const starred = watchSet.has(item.id);
                return (
                  <div key={`${item.section}-${item.id}`}>
                    {showHeader && (
                      <div className="px-3 pb-1 pt-2.5 text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                        {item.section}
                      </div>
                    )}
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onSelectVault(item.id);
                        onClose();
                      }}
                      className={`flex w-full min-w-0 items-center justify-between gap-2.5 rounded-2xl px-3 py-2.5 text-left transition ${
                        active ? "bg-elevated" : "hover:bg-inset"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {item.useBrandIcon ? (
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                            <YieldXLogo className="h-3.5 w-3.5" />
                          </div>
                        ) : (
                          <TokenAvatar src={item.logoUrl} symbol={item.title} size={28} />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-fg">
                              {item.title}
                            </span>
                            {item.badge && (
                              <span className="shrink-0 rounded bg-inset px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase text-fgSecondary">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10px] text-fgMuted">{item.subtitle}</div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`font-mono text-xs font-medium tabular-nums ${
                            item.apr > 0
                              ? "text-success"
                              : item.apr < 0
                                ? "text-danger"
                                : "text-fgMuted"
                          }`}
                        >
                          {item.apr > 0 ? "+" : ""}
                          {item.apr.toFixed(1)}%
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={starred ? "Remove from watchlist" : "Save to watchlist"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleWatchlist(item.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.stopPropagation();
                              onToggleWatchlist(item.id);
                            }
                          }}
                          className={`rounded-lg p-1 transition hover:bg-inset ${
                            starred ? "text-fg" : "text-fgMuted hover:text-fg"
                          }`}
                        >
                          <Star className={`h-3.5 w-3.5 ${starred ? "fill-current" : ""}`} />
                        </span>
                        <ArrowRight className="hidden h-3 w-3 text-fgMuted sm:block" />
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="hidden items-center justify-between bg-inset px-4 py-2 text-[10px] text-fgMuted sm:flex">
          <span>Use ↑↓ to navigate · Enter to open</span>
          <span className="font-mono">⌘K or /</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
