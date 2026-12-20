"use client";

import { ArrowUpRight } from "lucide-react";
import type { Hip3Market } from "@/lib/hyperliquid";
import { DottedAreaChart } from "./DottedAreaChart";
import { PoolPairAvatar, TokenAvatar } from "./TokenAvatar";
import { fmtCompactUsd, fmtUsd, shortHash, type MarketsPayload } from "./types";

interface ScannerTabProps {
  data: MarketsPayload;
  onSelectMarket: (market: Hip3Market) => void;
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

export function ScannerTab({ data, onSelectMarket }: ScannerTabProps) {
  const markets = data.hyperliquid.markets;
  const cg = data.coingecko;

  const topApr = markets.reduce((m, x) => Math.max(m, x.fundingAprPct), 0);
  const totalOi = markets.reduce((acc, x) => acc + x.openInterestUsd, 0);
  const hurdleBps = data.regime.minBasisHurdleBps + Math.round(cg.realizedVol1hBps / 10);

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Top Funding APR
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-medium tracking-tight tabular-nums sm:mt-2.5 sm:text-3xl ${
              topApr > 0 ? "text-success" : "text-fg"
            }`}
          >
            {topApr > 0 ? "+" : ""}
            {topApr.toFixed(2)}%
          </div>
          <p className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            Annualized live rate
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Elysium Liquidity
          </div>
          <div className="mt-1.5 font-mono text-lg font-medium tracking-tight text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
            {fmtCompactUsd(cg.totalLiquidityUsd)}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            {cg.pools.length} pools · {cg.dexes.length} DEXs
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            HIP-3 Stock OI
          </div>
          <div className="mt-1.5 font-mono text-lg font-medium tracking-tight text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
            {fmtCompactUsd(totalOi)}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            {markets.length} active markets
          </p>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Basis Hurdle
          </div>
          <div className="mt-1.5 font-mono text-lg font-medium tracking-tight text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
            {hurdleBps} <span className="text-xs text-fgMuted sm:text-base">bps</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            {data.regime.label}
          </p>
        </div>
      </div>

      {/* HIP-3 Markets: Compact Table on Mobile, Full 8-Column Table on Desktop */}
      <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 sm:mb-4">
          <div>
            <h2 className="text-sm font-medium text-fg">Hyperliquid HIP-3 Perpetuals</h2>
            <p className="mt-0.5 text-[11px] text-fgMuted sm:text-xs">
              Live mark/oracle basis, hourly funding APR, and 20-level L2 depth
            </p>
          </div>
          <span className="rounded-full bg-inset px-2.5 py-1 text-[10px] text-fgSecondary sm:px-3 sm:text-[11px]">
            {data.hyperliquid.cached ? "Cached 10s" : "Live"}
          </span>
        </div>

        {/* Compact Mobile Table */}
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
              {markets.map((m) => (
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
                          <span className="text-[9px] font-mono uppercase text-fgMuted">
                            {m.dex}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-fgMuted">
                          OI {fmtCompactUsd(m.openInterestUsd)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-right font-mono">
                    <div className="text-[11px] text-fg">{fmtUsd(m.markPx, 2)}</div>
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
                      ±25 {fmtCompactUsd(m.l2?.depth25BpsUsd ?? 0)}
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
                <th className="px-3 py-2 text-right">±25bps Depth</th>
                <th className="px-3 py-2 text-right">Flow</th>
                <th className="px-3 py-2 text-right">Slip ($50K)</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {markets.map((m) => {
                const depth = m.l2?.depth25BpsUsd ?? 0;
                const slip50k = m.l2?.slippage50kBps ?? 0;
                const imbal = m.l2?.flowImbalanceBps ?? 0;
                return (
                  <tr key={m.coin} className="bg-row transition hover:bg-rowHover">
                    <td className="rounded-l-xl px-4 py-3.5 font-sans">
                      <div className="flex items-center gap-3">
                        <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={28} />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-fg">{m.symbol}</span>
                            <span className="rounded-md bg-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase text-fgSecondary">
                              {m.dex}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-fgMuted">
                            OI {fmtCompactUsd(m.openInterestUsd)} · Vol {fmtCompactUsd(m.dayNtlVlm)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <div className="text-fg">{fmtUsd(m.markPx, 2)}</div>
                      <div className="text-[10px] text-fgMuted">{fmtUsd(m.oraclePx, 2)}</div>
                    </td>
                    <td
                      className={`px-3 py-3.5 text-right font-medium ${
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
                      className={`px-3 py-3.5 text-right font-medium ${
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
                    <td className="px-3 py-3.5 text-right text-fgSecondary">
                      {depth > 0 ? fmtCompactUsd(depth) : "—"}
                    </td>
                    <td
                      className={`px-3 py-3.5 text-right ${
                        imbal > 0 ? "text-success" : imbal < 0 ? "text-danger" : "text-fgMuted"
                      }`}
                    >
                      {m.l2 ? `${imbal > 0 ? "+" : ""}${imbal}` : "—"}
                    </td>
                    <td
                      className={`px-3 py-3.5 text-right ${
                        slip50k > 50 ? "font-medium text-danger" : "text-fgSecondary"
                      }`}
                    >
                      {m.l2 ? `${slip50k.toFixed(1)} bps` : "—"}
                    </td>
                    <td className="rounded-r-xl px-4 py-3.5 text-right font-sans">
                      <button
                        onClick={() => onSelectMarket(m)}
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
      </div>

      {/* Bottom 2-Column Modular Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="rounded-2xl bg-surface p-3.5 sm:p-6 lg:col-span-7">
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
                      <div className="flex items-center gap-2 min-w-0">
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

        <div className="space-y-3 sm:space-y-4 lg:col-span-5">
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
