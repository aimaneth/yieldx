"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, ExternalLink, RefreshCw, RotateCcw, Star, Zap } from "lucide-react";
import { ELYSIUM_TESTNET } from "@/lib/elysium";
import { META_VAULT_ADDRESS } from "@/lib/onchain";
import { CATEGORY_SHORT_LABEL } from "@/lib/hyperliquid";
import type { YxUsdStrategy } from "@/lib/strategies";
import { ExposureTooltip } from "./ExposureTooltip";
import { InfoTooltip } from "./InfoTooltip";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { fmtCompactUsd, fmtUsd } from "./types";

interface MetaVaultViewProps {
  strategy: YxUsdStrategy;
  depositUsd: number;
  regimeLabel: string;
  proMode?: boolean;
  isStarred?: boolean;
  onToggleStar?: () => void;
  onSelectSleeve: (coin: string) => void;
  mobileCtaSlot?: React.ReactNode;
}

type MetaSubTab = "allocation" | "rotation" | "caps";

const SEGMENT_TONES = [
  "var(--fg-primary)",
  "var(--bar-3)",
  "var(--bar-2)",
  "var(--bar-1)",
  "var(--fg-secondary)",
  "var(--fg-muted)",
];

function computeSimulatedWeights(
  strategy: YxUsdStrategy,
  excludedCoin: string | null
): { weights: Record<string, number>; blendedAprPct: number; grossAprPct: number } {
  if (!excludedCoin) {
    const weights: Record<string, number> = {};
    for (const s of strategy.sleeves) weights[s.coin] = s.weightPct;
    return {
      weights,
      blendedAprPct: strategy.blendedAprPct,
      grossAprPct: strategy.grossAprPct,
    };
  }

  const active = strategy.sleeves.filter((s) => s.coin !== excludedCoin);
  const weights: Record<string, number> = { [excludedCoin]: 0 };

  if (active.length === 0) {
    return { weights, blendedAprPct: 0, grossAprPct: 0 };
  }

  // Cap at maxSleeveWeightPct unless fewer active sleeves require higher even weight
  const effectiveCap = Math.max(
    strategy.maxSleeveWeightPct,
    Math.ceil(100 / active.length)
  );

  const raw = active.map((s) => s.weightPct || 1);
  const locked = new Array<boolean>(active.length).fill(false);
  const alloc = new Array<number>(active.length).fill(0);
  let remaining = 100;

  for (let pass = 0; pass < active.length; pass++) {
    const freeIdx = active.map((_, i) => i).filter((i) => !locked[i]);
    if (freeIdx.length === 0 || remaining <= 0) break;
    const sum = freeIdx.reduce((a, i) => a + raw[i], 0) || 1;
    let clamped = false;
    for (const i of freeIdx) {
      const share = (raw[i] / sum) * remaining;
      if (share > effectiveCap) {
        alloc[i] = effectiveCap;
        locked[i] = true;
        remaining -= effectiveCap;
        clamped = true;
      }
    }
    if (!clamped) {
      for (const i of freeIdx) {
        alloc[i] = (raw[i] / sum) * remaining;
      }
      remaining = 0;
      break;
    }
  }

  const ints = alloc.map((w) => Math.floor(w));
  let diff = 100 - ints.reduce((a, b) => a + b, 0);
  const order = alloc
    .map((w, i) => ({ i, frac: w - Math.floor(w) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (diff <= 0) break;
    if (ints[item.i] < effectiveCap) {
      ints[item.i] += 1;
      diff -= 1;
    }
  }

  active.forEach((s, i) => {
    weights[s.coin] = ints[i];
  });

  const SUSTAINABLE_CAP_APR = 55;
  const grossAprPct = Number(
    active
      .reduce((acc, s, i) => acc + (ints[i] / 100) * Math.min(s.fundingAprPct, SUSTAINABLE_CAP_APR) * 0.5, 0)
      .toFixed(2)
  );
  const blendedAprPct = Number((grossAprPct * (1 - strategy.performanceFeePct / 100)).toFixed(2));
  return { weights, blendedAprPct, grossAprPct };
}

export function MetaVaultView({
  strategy,
  depositUsd,
  regimeLabel,
  proMode = false,
  isStarred = false,
  onToggleStar,
  onSelectSleeve,
  mobileCtaSlot,
}: MetaVaultViewProps) {
  const [subTab, setSubTab] = useState<MetaSubTab>("allocation");
  const [hoveredCoin, setHoveredCoin] = useState<string | null>(null);
  const [simulatedExcludedCoin, setSimulatedExcludedCoin] = useState<string | null>(null);

  const sim = useMemo(
    () => computeSimulatedWeights(strategy, simulatedExcludedCoin),
    [strategy, simulatedExcludedCoin]
  );

  const excludedSleeve = simulatedExcludedCoin
    ? strategy.sleeves.find((s) => s.coin === simulatedExcludedCoin)
    : null;
  const activeCount = excludedSleeve ? Math.max(0, strategy.activeSleevesCount - 1) : strategy.activeSleevesCount;
  const monthlyEstUsd = Math.round((depositUsd * (Math.max(0, sim.blendedAprPct) / 100)) / 12);
  const topSleeveCoin = strategy.sleeves[0]?.coin ?? null;

  return (
    <div className="min-w-0 space-y-6">
      {/* Unboxed Morpho-style Vault Hero */}
      <div className="space-y-5">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cta text-ctaFg">
              <YieldXLogo className="h-5 w-5" />
            </div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-[40px] sm:leading-none">
              <span className="text-fg">YieldX</span>{" "}
              <span className="text-fgMuted">yxUSD</span>
            </h1>
            {onToggleStar && (
              <button
                type="button"
                onClick={onToggleStar}
                aria-label={isStarred ? "Remove yxUSD from watchlist" : "Save yxUSD to watchlist"}
                className={`rounded-lg p-1.5 transition hover:bg-surface ${
                  isStarred ? "text-fg" : "text-fgMuted hover:text-fg"
                }`}
              >
                <Star className={`h-4 w-4 ${isStarred ? "fill-current" : ""}`} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-fgSecondary">
            <a
              href={`${ELYSIUM_TESTNET.explorerUrl}/address/${META_VAULT_ADDRESS}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-mono text-[11px] text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              {META_VAULT_ADDRESS.slice(0, 6)}…{META_VAULT_ADDRESS.slice(-4)}
              <ExternalLink className="h-3 w-3 text-fgMuted" />
            </a>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Elysium 99801
            </span>
            <span>Auto-Rotating</span>
            <span className="text-fgMuted">{activeCount} Active Sleeves</span>
            <InfoTooltip
              align="left"
              label={proMode ? "8 / 8 Guards" : "Auto-Protected"}
              title="Meta-Vault Safety Layer"
              body="Each underlying vault enforces EL1Read freshness, ±25bps depth caps, CoinGecko 5% pool caps, divergence circuit breakers, and 100ms margin auto-deleverage."
            />
          </div>

          <p className="max-w-xl text-sm text-fgMuted">
            {proMode
              ? `Single-deposit yield dollar auto-allocated across top positive-funding vaults · ${regimeLabel}`
              : "One USDC deposit automatically diversified across top earning delta-neutral vaults."}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-5 pt-2 sm:grid-cols-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-fgMuted">
              <InfoTooltip
                align="left"
                label={proMode ? "Net Blended APR" : "Net APR"}
                title="Weighted Net Yield"
                body="Live weight-averaged funding APR across active sleeves after the 10% protocol performance fee."
              />
            </div>
            <div
              className={`mt-1.5 font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl ${
                sim.blendedAprPct > 0 ? "text-success" : "text-fg"
              }`}
            >
              {sim.blendedAprPct > 0 ? "+" : ""}
              {sim.blendedAprPct.toFixed(2)}
              <span className="ml-0.5 text-lg text-fgMuted">%</span>
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {excludedSleeve
                ? `After rotating out ${excludedSleeve.symbol}`
                : `After ${strategy.performanceFeePct}% yield fee`}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-xs font-medium text-fgMuted">
              <InfoTooltip
                label={proMode ? "Safe Capacity" : "Capacity"}
                title="Aggregated Safe Cap"
                body="Combined safe capacity across all active sleeves bounded by CoinGecko spot pool depth and EL1Read HyperCore liquidity."
              />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              {fmtCompactUsd(strategy.totalSafeCapacityUsd)}
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {fmtCompactUsd(strategy.totalUnderlyingOiUsd)} OI
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-xs font-medium text-fgMuted">
              <InfoTooltip
                label="Price Risk"
                title="Delta-Neutral Basket"
                body="Every underlying sleeve pairs spot exposure with a matching 1× short perpetual, canceling directional market swings."
              />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              $0
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">Delta-neutral</div>
          </div>

          <div className="min-w-0">
            <div className="text-xs font-medium text-fgMuted">
              <InfoTooltip
                align="right"
                label="Exposure"
                title="Automatic Diversification"
                body="Your deposit stays spread across multiple liquid markets with a 30% max cap per vault."
              />
            </div>
            <div className="mt-2.5">
              <ExposureTooltip
                sleeves={strategy.sleeves}
                avatarSize={24}
                ringBgClass="bg-canvas"
                align="right"
              />
            </div>
            <div className="mt-1.5 text-[11px] text-fgMuted">
              Max {strategy.maxSleeveWeightPct}% each · {fmtUsd(monthlyEstUsd)}/mo est.
            </div>
          </div>
        </div>
        {mobileCtaSlot && <div className="pt-1 lg:hidden">{mobileCtaSlot}</div>}
      </div>

      {/* Morpho Underline Section Sub-Navigation */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex max-w-full items-center gap-6 overflow-x-auto no-scrollbar">
            {(
              [
                { id: "allocation", label: "Allocation" },
                { id: "rotation", label: "Auto-Rotation" },
                { id: "caps", label: "Risk Caps" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative shrink-0 pb-2.5 text-sm font-medium transition ${
                  subTab === t.id ? "text-fg" : "text-fgMuted hover:text-fg"
                }`}
              >
                {t.label}
                {subTab === t.id && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-fg" />
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 pb-1">
            {subTab === "allocation" && topSleeveCoin && (
              excludedSleeve ? (
                <button
                  type="button"
                  onClick={() => setSimulatedExcludedCoin(null)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cta px-3 py-1.5 text-[11px] font-medium text-ctaFg transition hover:bg-ctaHover"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Live
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSimulatedExcludedCoin(topSleeveCoin)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <Zap className="h-3 w-3" />
                  Stress Test
                </button>
              )
            )}
            {proMode && (
              <span className="hidden rounded-lg bg-surface px-2.5 py-1 font-mono text-[10px] text-fgMuted sm:inline">
                {strategy.excludedNegativeCount} negative excluded
              </span>
            )}
          </div>
        </div>

        <div className="space-y-5 rounded-2xl bg-surface p-4 sm:p-6">

        {subTab === "allocation" && (
          <div className="space-y-3.5">
            {/* Stress-Test Active Banner */}
            {excludedSleeve && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs text-fg"
                style={{ backgroundColor: "var(--success-bg)" }}
              >
                <span>
                  <strong className="text-success">Stress Test Active:</strong> If{" "}
                  <strong>{excludedSleeve.symbol}</strong> funding flips negative,{" "}
                  <strong>yxUSD</strong> auto-exits it to <span className="font-mono">0%</span> and
                  rotates capital. New Net APR:{" "}
                  <strong className="font-mono text-success">
                    +{sim.blendedAprPct.toFixed(2)}%
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSimulatedExcludedCoin(null)}
                  className="font-medium text-fg underline underline-offset-2"
                >
                  Reset
                </button>
              </div>
            )}

            {/* Interactive Proportional Monochrome Stacked Bar */}
            <div className="space-y-2 rounded-xl bg-inset p-3.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-fgSecondary">
                  {hoveredCoin
                    ? (() => {
                        const s = strategy.sleeves.find((x) => x.coin === hoveredCoin);
                        return s
                          ? `${s.symbol} · ${sim.weights[s.coin] ?? 0}% (${fmtUsd(
                              Math.round((depositUsd * (sim.weights[s.coin] ?? 0)) / 100)
                            )})`
                          : "Live Weight Distribution";
                      })()
                    : "Live Weight Distribution (hover or tap any sleeve)"}
                </span>
                <span className="font-mono text-[10px] text-fgMuted tabular-nums">100%</span>
              </div>

              <div className="flex h-3.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface">
                {strategy.sleeves.map((s, idx) => {
                  const w = sim.weights[s.coin] ?? 0;
                  if (w <= 0) return null;
                  const dimmed = hoveredCoin !== null && hoveredCoin !== s.coin;
                  return (
                    <button
                      key={s.coin}
                      type="button"
                      aria-label={`${s.symbol} ${w}%`}
                      onMouseEnter={() => setHoveredCoin(s.coin)}
                      onMouseLeave={() => setHoveredCoin(null)}
                      onClick={() =>
                        setHoveredCoin((prev) => (prev === s.coin ? null : s.coin))
                      }
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${w}%`,
                        backgroundColor: SEGMENT_TONES[idx % SEGMENT_TONES.length],
                        opacity: dimmed ? 0.3 : 1,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Sleeve Rows */}
            <div className="space-y-2">
              {strategy.sleeves.map((s, idx) => {
                const weight = sim.weights[s.coin] ?? 0;
                const isExcluded = s.coin === simulatedExcludedCoin;
                const isHovered = hoveredCoin === s.coin;
                return (
                  <div
                    key={s.coin}
                    onMouseEnter={() => setHoveredCoin(s.coin)}
                    onMouseLeave={() => setHoveredCoin(null)}
                    className={`flex flex-col gap-2.5 rounded-xl p-3.5 transition sm:flex-row sm:items-center sm:gap-3 sm:p-4 ${
                      isHovered ? "bg-elevated" : "bg-inset"
                    } ${isExcluded ? "opacity-60" : ""}`}
                  >
                    {/* Row 1 on mobile: asset info left, APR + weight right */}
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: isExcluded
                              ? "var(--danger)"
                              : SEGMENT_TONES[idx % SEGMENT_TONES.length],
                          }}
                        />
                        <TokenAvatar src={s.logoUrl} symbol={s.symbol} size={28} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-fg">{s.symbol}</span>
                            <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] uppercase text-fgSecondary">
                              {s.dex}
                            </span>
                            <span className="hidden rounded bg-surface px-1.5 py-0.5 text-[9px] text-fgMuted sm:inline">
                              {CATEGORY_SHORT_LABEL[s.category]}
                            </span>
                            {isExcluded && (
                              <span
                                className="rounded px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase text-danger"
                                style={{ backgroundColor: "var(--danger-bg)" }}
                              >
                                Exited
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-fgMuted tabular-nums">
                            {proMode
                              ? `OI ${fmtCompactUsd(s.openInterestUsd)} · Cap ${fmtCompactUsd(s.safeCapUsd)}`
                              : `Split: ${fmtUsd(Math.round((depositUsd * weight) / 100))}`}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right font-mono tabular-nums sm:hidden">
                        <div
                          className={`text-xs font-semibold ${
                            isExcluded ? "text-danger line-through" : "text-success"
                          }`}
                        >
                          +{s.fundingAprPct.toFixed(2)}%
                        </div>
                        <div className="text-[10px] text-fgMuted">{weight}%</div>
                      </div>
                    </div>

                    {/* Row 2 on mobile: progress bar + Drop/Inspect chips */}
                    <div className="flex items-center gap-2.5 sm:w-auto sm:gap-3">
                      <div className="flex flex-1 items-center gap-2 sm:w-36 sm:flex-none">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, (weight / Math.max(strategy.maxSleeveWeightPct, weight, 1)) * 100)}%`,
                              backgroundColor: isExcluded
                                ? "var(--danger)"
                                : SEGMENT_TONES[idx % SEGMENT_TONES.length],
                            }}
                          />
                        </div>
                        <span className="hidden w-9 text-right font-mono text-xs font-medium text-fg tabular-nums sm:inline">
                          {weight}%
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                        <span
                          className={`hidden font-mono text-xs font-semibold tabular-nums sm:inline ${
                            isExcluded ? "text-danger line-through" : "text-success"
                          }`}
                        >
                          +{s.fundingAprPct.toFixed(2)}%
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSimulatedExcludedCoin((prev) => (prev === s.coin ? null : s.coin))
                          }
                          className="rounded-lg bg-surface px-2.5 py-1.5 text-[10px] font-medium text-fgSecondary transition hover:bg-cta hover:text-ctaFg"
                        >
                          {isExcluded ? "Restore" : "Drop"}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectSleeve(s.coin)}
                          className="inline-flex items-center gap-1 rounded-lg bg-surface px-2.5 py-1.5 text-[10px] font-medium text-fg transition hover:bg-elevated sm:text-[11px]"
                        >
                          Inspect
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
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
                  desc: "YieldXMetaVault.autoRotate() pulls idle liquidity out of paused, stale, divergent, or negative-basis vaults.",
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
                      <span className="font-mono text-[10px] text-fgMuted">
                        {sim.weights[s.coin] ?? 0}%
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-xs font-medium text-fg tabular-nums">
                      {fmtUsd(Math.round((depositUsd * (sim.weights[s.coin] ?? 0)) / 100))}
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
    </div>
  );
}
