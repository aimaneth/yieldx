"use client";

import { useState } from "react";
import { ArrowUpRight, RefreshCw, ShieldCheck } from "lucide-react";
import { CATEGORY_SHORT_LABEL } from "@/lib/hyperliquid";
import type { YxUsdStrategy } from "@/lib/strategies";
import { InfoTooltip } from "./InfoTooltip";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtCompactUsd, fmtUsd } from "./types";

interface MetaVaultViewProps {
  strategy: YxUsdStrategy;
  depositUsd: number;
  regimeLabel: string;
  onSelectSleeve: (coin: string) => void;
}

type MetaSubTab = "allocation" | "rotation" | "caps";

export function MetaVaultView({
  strategy,
  depositUsd,
  regimeLabel,
  onSelectSleeve,
}: MetaVaultViewProps) {
  const [subTab, setSubTab] = useState<MetaSubTab>("allocation");

  return (
    <div className="min-w-0 space-y-4">
      {/* Module 1: Hero Summary */}
      <div className="rounded-2xl bg-surface p-4 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-cta text-ctaFg">
              <YieldXLogo className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-fg sm:text-xl">
                  yxUSD Auto Vault
                </h2>
                <span
                  className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium text-success"
                  style={{ backgroundColor: "var(--success-bg)" }}
                >
                  Auto-Rotating · {strategy.activeSleevesCount} Sleeves
                </span>
              </div>
              <p className="mt-0.5 text-xs text-fgMuted">
                Single-deposit yield dollar auto-allocated across top positive-funding vaults ·{" "}
                {regimeLabel}
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-medium text-success"
            style={{ backgroundColor: "var(--success-bg)" }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>8 / 8 Guards</span>
            <InfoTooltip
              align="right"
              title="Meta-Vault Safety Layer"
              body="Each underlying vault enforces EL1Read freshness, ±25bps depth caps, CoinGecko 5% pool caps, divergence circuit breakers, and 100ms margin auto-deleverage."
            />
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-7 sm:grid-cols-4 sm:gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              Net Blended APR
              <InfoTooltip
                align="left"
                title="Weighted Net Yield"
                body="Live weight-averaged funding APR across active sleeves after the 10% protocol performance fee."
              />
            </div>
            <div
              className={`mt-2 font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl ${
                strategy.blendedAprPct > 0 ? "text-success" : "text-fg"
              }`}
            >
              {strategy.blendedAprPct > 0 ? "+" : ""}
              {strategy.blendedAprPct.toFixed(2)}%
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              Gross +{strategy.grossAprPct.toFixed(2)}% · {strategy.performanceFeePct}% fee
            </div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              Active Sleeves
              <InfoTooltip
                title="Diversified Basket"
                body="Capital rotates only into liquid markets with positive funding and deep open interest. Negative-funding markets are excluded automatically."
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              {strategy.activeSleevesCount}
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              Max {strategy.maxSleeveWeightPct}% per sleeve
            </div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              Price Risk
              <InfoTooltip
                title="Delta-Neutral Basket"
                body="Every underlying sleeve pairs spot exposure with a matching 1× short perpetual, canceling directional market swings."
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              $0
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">Delta-neutral</div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              Safe Capacity
              <InfoTooltip
                align="right"
                title="Aggregated Safe Cap"
                body="Combined safe capacity across all active sleeves bounded by CoinGecko spot pool depth and EL1Read HyperCore liquidity."
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              {fmtCompactUsd(strategy.totalSafeCapacityUsd)}
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {fmtCompactUsd(strategy.totalUnderlyingOiUsd)} OI
            </div>
          </div>
        </div>
      </div>

      {/* Module 2: Sub-Tabbed Detail Card */}
      <div className="space-y-5 rounded-2xl bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex gap-1 overflow-x-auto no-scrollbar rounded-xl bg-inset p-1">
            {(
              [
                { id: "allocation", label: "Live Allocation" },
                { id: "rotation", label: "Auto-Rotation" },
                { id: "caps", label: "Risk Caps" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                  subTab === t.id ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <span className="rounded-full bg-inset px-2.5 py-1 font-mono text-[10px] text-fgMuted">
            {strategy.excludedNegativeCount} negative excluded
          </span>
        </div>

        {subTab === "allocation" && (
          <div className="space-y-2.5">
            {strategy.sleeves.map((s) => (
              <div
                key={s.coin}
                className="flex flex-wrap items-center gap-3 rounded-xl bg-inset p-3.5 sm:flex-nowrap sm:p-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <TokenAvatar src={s.logoUrl} symbol={s.symbol} size={28} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-fg">{s.symbol}</span>
                      <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] uppercase text-fgSecondary">
                        {s.dex}
                      </span>
                      <span className="hidden rounded bg-surface px-1.5 py-0.5 text-[9px] text-fgMuted sm:inline">
                        {CATEGORY_SHORT_LABEL[s.category]}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-fgMuted tabular-nums">
                      OI {fmtCompactUsd(s.openInterestUsd)} · Cap {fmtCompactUsd(s.safeCapUsd)}
                    </div>
                  </div>
                </div>

                <div className="flex w-full items-center gap-3 sm:w-44">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-fg transition-all duration-300"
                      style={{ width: `${Math.min(100, (s.weightPct / strategy.maxSleeveWeightPct) * 100)}%` }}
                    />
                  </div>
                  <span className="w-9 text-right font-mono text-xs font-medium text-fg tabular-nums">
                    {s.weightPct}%
                  </span>
                </div>

                <div className="ml-auto flex items-center gap-3">
                  <span className="font-mono text-xs font-semibold text-success tabular-nums">
                    +{s.fundingAprPct.toFixed(2)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectSleeve(s.coin)}
                    className="inline-flex items-center gap-1 rounded-lg bg-surface px-2.5 py-1.5 text-[11px] font-medium text-fg transition hover:bg-elevated"
                  >
                    Inspect
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === "rotation" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  num: "01",
                  title: "Continuous Yield Scan",
                  desc: "Ranks liquid markets by risk-adjusted positive funding APR and live open interest depth.",
                },
                {
                  num: "02",
                  title: "30% Diversification Cap",
                  desc: "Clamps every single vault at 30% max weight and enforces CoinGecko 5% + EL1Read 25% caps.",
                },
                {
                  num: "03",
                  title: "Auto-Exit Protection",
                  desc: "YieldXMetaVault.autoRotate() pulls idle liquidity out of paused or zero/negative-basis vaults.",
                },
              ].map((step) => (
                <div key={step.num} className="rounded-xl bg-inset p-4">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface font-mono text-[10px] font-medium text-fg">
                    {step.num}
                  </span>
                  <div className="mt-3 text-xs font-semibold text-fg">{step.title}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-fgSecondary">{step.desc}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-inset p-4">
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                  <RefreshCw className="h-3.5 w-3.5 text-fgMuted" />
                  Your {fmtUsd(depositUsd)} Live Split Preview
                </span>
                <span className="font-mono text-[10px] text-fgMuted">Sums to 100%</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {strategy.sleeves.map((s) => (
                  <div key={s.coin} className="rounded-lg bg-surface p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-fg">{s.symbol}</span>
                      <span className="font-mono text-[10px] text-fgMuted">{s.weightPct}%</span>
                    </div>
                    <div className="mt-1 font-mono text-xs font-medium text-fg tabular-nums">
                      {fmtUsd(Math.round((depositUsd * s.weightPct) / 100))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === "caps" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              {
                label: "Max Sleeve Weight",
                value: `≤ ${strategy.maxSleeveWeightPct}%`,
                desc: "Prevents concentration in any single tokenized equity or crypto perp vault.",
              },
              {
                label: "CoinGecko Pool Cap",
                value: "5% / pool",
                desc: "Limits each sleeve's spot leg to 5% of Elysium DEX pool reserves.",
              },
              {
                label: "EL1Read Depth Cap",
                value: "25% ±25bps",
                desc: "Sizes short hedges against live HyperCore order book liquidity at execution.",
              },
              {
                label: "100ms Margin Guard",
                value: "15% floor",
                desc: "Triggers symmetric auto-deleverage before liquidation risk on any sleeve.",
              },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-inset p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                    {item.label}
                  </span>
                  <span className="font-mono text-sm font-semibold text-fg tabular-nums">
                    {item.value}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{item.desc}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
