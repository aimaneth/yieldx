"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Star } from "lucide-react";
import type { L2Metrics } from "@/lib/hyperliquid";
import type { CrossVenueArb } from "@/lib/strategies";
import { InfoTooltip } from "./InfoTooltip";
import { TokenAvatar } from "./TokenAvatar";
import { fmtCompactUsd, fmtUsd } from "./types";

interface CrossVenueArbViewProps {
  arb: CrossVenueArb;
  depositUsd: number;
  proMode?: boolean;
  isStarred?: boolean;
  onToggleStar?: () => void;
  mobileCtaSlot?: React.ReactNode;
}

type ArbSubTab = "legs" | "how" | "depth";

function DepthPanel({ label, coin, l2 }: { label: string; coin: string; l2: L2Metrics | null }) {
  const d10 = l2?.depth10BpsUsd ?? 0;
  const d25 = l2?.depth25BpsUsd ?? 0;
  const d50 = l2?.depth50BpsUsd ?? 0;
  const maxD = Math.max(d50, d25, d10, 1);

  return (
    <div className="space-y-3 rounded-xl bg-inset p-4">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-fg">{label}</span>
        <span className="font-mono text-[10px] text-fgMuted">{coin}</span>
      </div>
      <div className="space-y-2.5 font-mono text-[11px] tabular-nums">
        {[
          { band: "±10 bps", val: d10, bar: "var(--bar-3)" },
          { band: "±25 bps", val: d25, bar: "var(--fg-primary)" },
          { band: "±50 bps", val: d50, bar: "var(--bar-2)" },
        ].map((row) => (
          <div key={row.band} className="flex items-center gap-2.5">
            <span className="w-14 text-fgMuted">{row.band}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.min(100, Math.max(4, (row.val / maxD) * 100))}%`,
                  backgroundColor: row.bar,
                }}
              />
            </div>
            <span className="w-16 text-right text-fg">{l2 ? fmtCompactUsd(row.val) : "…"}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1 text-center font-mono text-[10px] text-fgMuted">
        <div className="rounded-lg bg-surface py-2">
          <div className="font-sans text-[9px]">$10K Slip</div>
          <div className="mt-0.5 font-medium text-fg">
            {l2 ? `${l2.slippage10kBps.toFixed(1)} bps` : "—"}
          </div>
        </div>
        <div className="rounded-lg bg-surface py-2">
          <div className="font-sans text-[9px]">$50K Slip</div>
          <div className="mt-0.5 font-medium text-fg">
            {l2 ? `${l2.slippage50kBps.toFixed(1)} bps` : "—"}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CrossVenueArbView({
  arb,
  depositUsd,
  proMode = false,
  isStarred = false,
  onToggleStar,
  mobileCtaSlot,
}: CrossVenueArbViewProps) {
  const [subTab, setSubTab] = useState<ArbSubTab>("legs");
  const [movePct, setMovePct] = useState(15);
  const [longL2, setLongL2] = useState<L2Metrics | null>(null);
  const [shortL2, setShortL2] = useState<L2Metrics | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLongL2(null);
    setShortL2(null);

    Promise.all([
      fetch(`/api/l2?coin=${encodeURIComponent(arb.longLeg.coin)}`, { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null),
      fetch(`/api/l2?coin=${encodeURIComponent(arb.shortLeg.coin)}`, { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null),
    ]).then(([lJson, sJson]) => {
      if (cancelled) return;
      if (lJson?.l2) setLongL2(lJson.l2 as L2Metrics);
      if (sJson?.l2) setShortL2(sJson.l2 as L2Metrics);
    });

    return () => {
      cancelled = true;
    };
  }, [arb.longLeg.coin, arb.shortLeg.coin]);

  const effectiveLeg = Math.min(Math.round(depositUsd / 2), arb.safeLegCapUsd);
  const longPnl = Math.round(effectiveLeg * (movePct / 100));
  const shortPnl = -longPnl;
  const monthlyEstUsd = Math.round((effectiveLeg * (Math.max(0, arb.netSpreadAprPct) / 100)) / 12);

  return (
    <div className="min-w-0 space-y-4">
      {/* Module 1: Hero Summary */}
      <div className="rounded-2xl bg-surface p-4 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <TokenAvatar src={arb.logoUrl} symbol={arb.canonicalSymbol} size={42} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-fg sm:text-xl">
                  {arb.canonicalSymbol} Cross-Venue Arb
                </h2>
                {onToggleStar && (
                  <button
                    type="button"
                    onClick={onToggleStar}
                    aria-label={isStarred ? "Remove from watchlist" : "Save to watchlist"}
                    className={`rounded-lg p-1 transition hover:bg-inset ${
                      isStarred ? "text-fg" : "text-fgMuted hover:text-fg"
                    }`}
                  >
                    <Star className={`h-4 w-4 ${isStarred ? "fill-current" : ""}`} />
                  </button>
                )}
                <span className="rounded-full bg-inset px-2.5 py-0.5 font-mono text-[10px] font-medium text-fgSecondary">
                  Perp-to-Perp · Zero Spot Pool
                </span>
              </div>
              <p className="mt-0.5 text-xs text-fgMuted">
                {proMode
                  ? `Long ${arb.longLeg.coin} + Short ${arb.shortLeg.coin} via ElysiumCoreWriter`
                  : `Pairs two ${arb.canonicalSymbol} markets to capture their rate gap`}
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-medium text-success"
            style={{ backgroundColor: "var(--success-bg)" }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{proMode ? "Dual-Venue Guard" : "Auto-Protected"}</span>
            <InfoTooltip
              align="right"
              title="Paired Venue Checks"
              body="EL1Read verifies freshness, ±25bps book depth, mark price parity (≤150 bps), and margin ratios simultaneously on both HIP-3 venues."
            />
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-7 sm:grid-cols-4 sm:gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              {proMode ? "Net Spread APR" : "Yearly Spread"}
              <InfoTooltip
                align="left"
                title="Annualized Funding Spread"
                body="Short venue funding minus Long venue funding, net of conservative 1.2% annualized execution drag."
              />
            </div>
            <div
              className={`mt-2 font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl ${
                arb.netSpreadAprPct > 0 ? "text-success" : "text-fg"
              }`}
            >
              {arb.netSpreadAprPct > 0 ? "+" : ""}
              {arb.netSpreadAprPct.toFixed(2)}%
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              Gross +{arb.grossSpreadAprPct.toFixed(2)}%
            </div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              {proMode ? "Mark Parity" : "Monthly Est."}
              <InfoTooltip
                title={proMode ? "Cross-Venue Price Diff" : "Estimated Monthly Payout"}
                body={
                  proMode
                    ? "Mark price spread between both venues. On-chain contract reverts if parity drifts past 150 bps."
                    : "Estimated monthly earnings on the hedged capital at the live net spread."
                }
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              {proMode
                ? `${arb.markSpreadBps >= 0 ? "+" : "−"}${Math.abs(arb.markSpreadBps).toFixed(1)}`
                : fmtUsd(monthlyEstUsd)}
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {proMode ? "bps (≤150 max)" : `On ${fmtCompactUsd(effectiveLeg)}/leg`}
            </div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              Price Risk
              <InfoTooltip
                title="Zero Asset Beta"
                body="1× Long perp offsets 1× Short perp on the exact same underlying asset dollar for dollar."
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              $0
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {proMode ? "1× Long / 1× Short" : "Fully hedged"}
            </div>
          </div>

          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
              {proMode ? "Safe Capacity" : "Pairs Active"}
              <InfoTooltip
                align="right"
                title={proMode ? "Dual-Leg Cap" : "Venues Paired"}
                body={
                  proMode
                    ? "Bounded by the thinner of the two venues so both legs execute symmetrically without unhedged slippage."
                    : "Opens equal opposing positions across both HyperCore venues simultaneously."
                }
              />
            </div>
            <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
              {proMode ? fmtCompactUsd(arb.safeLegCapUsd) : `${arb.longLeg.dex} / ${arb.shortLeg.dex}`}
            </div>
            <div className="mt-1 text-[11px] text-fgMuted">
              {proMode ? `Min OI ${fmtCompactUsd(arb.minOiUsd)}` : "Zero spot pool needed"}
            </div>
          </div>
        </div>
        {mobileCtaSlot && <div className="mt-5 lg:hidden">{mobileCtaSlot}</div>}
      </div>

      {/* Module 2: Sub-Tabbed Detail Card */}
      <div className="space-y-5 rounded-2xl bg-surface p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex max-w-full gap-1 overflow-x-auto no-scrollbar rounded-xl bg-inset p-1">
            {(
              [
                { id: "legs", label: "Spread & Legs" },
                { id: "how", label: "How It Works" },
                { id: "depth", label: "Dual Live Depth" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-medium transition sm:px-3.5 sm:text-xs ${
                  subTab === t.id ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <span className="rounded-full bg-inset px-2.5 py-1 font-mono text-[10px] uppercase text-fgMuted">
            {arb.longLeg.dex} ↔ {arb.shortLeg.dex}
          </span>
        </div>

        {subTab === "legs" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-3 rounded-xl bg-inset p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TokenAvatar src={arb.logoUrl} symbol={arb.canonicalSymbol} size={24} />
                    <div>
                      <div className="text-xs font-semibold text-fg">Long {arb.longLeg.coin}</div>
                      <div className="text-[10px] uppercase text-fgMuted">
                        Venue {arb.longLeg.dex} · Leg 1
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-fg tabular-nums">
                    +{fmtUsd(effectiveLeg)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface p-2.5 text-center font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">Funding</div>
                    <div
                      className={`mt-0.5 font-medium ${
                        arb.longLeg.fundingAprPct < 0 ? "text-success" : "text-fgSecondary"
                      }`}
                    >
                      {arb.longLeg.fundingAprPct > 0 ? "+" : ""}
                      {arb.longLeg.fundingAprPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">Mark</div>
                    <div className="mt-0.5 text-fg">
                      {fmtUsd(arb.longLeg.markPx, arb.longLeg.markPx < 1 ? 4 : 2)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">OI</div>
                    <div className="mt-0.5 text-fgSecondary">
                      {fmtCompactUsd(arb.longLeg.openInterestUsd)}
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-fgMuted">
                  {arb.longLeg.fundingAprPct < 0
                    ? "Negative funding means shorts pay longs hourly on this venue."
                    : "Lower funding rate reduces carry cost on the long hedge."}
                </p>
              </div>

              <div className="space-y-3 rounded-xl bg-inset p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TokenAvatar src={arb.logoUrl} symbol={arb.canonicalSymbol} size={24} />
                    <div>
                      <div className="text-xs font-semibold text-fg">Short {arb.shortLeg.coin}</div>
                      <div className="text-[10px] uppercase text-fgMuted">
                        Venue {arb.shortLeg.dex} · Leg 2
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-fg tabular-nums">
                    −{fmtUsd(effectiveLeg)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface p-2.5 text-center font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">Funding</div>
                    <div
                      className={`mt-0.5 font-medium ${
                        arb.shortLeg.fundingAprPct > 0 ? "text-success" : "text-fgSecondary"
                      }`}
                    >
                      {arb.shortLeg.fundingAprPct > 0 ? "+" : ""}
                      {arb.shortLeg.fundingAprPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">Mark</div>
                    <div className="mt-0.5 text-fg">
                      {fmtUsd(arb.shortLeg.markPx, arb.shortLeg.markPx < 1 ? 4 : 2)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[9px] text-fgMuted">OI</div>
                    <div className="mt-0.5 text-fgSecondary">
                      {fmtCompactUsd(arb.shortLeg.openInterestUsd)}
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-fgMuted">
                  {arb.shortLeg.fundingAprPct > 0
                    ? "Positive funding pays shorts hourly on this venue."
                    : "Less negative rate locks in the cross-venue spread."}
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-fg">
                  What if {arb.canonicalSymbol} moves {movePct > 0 ? "+" : ""}
                  {movePct}%?
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    movePct > 0 ? "text-success" : movePct < 0 ? "text-danger" : "text-fg"
                  }`}
                >
                  {movePct > 0 ? "+" : ""}
                  {movePct}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={movePct}
                onChange={(e) => setMovePct(Number(e.target.value))}
                className="w-full"
              />
              <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums">
                <div className="rounded-lg bg-surface py-2.5">
                  <div className="font-sans text-[10px] text-fgMuted">Long PnL</div>
                  <div
                    className={`mt-0.5 font-medium ${
                      longPnl > 0 ? "text-success" : longPnl < 0 ? "text-danger" : "text-fg"
                    }`}
                  >
                    {longPnl >= 0 ? "+" : "−"}
                    {fmtUsd(Math.abs(longPnl))}
                  </div>
                </div>
                <div className="rounded-lg bg-surface py-2.5">
                  <div className="font-sans text-[10px] text-fgMuted">Short PnL</div>
                  <div
                    className={`mt-0.5 font-medium ${
                      shortPnl > 0 ? "text-success" : shortPnl < 0 ? "text-danger" : "text-fg"
                    }`}
                  >
                    {shortPnl >= 0 ? "+" : "−"}
                    {fmtUsd(Math.abs(shortPnl))}
                  </div>
                </div>
                <div
                  className="rounded-lg py-2.5 text-success"
                  style={{ backgroundColor: "var(--success-bg)" }}
                >
                  <div className="font-sans text-[10px] opacity-85">Net Impact</div>
                  <div className="mt-0.5 font-semibold">$0.00</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {subTab === "how" && (
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                num: "01",
                title: "Zero Spot Liquidity Needed",
                desc: "Both legs execute directly as perpetuals across separate HIP-3 DEXs via HyperCore order books, unlocking stocks without tokenized spot pools.",
              },
              {
                num: "02",
                title: "Paired-Nonce State Machine",
                desc: "YieldXCrossVenueVault emits both Long and Short intents atomically and tracks both nonces independently. Partial fills trigger retryExposedLeg().",
              },
              {
                num: "03",
                title: "Symmetric 100ms Guard",
                desc: "If either venue's margin ratio falls below 15%, checkAndDeleverage() reduces both legs equally in the same block to keep delta at zero.",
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
        )}

        {subTab === "depth" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <DepthPanel label={`Long (${arb.longLeg.dex})`} coin={arb.longLeg.coin} l2={longL2} />
            <DepthPanel label={`Short (${arb.shortLeg.dex})`} coin={arb.shortLeg.coin} l2={shortL2} />
          </div>
        )}
      </div>
    </div>
  );
}
