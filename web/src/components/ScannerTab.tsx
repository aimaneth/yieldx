"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDown, ChevronLeft, ChevronRight, HelpCircle, Search, X } from "lucide-react";
import {
  CATEGORY_SHORT_LABEL,
  MARKET_CATEGORIES,
  type Hip3Market,
  type MarketCategory,
} from "@/lib/hyperliquid";
import type { CrossVenueArb } from "@/lib/strategies";
import { DottedAreaChart } from "./DottedAreaChart";
import { ExposureTooltip } from "./ExposureTooltip";
import { PoolPairAvatar, TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtCompactUsd, fmtUsd, shortHash, type MarketsPayload } from "./types";

interface ScannerTabProps {
  data: MarketsPayload;
  onSelectYxUsd?: () => void;
  onSelectMarket: (market: Hip3Market) => void;
  onSelectArb: (arb: CrossVenueArb) => void;
  onOpenGuide?: () => void;
}

type FilterId = "all" | "arb" | MarketCategory;
type SortKey = "oi" | "apr" | "vol" | "basis";
type ArbSortKey = "spread" | "oi" | "markDiff";

function buildPageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: Array<number | "..."> = [1];
  if (current > 3) items.push("...");
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) items.push(p);
  if (current < total - 2) items.push("...");
  items.push(total);
  return items;
}

function VolatilitySparkline({ candles }: { candles: Array<{ close: number; timestamp: number }> }) {
  if (candles.length < 2) {
    return (
      <div className="flex h-28 items-center justify-center rounded-xl bg-inset text-xs text-fgMuted">
        Awaiting OHLCV series…
      </div>
    );
  }
  return (
    <DottedAreaChart
      points={candles.map((c) => ({ timestamp: c.timestamp, value: c.close }))}
      tone="mono"
      heightClass="h-28"
      headerLabel="Hourly pool close"
      formatValue={(v) => fmtUsd(v, 4)}
      footerMode="range"
    />
  );
}

export function ScannerTab({
  data,
  onSelectYxUsd,
  onSelectMarket,
  onSelectArb,
  onOpenGuide,
}: ScannerTabProps) {
  const markets = data.hyperliquid.markets;
  const arbs = data.crossVenueArbs;
  const cg = data.coingecko;
  const yxUsd = data.yxUsd;

  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("oi");
  const [arbSortBy, setArbSortBy] = useState<ArbSortKey>("spread");
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const tableTopRef = useRef<HTMLDivElement>(null);

  const isArbMode = filter === "arb";

  const filteredArbs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = arbs.filter((a) => {
      if (!q) return true;
      return (
        a.canonicalSymbol.toLowerCase().includes(q) ||
        a.longLeg.coin.toLowerCase().includes(q) ||
        a.shortLeg.coin.toLowerCase().includes(q) ||
        a.longLeg.dex.toLowerCase().includes(q) ||
        a.shortLeg.dex.toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (arbSortBy === "oi") return b.minOiUsd - a.minOiUsd;
      if (arbSortBy === "markDiff") return Math.abs(b.markSpreadBps) - Math.abs(a.markSpreadBps);
      if (b.netSpreadAprPct !== a.netSpreadAprPct) return b.netSpreadAprPct - a.netSpreadAprPct;
      return b.minOiUsd - a.minOiUsd;
    });
    return sorted;
  }, [arbs, query, arbSortBy]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (filter !== "all" && filter !== "arb" && m.category !== filter) return false;
      if (q) {
        return (
          m.symbol.toLowerCase().includes(q) ||
          m.coin.toLowerCase().includes(q) ||
          m.dex.toLowerCase().includes(q) ||
          CATEGORY_SHORT_LABEL[m.category].toLowerCase().includes(q)
        );
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "apr") return b.fundingAprPct - a.fundingAprPct;
      if (sortBy === "vol") return b.dayNtlVlm - a.dayNtlVlm;
      if (sortBy === "basis") return Math.abs(b.basisBps) - Math.abs(a.basisBps);
      return b.openInterestUsd - a.openInterestUsd;
    });
    return sorted;
  }, [markets, filter, query, sortBy]);

  const showPinnedYxUsd =
    !isArbMode &&
    page === 1 &&
    (filter === "all" || "yxusd auto meta".includes(query.trim().toLowerCase())) &&
    (!query.trim() || "yxusd auto vault yieldx".includes(query.trim().toLowerCase()));

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleMarkets = filtered.slice(startIdx, startIdx + pageSize);
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  const totalOi = markets.reduce((acc, x) => acc + x.openInterestUsd, 0);

  function selectFilter(next: FilterId) {
    setFilter(next);
    setPage(1);
  }

  function toggleSort(next: SortKey) {
    setSortBy(next);
    setPage(1);
  }

  function goToPage(next: number) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    tableTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-8">
      {/* Unboxed Morpho-style Vaults Hero */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-[40px] sm:leading-none">
              Vaults
            </h1>
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                aria-label="How YieldX vaults work"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-fgMuted transition hover:text-fg"
              >
                <HelpCircle className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
          <p className="mt-2 text-sm text-fgMuted">
            Earn 24/7 delta-neutral funding yield across Elysium and Hyperliquid.
          </p>
        </div>

        <div className="inline-flex self-start items-center gap-2.5 rounded-full bg-surface px-4 py-2 text-xs sm:self-auto">
          <span className="text-fgMuted">Total Open Interest</span>
          <span className="font-mono font-medium text-fg tabular-nums">{fmtUsd(totalOi)}</span>
        </div>
      </div>

      {/* Unified Morpho Vaults Table Card */}
      <div ref={tableTopRef} className="overflow-hidden rounded-2xl bg-surface">
        {/* Single Compact Borderless Toolbar */}
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="scroll-fade-r flex min-w-0 items-center gap-1 overflow-x-auto no-scrollbar pr-6">
            {(
              [
                { id: "all", label: "All" },
                { id: "arb", label: `Funding Arb (${arbs.length})` },
                ...MARKET_CATEGORIES.map((c) => ({ id: c.id as FilterId, label: c.shortLabel })),
              ] as Array<{ id: FilterId; label: string }>
            ).map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectFilter(item.id)}
                  className={`h-7 shrink-0 rounded-lg px-2.5 text-xs font-medium transition ${
                    active ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex w-full items-center gap-2 rounded-full bg-inset px-3.5 py-1.5 sm:w-56 sm:shrink-0">
            <Search className="h-3.5 w-3.5 shrink-0 text-fgMuted" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Filter vaults"
              className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fgMuted outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setPage(1);
                }}
                aria-label="Clear filter"
                className="text-fgMuted hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {isArbMode ? (
          <>
            {/* Mobile Arb List */}
            <div className="px-3 pb-3 md:hidden">
              <table className="w-full border-separate border-spacing-y-1 text-left">
                <thead>
                  <tr className="text-[10px] font-medium text-fgMuted">
                    <th className="px-2.5 py-1.5">Vault</th>
                    <th className="px-2 py-1.5 text-right">OI</th>
                    <th className="px-2.5 py-1.5 text-right">APR</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {filteredArbs.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onSelectArb(a)}
                      className="cursor-pointer bg-row transition active:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-2.5 py-3">
                        <div className="flex items-center gap-2.5">
                          <TokenAvatar src={a.logoUrl} symbol={a.canonicalSymbol} size={24} />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-fg">{a.canonicalSymbol} Arb</div>
                            <div className="font-mono text-[10px] uppercase text-fgMuted">
                              {a.longLeg.dex} ↔ {a.shortLeg.dex}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-[11px] text-fgSecondary">
                        {fmtCompactUsd(a.minOiUsd)}
                      </td>
                      <td className="rounded-r-xl px-2.5 py-3 text-right font-mono text-xs font-medium text-fg">
                        +{a.netSpreadAprPct.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Desktop Arb Table */}
            <div className="hidden max-h-[580px] overflow-auto overscroll-y-contain px-4 pb-4 md:block sm:px-6">
              <table className="w-full border-separate border-spacing-y-1 text-left text-xs">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="text-[11px] font-medium text-fgMuted">
                    <th className="px-3 py-2.5">Vault</th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setArbSortBy("oi")}
                        className="inline-flex items-center gap-1 hover:text-fg"
                      >
                        Min OI
                        {arbSortBy === "oi" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setArbSortBy("markDiff")}
                        className="inline-flex items-center gap-1 hover:text-fg"
                      >
                        Mark Parity
                        {arbSortBy === "markDiff" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                    <th className="px-3 py-2.5">Venues</th>
                    <th className="px-3 py-2.5">Strategy</th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setArbSortBy("spread")}
                        className="inline-flex items-center gap-1 hover:text-fg"
                      >
                        Net APR
                        {arbSortBy === "spread" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {filteredArbs.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onSelectArb(a)}
                      className="h-16 cursor-pointer bg-row transition hover:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-3">
                        <div className="flex items-center gap-3">
                          <TokenAvatar src={a.logoUrl} symbol={a.canonicalSymbol} size={26} />
                          <span className="text-[13px] font-medium text-fg">
                            {a.canonicalSymbol} Cross-Venue Arb
                          </span>
                        </div>
                      </td>
                      <td className="px-3 text-right font-mono">
                        <div className="text-[13px] text-fg">{fmtCompactUsd(a.minOiUsd)}</div>
                        <span className="inline-block rounded bg-inset px-1.5 py-0.5 text-[10px] text-fgMuted">
                          Cap {fmtCompactUsd(a.safeLegCapUsd)}
                        </span>
                      </td>
                      <td className="px-3 text-right font-mono text-[13px] text-fgSecondary">
                        {Math.abs(a.markSpreadBps).toFixed(1)} bps
                      </td>
                      <td className="px-3 font-mono text-[11px] uppercase text-fgSecondary">
                        {a.longLeg.dex} ↔ {a.shortLeg.dex}
                      </td>
                      <td className="px-3 text-xs text-fgMuted">
                        {CATEGORY_SHORT_LABEL[a.category]} Arb
                      </td>
                      <td className="rounded-r-xl px-3 text-right font-mono text-[13px] font-medium text-fg">
                        +{a.netSpreadAprPct.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredArbs.length === 0 && (
              <div className="px-6 py-14 text-center text-xs text-fgMuted">
                No funding arbitrage vaults match your filter.
              </div>
            )}
          </>
        ) : (
          <>
            {/* Compact 3-Column Mobile Vaults Table */}
            <div className="px-3 pb-3 md:hidden">
              <table className="w-full border-separate border-spacing-y-1 text-left">
                <thead>
                  <tr className="text-[10px] font-medium text-fgMuted">
                    <th className="px-2.5 py-1.5">Vault</th>
                    <th className="px-2 py-1.5 text-right">OI</th>
                    <th className="px-2.5 py-1.5 text-right">APR</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {showPinnedYxUsd && onSelectYxUsd && (
                    <tr
                      onClick={onSelectYxUsd}
                      className="cursor-pointer bg-row transition active:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-2.5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                            <YieldXLogo className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-fg">yxUSD Auto Vault</div>
                            <div className="text-[10px] text-fgMuted">
                              {yxUsd.activeSleevesCount} sleeves · Auto
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-[11px] text-fgSecondary">
                        {fmtCompactUsd(yxUsd.totalUnderlyingOiUsd)}
                      </td>
                      <td className="rounded-r-xl px-2.5 py-3 text-right font-mono text-xs font-medium text-success">
                        +{yxUsd.blendedAprPct.toFixed(2)}%
                      </td>
                    </tr>
                  )}
                  {visibleMarkets.map((m) => (
                    <tr
                      key={m.coin}
                      onClick={() => onSelectMarket(m)}
                      className="cursor-pointer bg-row transition active:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-2.5 py-3">
                        <div className="flex items-center gap-2.5">
                          <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={24} />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-fg">{m.symbol}</div>
                            <div className="text-[10px] text-fgMuted">
                              {CATEGORY_SHORT_LABEL[m.category]} · {m.dex}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-right font-mono text-[11px] text-fgSecondary">
                        {fmtCompactUsd(m.openInterestUsd)}
                      </td>
                      <td
                        className={`rounded-r-xl px-2.5 py-3 text-right font-mono text-xs font-medium ${
                          m.fundingAprPct > 0
                            ? "text-fg"
                            : m.fundingAprPct < 0
                              ? "text-danger"
                              : "text-fgMuted"
                        }`}
                      >
                        {m.fundingAprPct > 0 ? "+" : ""}
                        {(m.fundingAprPct * 0.5).toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Desktop Morpho-Grade Table (Virtualized Feel via Bounded Scroll + Sticky Header) */}
            <div className="hidden max-h-[580px] overflow-auto overscroll-y-contain px-4 pb-2 md:block sm:px-6">
              <table className="w-full border-separate border-spacing-y-1 text-left text-xs">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="text-[11px] font-medium text-fgMuted">
                    <th className="px-3 py-2.5">Vault</th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("oi")}
                        className={`inline-flex items-center gap-1 transition hover:text-fg ${
                          sortBy === "oi" ? "text-fg" : ""
                        }`}
                      >
                        Open Interest
                        {sortBy === "oi" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("basis")}
                        className={`inline-flex items-center gap-1 transition hover:text-fg ${
                          sortBy === "basis" ? "text-fg" : ""
                        }`}
                      >
                        Mark / Basis
                        {sortBy === "basis" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                    <th className="py-2.5 pl-8 pr-3">Exposure</th>
                    <th className="px-3 py-2.5">Strategy</th>
                    <th className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleSort("apr")}
                        className={`inline-flex items-center gap-1 transition hover:text-fg ${
                          sortBy === "apr" ? "text-fg" : ""
                        }`}
                      >
                        Net APR
                        {sortBy === "apr" && <ArrowDown className="h-3 w-3" />}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {showPinnedYxUsd && onSelectYxUsd && (
                    <tr
                      onClick={onSelectYxUsd}
                      className="h-16 cursor-pointer bg-row transition hover:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                            <YieldXLogo className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-medium text-fg">
                              YieldX yxUSD
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-right font-mono">
                        <div className="text-[13px] text-fg">
                          {fmtCompactUsd(yxUsd.totalUnderlyingOiUsd)}
                        </div>
                        <span className="inline-block rounded bg-inset px-1.5 py-0.5 text-[10px] text-fgMuted">
                          Cap {fmtCompactUsd(yxUsd.totalSafeCapacityUsd)}
                        </span>
                      </td>
                      <td className="px-3 text-right font-mono text-[13px] text-fgSecondary">
                        $1.00
                      </td>
                      <td className="py-3 pl-8 pr-3">
                        <ExposureTooltip
                          sleeves={yxUsd.sleeves}
                          avatarSize={18}
                          ringBgClass="bg-surface"
                          align="center"
                        />
                      </td>
                      <td className="px-3 text-xs text-fgSecondary">Auto-Rotating</td>
                      <td className="rounded-r-xl px-3 text-right font-mono text-[13px] font-medium text-success">
                        +{yxUsd.blendedAprPct.toFixed(2)}%
                      </td>
                    </tr>
                  )}

                  {visibleMarkets.map((m) => (
                    <tr
                      key={m.coin}
                      onClick={() => onSelectMarket(m)}
                      className="h-16 cursor-pointer bg-row transition hover:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-3">
                        <div className="flex items-center gap-3">
                          <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={26} />
                          <div className="min-w-0 truncate">
                            <span className="text-[13px] font-medium text-fg">{m.symbol}</span>
                            <span className="ml-2 text-xs text-fgMuted">
                              {m.mainnetReady ? "WHYPE" : m.coin}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 text-right font-mono">
                        <div className="text-[13px] text-fg">{fmtCompactUsd(m.openInterestUsd)}</div>
                        <span className="inline-block rounded bg-inset px-1.5 py-0.5 text-[10px] text-fgMuted">
                          {fmtCompactUsd(m.dayNtlVlm)} 24h
                        </span>
                      </td>
                      <td className="px-3 text-right font-mono">
                        <div className="text-[13px] text-fg">
                          {fmtUsd(m.markPx, m.markPx < 1 ? 4 : 2)}
                        </div>
                        <div className="text-[10px] text-fgMuted">
                          {m.basisBps >= 0 ? "+" : "−"}
                          {Math.abs(m.basisBps).toFixed(1)} bps
                        </div>
                      </td>
                      <td className="py-3 pl-8 pr-3 text-xs text-fgSecondary">
                        {CATEGORY_SHORT_LABEL[m.category]}
                        <span className="ml-1.5 font-mono text-[10px] uppercase text-fgMuted">
                          {m.dex}
                        </span>
                      </td>
                      <td className="px-3 text-xs text-fgMuted">Basis Vault</td>
                      <td
                        className={`rounded-r-xl px-3 text-right font-mono text-[13px] font-medium ${
                          m.fundingAprPct < 0 ? "text-danger" : "text-fg"
                        }`}
                      >
                        {m.fundingAprPct > 0 ? "+" : ""}
                        {(m.fundingAprPct * 0.5).toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filtered.length === 0 && (
              <div className="px-6 py-14 text-center text-xs text-fgMuted">
                No vaults match your filter.
              </div>
            )}

            {filtered.length > pageSize && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
                <span className="font-mono text-[11px] text-fgMuted tabular-nums">
                  {startIdx + 1}–{endIdx} of {filtered.length}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goToPage(safePage - 1)}
                    disabled={safePage <= 1}
                    aria-label="Previous page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-inset text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>

                  {pageNumbers.map((item, idx) =>
                    item === "..." ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-1 font-mono text-[11px] text-fgMuted"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => goToPage(item)}
                        aria-current={item === safePage ? "page" : undefined}
                        className={`h-8 min-w-[32px] rounded-lg px-2 font-mono text-[11px] font-medium tabular-nums transition ${
                          item === safePage
                            ? "bg-elevated text-fg"
                            : "text-fgMuted hover:bg-inset hover:text-fg"
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => goToPage(safePage + 1)}
                    disabled={safePage >= totalPages}
                    aria-label="Next page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-inset text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Quiet Secondary Diagnostics Section Below Fold */}
      <div className="grid min-w-0 gap-4 pt-2 lg:grid-cols-12">
        <div className="min-w-0 rounded-2xl bg-surface p-4 sm:p-6 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-medium text-fg">Elysium Liquidity Pools</h2>
              <p className="mt-0.5 text-xs text-fgMuted">
                {fmtCompactUsd(cg.totalLiquidityUsd)} across {cg.pools.length} pools · {cg.dexes.length} venues
              </p>
            </div>
            <span className="text-[11px] text-fgMuted">Data by CoinGecko API</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-y-1 text-left text-xs">
              <thead>
                <tr className="text-[10px] font-medium text-fgMuted">
                  <th className="px-3 py-1.5">Pool</th>
                  <th className="hidden px-2 py-1.5 sm:table-cell">DEX</th>
                  <th className="px-2 py-1.5 text-right">Reserve</th>
                  <th className="px-3 py-1.5 text-right">24h Vol</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {cg.pools.slice(0, 6).map((p) => (
                  <tr key={p.poolId} className="bg-row transition hover:bg-rowHover">
                    <td className="rounded-l-xl px-3 py-2.5 font-sans font-medium text-fg">
                      <div className="flex items-center gap-2.5">
                        <PoolPairAvatar
                          baseSrc={p.baseLogoUrl}
                          baseSymbol={p.baseSymbol}
                          quoteSrc={p.quoteLogoUrl}
                          quoteSymbol={p.quoteSymbol}
                          size={20}
                        />
                        <span className="max-w-[160px] truncate sm:max-w-none">{p.name}</span>
                      </div>
                    </td>
                    <td className="hidden px-2 py-2.5 font-sans text-[11px] text-fgMuted sm:table-cell">
                      {p.dexId}
                    </td>
                    <td className="px-2 py-2.5 text-right text-fg">{fmtCompactUsd(p.reserveUsd)}</td>
                    <td className="rounded-r-xl px-3 py-2.5 text-right text-fgMuted">
                      {fmtCompactUsd(p.volume24hUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="rounded-2xl bg-surface p-4 sm:p-6">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-sm font-medium text-fg">24h Realized Volatility</h2>
              <span className="font-mono text-xs text-fgSecondary tabular-nums">
                {cg.realizedVol24hPct}% · {cg.realizedVol1hBps} bps/1h
              </span>
            </div>
            <p className="mb-3 text-xs text-fgMuted">{cg.topPoolName}</p>
            <VolatilitySparkline candles={cg.ohlcv} />
          </div>

          <div className="rounded-2xl bg-surface p-4 sm:p-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium text-fg">Recent Trade Tape</h2>
              <span className="font-mono text-xs text-fgMuted tabular-nums">
                B/S <span className="text-fg">{cg.buySellRatio}×</span>
              </span>
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto font-mono text-[11px] tabular-nums">
              {cg.trades.slice(0, 6).map((t, idx) => (
                <div
                  key={`${t.txHash}-${idx}`}
                  className="flex items-center justify-between rounded-lg bg-inset px-3 py-1.5"
                >
                  <span className={t.kind === "buy" ? "text-success" : "text-danger"}>
                    {t.kind.toUpperCase()}
                  </span>
                  <span className="text-fg">{fmtUsd(t.volumeUsd, 2)}</span>
                  <span className="text-fgMuted">{shortHash(t.txHash, 5, 3)}</span>
                </div>
              ))}
              {cg.trades.length === 0 && (
                <div className="py-5 text-center text-xs text-fgMuted">No recent trades.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
