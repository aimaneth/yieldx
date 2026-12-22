"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import {
  CATEGORY_SHORT_LABEL,
  MARKET_CATEGORIES,
  type Hip3Market,
  type MarketCategory,
} from "@/lib/hyperliquid";
import type { CrossVenueArb } from "@/lib/strategies";
import { DottedAreaChart } from "./DottedAreaChart";
import { PoolPairAvatar, TokenAvatar } from "./TokenAvatar";
import { fmtCompactUsd, fmtUsd, shortHash, type MarketsPayload } from "./types";

interface ScannerTabProps {
  data: MarketsPayload;
  onSelectMarket: (market: Hip3Market) => void;
  onSelectArb: (arb: CrossVenueArb) => void;
}

type ViewMode = "perps" | "arb";
type CategoryFilter = "all" | MarketCategory;
type SortKey = "oi" | "apr" | "vol" | "basis";
type ArbSortKey = "spread" | "oi" | "markDiff";
type PageSize = 15 | 20 | 50;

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

export function ScannerTab({ data, onSelectMarket, onSelectArb }: ScannerTabProps) {
  const markets = data.hyperliquid.markets;
  const arbs = data.crossVenueArbs;
  const cg = data.coingecko;

  const [viewMode, setViewMode] = useState<ViewMode>("perps");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("oi");
  const [arbSortBy, setArbSortBy] = useState<ArbSortKey>("spread");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(20);
  const tableTopRef = useRef<HTMLDivElement>(null);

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

  const counts = useMemo(() => {
    const map: Record<CategoryFilter, number> = {
      all: markets.length,
      stocks: 0,
      crypto: 0,
      indices: 0,
      commodities: 0,
      preipo: 0,
    };
    for (const m of markets) {
      map[m.category] = (map[m.category] ?? 0) + 1;
    }
    return map;
  }, [markets]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = markets.filter((m) => {
      if (category !== "all" && m.category !== category) return false;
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
  }, [markets, category, query, sortBy]);

  const filteredOi = useMemo(
    () => filtered.reduce((acc, m) => acc + m.openInterestUsd, 0),
    [filtered]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleMarkets = filtered.slice(startIdx, startIdx + pageSize);
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const pageNumbers = buildPageNumbers(safePage, totalPages);

  const liquidMarkets = markets.filter((x) => x.openInterestUsd >= 10_000_000);
  const topApr = (liquidMarkets.length > 0 ? liquidMarkets : markets).reduce(
    (m, x) => Math.max(m, x.fundingAprPct),
    0
  );
  const totalOi = markets.reduce((acc, x) => acc + x.openInterestUsd, 0);
  const hurdleBps = data.regime.minBasisHurdleBps + Math.round(cg.realizedVol1hBps / 10);

  function selectCategory(next: CategoryFilter) {
    setCategory(next);
    setPage(1);
  }

  function goToPage(next: number) {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    tableTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Horizontal KPI Strip on Mobile (keeps 6-7 rows visible above bottom nav) */}
      <div className="scroll-fade-r -mx-1 flex gap-2 overflow-x-auto no-scrollbar px-1 pr-6 md:hidden">
        <div className="shrink-0 rounded-xl bg-surface px-3.5 py-2.5">
          <div className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
            Top Liquid APR
          </div>
          <div
            className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
              topApr > 0 ? "text-success" : "text-fg"
            }`}
          >
            {topApr > 0 ? "+" : ""}
            {topApr.toFixed(2)}%
          </div>
        </div>
        <div className="shrink-0 rounded-xl bg-surface px-3.5 py-2.5">
          <div className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
            Elysium Liq
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-fg tabular-nums">
            {fmtCompactUsd(cg.totalLiquidityUsd)}
          </div>
        </div>
        <div className="shrink-0 rounded-xl bg-surface px-3.5 py-2.5">
          <div className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
            Total OI
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-fg tabular-nums">
            {fmtCompactUsd(totalOi)}
          </div>
        </div>
        <div className="shrink-0 rounded-xl bg-surface px-3.5 py-2.5">
          <div className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
            Basis Hurdle
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-fg tabular-nums">
            {hurdleBps} bps
          </div>
        </div>
      </div>

      {/* Full KPI Grid on Tablet & Desktop */}
      <div className="hidden grid-cols-2 gap-4 md:grid lg:grid-cols-4">
        <div className="rounded-2xl bg-surface p-6">
          <div className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
            Top Liquid APR
          </div>
          <div
            className={`mt-2.5 font-mono text-3xl font-medium tracking-tight tabular-nums ${
              topApr > 0 ? "text-success" : "text-fg"
            }`}
          >
            {topApr > 0 ? "+" : ""}
            {topApr.toFixed(2)}%
          </div>
          <p className="mt-1 truncate text-xs text-fgMuted">
            OI ≥ $10M · annualized
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-6">
          <div className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
            Elysium Liquidity
          </div>
          <div className="mt-2.5 font-mono text-3xl font-medium tracking-tight text-fg tabular-nums">
            {fmtCompactUsd(cg.totalLiquidityUsd)}
          </div>
          <p className="mt-1 truncate text-xs text-fgMuted">
            {cg.pools.length} pools · {cg.dexes.length} DEXs
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-6">
          <div className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
            Total Market OI
          </div>
          <div className="mt-2.5 font-mono text-3xl font-medium tracking-tight text-fg tabular-nums">
            {fmtCompactUsd(totalOi)}
          </div>
          <p className="mt-1 truncate text-xs text-fgMuted">
            {markets.length} active markets
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-6">
          <div className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
            Basis Hurdle
          </div>
          <div className="mt-2.5 font-mono text-3xl font-medium tracking-tight text-fg tabular-nums">
            {hurdleBps} <span className="text-base text-fgMuted">bps</span>
          </div>
          <p className="mt-1 truncate text-xs text-fgMuted">
            {data.regime.label}
          </p>
        </div>
      </div>

      {/* All Perpetual Markets & Cross-Venue Funding Arb Explorer */}
      <div ref={tableTopRef} className="rounded-2xl bg-surface p-3.5 sm:p-6">
        <div className="mb-3 flex flex-col gap-2.5 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
            <div>
              <h2 className="text-sm font-medium text-fg">
                {viewMode === "perps" ? "All Perpetual Markets" : "Cross-HIP-3 Funding Arb"}
              </h2>
              <p className="mt-0.5 text-[11px] text-fgMuted sm:text-xs">
                {viewMode === "perps"
                  ? `${filtered.length} markets · ${fmtCompactUsd(filteredOi)} OI`
                  : `${filteredArbs.length} parity-verified pairs · zero spot pool required`}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-inset px-2.5 py-1 text-[10px] text-fgSecondary sm:hidden">
              {data.hyperliquid.cached ? "Cached 12s" : "Live"}
            </span>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="grid w-full grid-cols-2 gap-1 rounded-xl bg-inset p-1 sm:inline-flex sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setViewMode("perps");
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition sm:py-1 ${
                  viewMode === "perps" ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                }`}
              >
                Perpetuals ({markets.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode("arb");
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition sm:py-1 ${
                  viewMode === "arb" ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                }`}
              >
                Funding Arb ({arbs.length})
              </button>
            </div>
            <span className="hidden rounded-full bg-inset px-3 py-1 text-[11px] text-fgSecondary sm:inline">
              {data.hyperliquid.cached ? "Cached 12s" : "Live"}
            </span>
          </div>
        </div>

        {viewMode === "arb" ? (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex w-full min-w-0 items-center gap-2 rounded-xl bg-inset px-3 py-2 sm:w-auto sm:max-w-xs sm:flex-1">
                <Search className="h-3.5 w-3.5 shrink-0 text-fgMuted" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search arb asset or venue..."
                  className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fgMuted outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="text-fgMuted hover:text-fg"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 rounded-xl bg-inset p-1">
                {(
                  [
                    ["spread", "Spread"],
                    ["oi", "Min OI"],
                    ["markDiff", "Mark Diff"],
                  ] as Array<[ArbSortKey, string]>
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setArbSortBy(k)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-medium transition ${
                      arbSortBy === k ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Compact 3-Column Mobile Arb Table */}
            <div className="-mx-1 overflow-x-auto px-1 md:hidden">
              <table className="w-full border-separate border-spacing-y-1 text-left">
                <thead>
                  <tr className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
                    <th className="px-2.5 py-1">Asset</th>
                    <th className="px-2 py-1 text-right">Legs APR</th>
                    <th className="px-2.5 py-1 text-right">Net Spread</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {filteredArbs.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onSelectArb(a)}
                      className="cursor-pointer bg-row transition active:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-2.5 py-2.5">
                        <div className="flex items-center gap-2">
                          <TokenAvatar src={a.logoUrl} symbol={a.canonicalSymbol} size={22} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-fg">{a.canonicalSymbol}</div>
                            <div className="font-mono text-[9px] uppercase text-fgMuted">
                              {a.longLeg.dex} ↔ {a.shortLeg.dex} · {fmtCompactUsd(a.minOiUsd)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono text-[10px]">
                        <div className="text-fgSecondary">
                          L {a.longLeg.fundingAprPct > 0 ? "+" : ""}
                          {a.longLeg.fundingAprPct.toFixed(1)}%
                        </div>
                        <div className="text-fgMuted">
                          S {a.shortLeg.fundingAprPct > 0 ? "+" : ""}
                          {a.shortLeg.fundingAprPct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="rounded-r-xl px-2.5 py-2.5 text-right font-mono">
                        <div
                          className={`text-xs font-semibold ${
                            a.netSpreadAprPct > 0 ? "text-success" : "text-fgMuted"
                          }`}
                        >
                          +{a.netSpreadAprPct.toFixed(2)}%
                        </div>
                        <div className="text-[10px] text-fgMuted">
                          {Math.abs(a.markSpreadBps).toFixed(1)} bps
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Desktop 7-Column Arb Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                    <th className="px-4 py-2">Asset</th>
                    <th className="px-3 py-2 text-right">Long Venue</th>
                    <th className="px-3 py-2 text-right">Short Venue</th>
                    <th className="px-3 py-2 text-right">Net Spread APR</th>
                    <th className="px-3 py-2 text-right">Mark Diff</th>
                    <th className="px-3 py-2 text-right">Min OI</th>
                    <th className="px-4 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {filteredArbs.map((a) => (
                    <tr
                      key={a.id}
                      onClick={() => onSelectArb(a)}
                      className="cursor-pointer bg-row transition hover:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-4 py-3 font-sans">
                        <div className="flex items-center gap-3">
                          <TokenAvatar src={a.logoUrl} symbol={a.canonicalSymbol} size={28} />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-fg">{a.canonicalSymbol}</span>
                              <span className="rounded-md bg-inset px-1.5 py-0.5 text-[9px] text-fgMuted">
                                {CATEGORY_SHORT_LABEL[a.category]}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] uppercase text-fgMuted">
                              {a.longLeg.dex} ↔ {a.shortLeg.dex}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="text-fg">{a.longLeg.coin}</div>
                        <div
                          className={`text-[10px] ${
                            a.longLeg.fundingAprPct < 0 ? "text-success" : "text-fgMuted"
                          }`}
                        >
                          {a.longLeg.fundingAprPct > 0 ? "+" : ""}
                          {a.longLeg.fundingAprPct.toFixed(2)}%
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <div className="text-fg">{a.shortLeg.coin}</div>
                        <div
                          className={`text-[10px] ${
                            a.shortLeg.fundingAprPct > 0 ? "text-success" : "text-fgMuted"
                          }`}
                        >
                          {a.shortLeg.fundingAprPct > 0 ? "+" : ""}
                          {a.shortLeg.fundingAprPct.toFixed(2)}%
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-semibold ${
                          a.netSpreadAprPct > 0 ? "text-success" : "text-fgMuted"
                        }`}
                      >
                        +{a.netSpreadAprPct.toFixed(2)}%
                        <div className="text-[9px] font-normal text-fgMuted">
                          Gross +{a.grossSpreadAprPct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right text-fgSecondary">
                        {a.markSpreadBps >= 0 ? "+" : "−"}
                        {Math.abs(a.markSpreadBps).toFixed(1)} bps
                      </td>
                      <td className="px-3 py-3 text-right text-fg">{fmtCompactUsd(a.minOiUsd)}</td>
                      <td className="rounded-r-xl px-4 py-3 text-right font-sans">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectArb(a);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-cta px-3 py-1.5 text-[11px] font-medium text-ctaFg transition hover:bg-ctaHover"
                        >
                          Open Arb
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredArbs.length === 0 && (
              <div className="rounded-xl bg-inset py-10 text-center text-xs text-fgMuted">
                No cross-venue arbitrage pairs match your search.
              </div>
            )}
          </>
        ) : (
        <>

        {/* Segmented Category Tabs + Search + Sort */}
        <div className="mb-4 space-y-2.5">
          <div
            role="tablist"
            aria-label="Market categories"
            className="scroll-fade-r flex gap-1 overflow-x-auto no-scrollbar rounded-xl bg-inset p-1 pr-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={category === "all"}
              onClick={() => selectCategory("all")}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-medium transition ${
                category === "all"
                  ? "bg-cta text-ctaFg"
                  : "text-fgSecondary hover:bg-elevated hover:text-fg"
              }`}
            >
              <span>All</span>
              <span className={`font-mono text-[10px] ${category === "all" ? "opacity-75" : "text-fgMuted"}`}>
                {counts.all}
              </span>
            </button>
            {MARKET_CATEGORIES.map((c) => {
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectCategory(c.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-medium transition ${
                    active
                      ? "bg-cta text-ctaFg"
                      : "text-fgSecondary hover:bg-elevated hover:text-fg"
                  }`}
                >
                  <span>{c.label}</span>
                  <span className={`font-mono text-[10px] ${active ? "opacity-75" : "text-fgMuted"}`}>
                    {counts[c.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-inset px-3 py-1.5 sm:max-w-xs sm:py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-fgMuted" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search..."
                className="min-w-0 flex-1 bg-transparent text-xs text-fg placeholder:text-fgMuted outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="text-fgMuted hover:text-fg"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5 rounded-xl bg-inset p-1 sm:gap-1">
              {(
                [
                  ["oi", "OI"],
                  ["apr", "APR"],
                  ["vol", "Vol"],
                  ["basis", "Basis"],
                ] as Array<[SortKey, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setSortBy(k);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2 py-1 text-[10px] font-medium transition sm:px-2.5 ${
                    sortBy === k ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Compact 3-Column Mobile Table (no arrow icon, entire row tappable) */}
        <div className="-mx-1 overflow-x-auto px-1 md:hidden">
          <table className="w-full border-separate border-spacing-y-1 text-left">
            <thead>
              <tr className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
                <th className="px-2.5 py-1">Market</th>
                <th className="px-2 py-1 text-right">Mark</th>
                <th className="px-2.5 py-1 text-right">APR</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {visibleMarkets.map((m) => (
                <tr
                  key={m.coin}
                  onClick={() => onSelectMarket(m)}
                  className="cursor-pointer bg-row transition active:bg-rowHover"
                >
                  <td className="rounded-l-xl px-2.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={22} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-semibold text-fg">{m.symbol}</span>
                          <span className="text-[9px] uppercase text-fgMuted">{m.dex}</span>
                        </div>
                        <div className="font-mono text-[10px] text-fgMuted">
                          {CATEGORY_SHORT_LABEL[m.category]} · OI {fmtCompactUsd(m.openInterestUsd)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono">
                    <div className="text-[11px] text-fg">{fmtUsd(m.markPx, m.markPx < 1 ? 4 : 2)}</div>
                    <div
                      className={`text-[10px] ${
                        m.basisBps > 0
                          ? "text-success"
                          : m.basisBps < 0
                            ? "text-danger"
                            : "text-fgMuted"
                      }`}
                    >
                      {m.basisBps >= 0 ? "+" : "−"}
                      {Math.abs(m.basisBps).toFixed(1)} bps
                    </div>
                  </td>
                  <td className="rounded-r-xl px-2.5 py-2.5 text-right font-mono">
                    <div
                      className={`text-xs font-semibold ${
                        m.fundingAprPct > 0
                          ? "text-success"
                          : m.fundingAprPct < 0
                            ? "text-danger"
                            : "text-fgMuted"
                      }`}
                    >
                      {m.fundingAprPct > 0 ? "+" : ""}
                      {m.fundingAprPct.toFixed(2)}%
                    </div>
                    <div className="text-[10px] text-fgMuted">
                      Vol {fmtCompactUsd(m.dayNtlVlm)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
            <thead>
              <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                <th className="px-4 py-2">Market</th>
                <th className="px-3 py-2 text-right">Mark / Oracle</th>
                <th className="px-3 py-2 text-right">Basis</th>
                <th className="px-3 py-2 text-right">Funding APR</th>
                <th className="px-3 py-2 text-right">Open Interest</th>
                <th className="px-3 py-2 text-right">24h Vol</th>
                <th className="px-3 py-2 text-right">±25bps Depth</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {visibleMarkets.map((m) => {
                const depth = m.l2?.depth25BpsUsd ?? 0;
                return (
                  <tr
                    key={m.coin}
                    onClick={() => onSelectMarket(m)}
                    className="cursor-pointer bg-row transition hover:bg-rowHover"
                  >
                    <td className="rounded-l-xl px-4 py-3 font-sans">
                      <div className="flex items-center gap-3">
                        <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={28} />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-fg">{m.symbol}</span>
                            <span className="rounded-md bg-elevated px-1.5 py-0.5 font-mono text-[9px] uppercase text-fgSecondary">
                              {m.dex}
                            </span>
                            <span className="rounded-md bg-inset px-1.5 py-0.5 text-[9px] text-fgMuted">
                              {CATEGORY_SHORT_LABEL[m.category]}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-fgMuted">
                            {m.mainnetReady ? "Mainnet Ready · WHYPE" : m.coin}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="text-fg">{fmtUsd(m.markPx, m.markPx < 1 ? 4 : 2)}</div>
                      <div className="text-[10px] text-fgMuted">
                        {fmtUsd(m.oraclePx, m.oraclePx < 1 ? 4 : 2)}
                      </div>
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-medium ${
                        m.basisBps > 0
                          ? "text-success"
                          : m.basisBps < 0
                            ? "text-danger"
                            : "text-fgSecondary"
                      }`}
                    >
                      {m.basisBps >= 0 ? "+" : "−"}
                      {Math.abs(m.basisBps).toFixed(2)} bps
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-medium ${
                        m.fundingAprPct > 0
                          ? "text-success"
                          : m.fundingAprPct < 0
                            ? "text-danger"
                            : "text-fgMuted"
                      }`}
                    >
                      {m.fundingAprPct > 0 ? "+" : ""}
                      {m.fundingAprPct.toFixed(2)}%
                    </td>
                    <td className="px-3 py-3 text-right text-fg">{fmtCompactUsd(m.openInterestUsd)}</td>
                    <td className="px-3 py-3 text-right text-fgSecondary">
                      {fmtCompactUsd(m.dayNtlVlm)}
                    </td>
                    <td className="px-3 py-3 text-right text-fgSecondary">
                      {depth > 0 ? fmtCompactUsd(depth) : "On click"}
                    </td>
                    <td className="rounded-r-xl px-4 py-3 text-right font-sans">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectMarket(m);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-cta px-3 py-1.5 text-[11px] font-medium text-ctaFg transition hover:bg-ctaHover"
                      >
                        Open Vault
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && (
          <div className="rounded-xl bg-inset py-10 text-center text-xs text-fgMuted">
            No markets match your filter.
          </div>
        )}

        {filtered.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3 text-[11px] text-fgMuted">
              <span className="font-mono tabular-nums">
                Showing <strong className="font-medium text-fg">{startIdx + 1}–{endIdx}</strong> of{" "}
                <strong className="font-medium text-fg">{filtered.length}</strong>
              </span>
              <div className="hidden items-center gap-1 rounded-lg bg-inset p-0.5 sm:inline-flex">
                {([15, 20, 50] as PageSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => {
                      setPageSize(sz);
                      setPage(1);
                    }}
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] transition ${
                      pageSize === sz ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => goToPage(safePage - 1)}
                  disabled={safePage <= 1}
                  aria-label="Previous page"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-inset px-2.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </button>

                <div className="flex items-center gap-1">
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
                            ? "bg-cta text-ctaFg"
                            : "bg-inset text-fgSecondary hover:bg-elevated hover:text-fg"
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => goToPage(safePage + 1)}
                  disabled={safePage >= totalPages}
                  aria-label="Next page"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-inset px-2.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-35"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {/* Bottom 2-Column Modular Grid */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-2xl bg-surface p-3.5 sm:p-6 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-4">
            <div>
              <h3 className="text-sm font-medium text-fg">Elysium Mainnet Pools</h3>
              <p className="mt-0.5 text-[11px] text-fgMuted sm:text-xs">
                Indexed liquidity across Uniswap v4, Aero, Ramses, and Montra
              </p>
            </div>
            <span className="rounded-full bg-inset px-2.5 py-1 text-[10px] font-medium text-fgSecondary">
              Data by CoinGecko API
            </span>
          </div>

          {/* Compact Mobile Pool Table */}
          <div className="-mx-1 overflow-x-auto px-1 md:hidden">
            <table className="w-full border-separate border-spacing-y-1 text-left">
              <thead>
                <tr className="text-[9px] font-medium uppercase tracking-wider text-fgMuted">
                  <th className="px-2.5 py-1">Pool</th>
                  <th className="px-2 py-1 text-right">Reserve</th>
                  <th className="px-2.5 py-1 text-right">24h Vol</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {cg.pools.slice(0, 8).map((p) => (
                  <tr key={p.poolId} className="bg-row">
                    <td className="rounded-l-xl px-2.5 py-2 font-sans">
                      <div className="flex min-w-0 items-center gap-2">
                        <PoolPairAvatar
                          baseSrc={p.baseLogoUrl}
                          baseSymbol={p.baseSymbol}
                          quoteSrc={p.quoteLogoUrl}
                          quoteSymbol={p.quoteSymbol}
                          size={18}
                        />
                        <div className="min-w-0">
                          <div className="max-w-[140px] truncate text-[11px] font-medium text-fg">
                            {p.name}
                          </div>
                          <div className="text-[10px] text-fgMuted">{p.dexId}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right text-[11px] text-fg">
                      {fmtCompactUsd(p.reserveUsd)}
                    </td>
                    <td className="rounded-r-xl px-2.5 py-2 text-right text-[11px] text-fgSecondary">
                      {fmtCompactUsd(p.volume24hUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Desktop Pool Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
              <thead>
                <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                  <th className="px-3 py-1.5">Pool</th>
                  <th className="px-2 py-1.5">DEX</th>
                  <th className="px-2 py-1.5 text-right">Reserve</th>
                  <th className="px-2 py-1.5 text-right">24h Vol</th>
                  <th className="px-3 py-1.5 text-right">Pool ID</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {cg.pools.slice(0, 8).map((p) => (
                  <tr key={p.poolId} className="bg-row transition hover:bg-rowHover">
                    <td className="rounded-l-xl px-3 py-2.5 font-sans font-medium text-fg">
                      <div className="flex items-center gap-2.5">
                        <PoolPairAvatar
                          baseSrc={p.baseLogoUrl}
                          baseSymbol={p.baseSymbol}
                          quoteSrc={p.quoteLogoUrl}
                          quoteSymbol={p.quoteSymbol}
                          size={22}
                        />
                        <span>{p.name}</span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 font-sans text-[11px] text-fgSecondary">{p.dexId}</td>
                    <td className="px-2 py-2.5 text-right text-fg">
                      {fmtCompactUsd(p.reserveUsd)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-fgMuted">
                      {fmtCompactUsd(p.volume24hUsd)}
                    </td>
                    <td
                      className="rounded-r-xl px-3 py-2.5 text-right text-[10px] text-fgMuted"
                      title={p.poolId}
                    >
                      {shortHash(p.poolId, 6, 4)}
                      {p.poolId.length === 66 && (
                        <span className="ml-1.5 rounded bg-elevated px-1.5 py-0.5 text-[9px] text-fgSecondary">
                          v4
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="min-w-0 space-y-3 sm:space-y-4 lg:col-span-5">
          <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="text-sm font-medium text-fg">24h Realized Volatility</h3>
              <span className="font-mono text-xs text-fgSecondary tabular-nums">
                {cg.realizedVol24hPct}% · {cg.realizedVol1hBps} bps/1h
              </span>
            </div>
            <p className="mb-3 text-xs text-fgMuted sm:mb-4">{cg.topPoolName}</p>
            <VolatilitySparkline candles={cg.ohlcv} />
          </div>

          <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="mb-3 flex items-center justify-between sm:mb-4">
              <h3 className="text-sm font-medium text-fg">Recent Trade Tape</h3>
              <span className="font-mono text-xs text-fgSecondary tabular-nums">
                B/S{" "}
                <strong
                  className={
                    cg.buySellRatio >= 1 ? "font-medium text-success" : "font-medium text-danger"
                  }
                >
                  {cg.buySellRatio}×
                </strong>
              </span>
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px] tabular-nums">
              {cg.trades.slice(0, 8).map((t, idx) => (
                <div
                  key={`${t.txHash}-${idx}`}
                  className="flex items-center justify-between rounded-xl bg-inset px-2.5 py-1.5 sm:px-3 sm:py-2"
                >
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                      t.kind === "buy" ? "text-success" : "text-danger"
                    }`}
                    style={{
                      backgroundColor:
                        t.kind === "buy" ? "var(--success-bg)" : "var(--danger-bg)",
                    }}
                  >
                    {t.kind}
                  </span>
                  <span className="text-fg">{fmtUsd(t.volumeUsd, 2)}</span>
                  <span className="text-fgSecondary">@{fmtUsd(t.priceUsd, 4)}</span>
                  <span className="text-[10px] text-fgMuted">{shortHash(t.txHash, 5, 3)}</span>
                </div>
              ))}
              {cg.trades.length === 0 && (
                <div className="py-6 text-center text-xs text-fgMuted">No recent trades.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
