"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, Trash2, Vault } from "lucide-react";
import type { PortfolioState } from "@/lib/portfolio";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtUsd, type MarketsPayload } from "./types";

const SEGMENT_TONES = [
  "var(--fg-primary)",
  "var(--bar-3)",
  "var(--bar-2)",
  "var(--bar-1)",
  "var(--fg-secondary)",
  "var(--fg-muted)",
];

interface PortfolioTabProps {
  data: MarketsPayload;
  portfolio: PortfolioState;
  onManageVault: (coin: string) => void;
  onClearPortfolio: () => void;
}

const MAX_ELAPSED_SEC = 30 * 24 * 3600;

function calcAccrued(shares: number, apr: number, updatedAt: string, nowMs: number): number {
  if (shares <= 0 || apr <= 0) return 0;
  const ts = Date.parse(updatedAt);
  if (!Number.isFinite(ts)) return 0;
  const elapsedSec = Math.min(MAX_ELAPSED_SEC, Math.max(0, (nowMs - ts) / 1000));
  const yearlyUsd = (shares / 2) * (apr / 100);
  return yearlyUsd * (elapsedSec / 31_536_000);
}

function LiveTotalAccrued({
  items,
}: {
  items: Array<{ shares: number; apr: number; updatedAt: string }>;
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasYield = items.some((i) => i.shares > 0 && i.apr > 0);

  useEffect(() => {
    if (!hasYield) return;
    const id = setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [hasYield]);

  if (!hasYield) return null;
  const total = items.reduce((acc, i) => acc + calcAccrued(i.shares, i.apr, i.updatedAt, nowMs), 0);
  if (total <= 0) return null;

  return (
    <span className="font-mono font-medium text-success tabular-nums">
      +{fmtUsd(total, total < 1 ? 4 : 2)} live
    </span>
  );
}

function LivePositionAccrued({
  shares,
  apr,
  updatedAt,
}: {
  shares: number;
  apr: number;
  updatedAt: string;
}) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const hasYield = shares > 0 && apr > 0;

  useEffect(() => {
    if (!hasYield) return;
    const id = setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [hasYield]);

  const accrued = calcAccrued(shares, apr, updatedAt, nowMs);

  return (
    <span className="font-mono font-medium text-success tabular-nums">
      +{fmtUsd(accrued, accrued < 1 ? 5 : 2)}
    </span>
  );
}

export function PortfolioTab({
  data,
  portfolio,
  onManageVault,
  onClearPortfolio,
}: PortfolioTabProps) {
  const [hoveredCoin, setHoveredCoin] = useState<string | null>(null);

  const positions = Object.values(portfolio.positions).filter((p) => p.shares > 0);
  const totalDeposited = positions.reduce((acc, p) => acc + p.shares, 0);
  const totalSpot = positions.reduce((acc, p) => acc + p.spotUsd, 0);
  const totalShort = positions.reduce((acc, p) => acc + p.shortUsd, 0);
  const totalUnhedged = positions.reduce((acc, p) => acc + p.unhedgedUsd, 0);

  let weightedAprNum = 0;
  const accruedItems = positions.map((p) => {
    let apr = 0;
    if (p.coin === "yxUSD") {
      apr = Math.max(data.yxUsd.blendedAprPct, 0);
    } else if (p.coin.startsWith("arb:")) {
      const a = data.crossVenueArbs.find((x) => x.id === p.coin);
      apr = Math.max(a?.netSpreadAprPct ?? 0, 0);
    } else {
      const m = data.hyperliquid.markets.find((x) => x.coin === p.coin);
      apr = Math.max(m?.fundingAprPct ?? 0, 0);
    }
    weightedAprNum += p.shares * apr;
    return { shares: p.shares, apr, updatedAt: p.updatedAt };
  });
  const blendedApr = totalDeposited > 0 ? weightedAprNum / totalDeposited : 0;
  const estYearlyYield = (totalDeposited / 2) * (blendedApr / 100);
  const estHourlyYield = estYearlyYield / (365 * 24);

  return (
    <div className="space-y-4">
      {/* Portfolio KPI Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Portfolio Value
          </div>
          <div className="mt-1.5 font-mono text-lg font-medium text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
            {fmtUsd(totalDeposited)}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            <span>
              {positions.length} active vault{positions.length === 1 ? "" : "s"}
            </span>
            <LiveTotalAccrued items={accruedItems} />
          </div>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Blended Yield
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-medium tabular-nums sm:mt-2.5 sm:text-3xl ${
              blendedApr > 0 ? "text-success" : "text-fg"
            }`}
          >
            {blendedApr > 0 ? "+" : ""}
            {blendedApr.toFixed(2)}%
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            +{fmtUsd(estHourlyYield, 2)}/hr est.
          </div>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Est. Yearly Yield
          </div>
          <div className="mt-1.5 font-mono text-lg font-medium text-success tabular-nums sm:mt-2.5 sm:text-3xl">
            +{fmtUsd(Math.round(estYearlyYield))}
          </div>
          <div className="mt-0.5 text-[11px] text-fgMuted sm:mt-1 sm:text-xs">Auto-compounded</div>
        </div>

        <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
          <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
            Net Price Risk
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-medium tabular-nums sm:mt-2.5 sm:text-3xl ${
              totalUnhedged === 0 ? "text-success" : "text-danger"
            }`}
          >
            {fmtUsd(totalUnhedged)}
          </div>
          <div className="mt-0.5 text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            {totalUnhedged === 0 ? "Fully hedged" : "Partial fill open"}
          </div>
        </div>
      </div>

      {/* Positions Grid */}
      <div className="rounded-2xl bg-surface p-3.5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium text-fg">Active Positions</h2>
            <p className="mt-0.5 text-xs text-fgMuted">
              Spot {fmtUsd(totalSpot)} · Short Perps −{fmtUsd(totalShort)}
            </p>
          </div>
          {portfolio.activities.length > 0 && (
            <button
              onClick={onClearPortfolio}
              className="inline-flex items-center gap-1.5 rounded-xl bg-inset px-3 py-1.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <Trash2 className="h-3 w-3" />
              Clear Local History
            </button>
          )}
        </div>

        {positions.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-inset px-4 py-12 text-center">
            <Vault className="h-8 w-8 text-fgMuted" />
            <div className="mt-3 text-sm font-medium text-fg">No vault positions yet</div>
            <p className="mt-1 max-w-xs text-xs text-fgMuted">
              Deposit USDC into any tokenized-stock vault to track spot legs, short hedges, and
              hourly yield here.
            </p>
            <button
              onClick={() => onManageVault("yxUSD")}
              className="mt-4 rounded-xl bg-cta px-4 py-2 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Explore yxUSD Vault
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Monochrome Portfolio Composition Bar */}
            {totalDeposited > 0 && (
              <div className="space-y-2 rounded-xl bg-inset p-3.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-fgSecondary">
                    {hoveredCoin
                      ? (() => {
                          const p = positions.find((x) => x.coin === hoveredCoin);
                          if (!p) return "Portfolio Composition";
                          const pct = Math.round((p.shares / totalDeposited) * 100);
                          return `${p.symbol} · ${pct}% (${fmtUsd(p.shares)})`;
                        })()
                      : "Portfolio Composition"}
                  </span>
                  <span className="font-mono text-[10px] text-fgMuted tabular-nums">
                    {fmtUsd(totalDeposited)}
                  </span>
                </div>
                <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface">
                  {positions.map((pos, idx) => {
                    const pct = (pos.shares / totalDeposited) * 100;
                    const dimmed = hoveredCoin !== null && hoveredCoin !== pos.coin;
                    return (
                      <button
                        key={pos.coin}
                        type="button"
                        aria-label={`${pos.symbol} ${pct.toFixed(0)}%`}
                        onMouseEnter={() => setHoveredCoin(pos.coin)}
                        onMouseLeave={() => setHoveredCoin(null)}
                        onClick={() => onManageVault(pos.coin)}
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, pct)}%`,
                          backgroundColor: SEGMENT_TONES[idx % SEGMENT_TONES.length],
                          opacity: dimmed ? 0.3 : 1,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

          <div className="grid gap-3 md:grid-cols-2">
            {positions.map((pos) => {
              const isMeta = pos.coin === "yxUSD";
              const isArb = pos.coin.startsWith("arb:");
              const arbItem = isArb ? data.crossVenueArbs.find((x) => x.id === pos.coin) : undefined;
              const m = !isMeta && !isArb ? data.hyperliquid.markets.find((x) => x.coin === pos.coin) : undefined;
              const apr = isMeta
                ? data.yxUsd.blendedAprPct
                : isArb
                  ? (arbItem?.netSpreadAprPct ?? 0)
                  : (m?.fundingAprPct ?? 0);
              const title = isMeta
                ? "yxUSD Auto Vault"
                : isArb
                  ? `${pos.symbol} Cross-Venue Arb`
                  : `${pos.symbol} Basis Vault`;
              const receipt = isMeta ? "yxUSD" : isArb ? `yxARB-${pos.symbol}` : `yx${pos.symbol}`;
              const leg1Label = isMeta ? "Allocated" : isArb ? "Long Perp" : "Spot Leg";
              const leg2Label = isMeta ? "Hedged" : isArb ? "Short Perp" : "Short Leg";
              const highlighted = hoveredCoin === pos.coin;
              return (
                <div
                  key={pos.coin}
                  onMouseEnter={() => setHoveredCoin(pos.coin)}
                  onMouseLeave={() => setHoveredCoin(null)}
                  className={`flex min-w-0 flex-col justify-between gap-4 rounded-2xl p-4 transition sm:p-5 ${
                    highlighted ? "bg-elevated" : "bg-inset"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      {isMeta ? (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cta text-ctaFg">
                          <YieldXLogo className="h-4 w-4" />
                        </div>
                      ) : (
                        <TokenAvatar src={pos.logoUrl} symbol={pos.symbol} size={36} />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-fg">{title}</div>
                        <div className="font-mono text-[11px] text-fgMuted">
                          {pos.shares.toLocaleString()} {receipt}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium ${
                        pos.unhedgedUsd === 0 ? "text-success" : "text-danger"
                      }`}
                      style={{
                        backgroundColor:
                          pos.unhedgedUsd === 0 ? "var(--success-bg)" : "var(--danger-bg)",
                      }}
                    >
                      {pos.unhedgedUsd === 0 ? "HEDGED" : `UNHEDGED ${fmtUsd(pos.unhedgedUsd)}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface p-3 font-mono text-xs tabular-nums">
                    <div>
                      <div className="font-sans text-[10px] text-fgMuted">{leg1Label}</div>
                      <div className="mt-0.5 text-fg">{fmtUsd(pos.spotUsd)}</div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-fgMuted">{leg2Label}</div>
                      <div className="mt-0.5 text-fg">−{fmtUsd(pos.shortUsd)}</div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-fgMuted">Live APR</div>
                      <div className={`mt-0.5 font-medium ${apr > 0 ? "text-success" : "text-fgMuted"}`}>
                        {apr > 0 ? "+" : ""}
                        {apr.toFixed(2)}%
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-fgMuted">Live accrued funding</span>
                    <LivePositionAccrued shares={pos.shares} apr={Math.max(0, apr)} updatedAt={pos.updatedAt} />
                  </div>

                  <button
                    onClick={() => onManageVault(pos.coin)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-cta py-2.5 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
                  >
                    Manage Vault
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
          </div>
        )}
      </div>

      {/* Activity Feed */}
      <div className="rounded-2xl bg-surface p-5 sm:p-6">
        <h3 className="mb-4 text-sm font-medium text-fg">Recent Activity</h3>
        {portfolio.activities.length === 0 ? (
          <div className="rounded-xl bg-inset py-8 text-center text-xs text-fgMuted">
            No transactions recorded yet.
          </div>
        ) : (
          <div className="space-y-2">
            {portfolio.activities.slice(0, 15).map((act) => (
              <div
                key={act.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-inset px-4 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                      act.type === "REPLAY_BLOCKED" ? "text-danger" : "text-success"
                    }`}
                    style={{
                      backgroundColor:
                        act.type === "REPLAY_BLOCKED" ? "var(--danger-bg)" : "var(--success-bg)",
                    }}
                  >
                    {act.type === "REPLAY_BLOCKED" ? "BLOCKED" : act.type}
                  </span>
                  <span className="font-medium text-fg">{act.symbol}</span>
                  <span className="text-fgMuted">{act.status}</span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                  {act.amountUsd > 0 && (
                    <span className="font-medium text-fg">{fmtUsd(act.amountUsd)}</span>
                  )}
                  {act.nonce && <span className="text-fgMuted">#{act.nonce}</span>}
                  <span className="text-fgMuted">
                    {new Date(act.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
