"use client";

import { ArrowUpRight, Trash2, Vault } from "lucide-react";
import type { PortfolioState } from "@/lib/portfolio";
import { TokenAvatar } from "./TokenAvatar";
import { fmtUsd, type MarketsPayload } from "./types";

interface PortfolioTabProps {
  data: MarketsPayload;
  portfolio: PortfolioState;
  onManageVault: (coin: string) => void;
  onClearPortfolio: () => void;
}

export function PortfolioTab({
  data,
  portfolio,
  onManageVault,
  onClearPortfolio,
}: PortfolioTabProps) {
  const positions = Object.values(portfolio.positions).filter((p) => p.shares > 0);
  const totalDeposited = positions.reduce((acc, p) => acc + p.shares, 0);
  const totalSpot = positions.reduce((acc, p) => acc + p.spotUsd, 0);
  const totalShort = positions.reduce((acc, p) => acc + p.shortUsd, 0);
  const totalUnhedged = positions.reduce((acc, p) => acc + p.unhedgedUsd, 0);

  let weightedAprNum = 0;
  for (const p of positions) {
    const m = data.hyperliquid.markets.find((x) => x.coin === p.coin);
    const apr = Math.max(m?.fundingAprPct ?? 0, 0);
    weightedAprNum += p.shares * apr;
  }
  const blendedApr = totalDeposited > 0 ? weightedAprNum / totalDeposited : 0;
  const estYearlyYield = Math.round((totalDeposited / 2) * (blendedApr / 100));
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
          <div className="mt-0.5 text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
            {positions.length} active vault{positions.length === 1 ? "" : "s"}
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
            +{fmtUsd(estYearlyYield)}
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
              Reset Demo History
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
              onClick={() => onManageVault("xyz:NVDA")}
              className="mt-4 rounded-xl bg-cta px-4 py-2 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Explore NVDA Vault
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {positions.map((pos) => {
              const m = data.hyperliquid.markets.find((x) => x.coin === pos.coin);
              const apr = m?.fundingAprPct ?? 0;
              return (
                <div
                  key={pos.coin}
                  className="flex min-w-0 flex-col justify-between gap-4 rounded-2xl bg-inset p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <TokenAvatar src={pos.logoUrl} symbol={pos.symbol} size={36} />
                      <div>
                        <div className="text-sm font-semibold text-fg">
                          {pos.symbol} Basis Vault
                        </div>
                        <div className="font-mono text-[11px] text-fgMuted">
                          {pos.shares.toLocaleString()} yx{pos.symbol}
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
                      <div className="font-sans text-[10px] text-fgMuted">Spot Leg</div>
                      <div className="mt-0.5 text-fg">{fmtUsd(pos.spotUsd)}</div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-fgMuted">Short Leg</div>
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
