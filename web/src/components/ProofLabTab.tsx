"use client";

import { useEffect, useState } from "react";
import { Check, Minus, Pause, Play, RotateCcw } from "lucide-react";
import type { ScenarioPreset, SimulationResult } from "@/lib/vaultEngine";
import { fmtUsd, type MarketsPayload } from "./types";

interface ProofLabTabProps {
  data: MarketsPayload;
}

interface PresetConfig {
  id: ScenarioPreset;
  label: string;
  tag: string;
  desc: string;
  overrides: {
    depositUsd: number;
    basisBps: number;
    fundingAprPct: number;
    hcDepth25BpsUsd: number;
    cgPoolLiquidityUsd: number;
    realizedVol1hBps: number;
    flowImbalanceBps: number;
    expectedSlippageBps: number;
    staleAgeSec: number;
    divergenceBps: number;
    marginRatioBps: number;
    weekendRegime: boolean;
  };
}

const PRESETS: PresetConfig[] = [
  {
    id: "NORMAL",
    label: "Normal Market",
    tag: "FULL",
    desc: "Deep books, fresh EL1Read, tight CoinGecko parity.",
    overrides: {
      depositUsd: 100_000,
      basisBps: 30,
      fundingAprPct: 16.5,
      hcDepth25BpsUsd: 500_000,
      cgPoolLiquidityUsd: 2_000_000,
      realizedVol1hBps: 45,
      flowImbalanceBps: 350,
      expectedSlippageBps: 8,
      staleAgeSec: 1,
      divergenceBps: 12,
      marginRatioBps: 3200,
      weekendRegime: false,
    },
  },
  {
    id: "THIN_HYPERCORE_BOOK",
    label: "Thin HyperCore",
    tag: "EL1READ",
    desc: "±25bps depth drops to $60K → caps leg at $15K.",
    overrides: {
      depositUsd: 100_000,
      basisBps: 35,
      fundingAprPct: 18.2,
      hcDepth25BpsUsd: 60_000,
      cgPoolLiquidityUsd: 2_000_000,
      realizedVol1hBps: 60,
      flowImbalanceBps: 150,
      expectedSlippageBps: 24,
      staleAgeSec: 1,
      divergenceBps: 15,
      marginRatioBps: 2800,
      weekendRegime: true,
    },
  },
  {
    id: "THIN_ELYSIUM_POOL",
    label: "Thin Spot Pool",
    tag: "COINGECKO",
    desc: "Elysium liquidity drops to $200K → caps at $10K.",
    overrides: {
      depositUsd: 100_000,
      basisBps: 32,
      fundingAprPct: 14.0,
      hcDepth25BpsUsd: 500_000,
      cgPoolLiquidityUsd: 200_000,
      realizedVol1hBps: 50,
      flowImbalanceBps: 200,
      expectedSlippageBps: 14,
      staleAgeSec: 1,
      divergenceBps: 10,
      marginRatioBps: 3000,
      weekendRegime: false,
    },
  },
  {
    id: "STALE_EL1READ",
    label: "Stale EL1Read",
    tag: "REVERT",
    desc: "Timestamp lags 20s → reverts StalePrecompileData.",
    overrides: {
      depositUsd: 100_000,
      basisBps: 30,
      fundingAprPct: 15.0,
      hcDepth25BpsUsd: 500_000,
      cgPoolLiquidityUsd: 2_000_000,
      realizedVol1hBps: 40,
      flowImbalanceBps: 0,
      expectedSlippageBps: 7,
      staleAgeSec: 20,
      divergenceBps: 10,
      marginRatioBps: 3000,
      weekendRegime: false,
    },
  },
  {
    id: "COINGECKO_DIVERGENCE",
    label: "Divergence Halt",
    tag: "BREAKER",
    desc: "EL1Read drifts +357 bps from CoinGecko → halted.",
    overrides: {
      depositUsd: 100_000,
      basisBps: 35,
      fundingAprPct: 15.0,
      hcDepth25BpsUsd: 500_000,
      cgPoolLiquidityUsd: 2_000_000,
      realizedVol1hBps: 55,
      flowImbalanceBps: 0,
      expectedSlippageBps: 8,
      staleAgeSec: 1,
      divergenceBps: 357,
      marginRatioBps: 3000,
      weekendRegime: false,
    },
  },
];

// Matches Foundry test_WeekendRallyAutoDeleverageGuard (+18% weekend stock rally)
const CRISIS_FRAMES = [
  { t: "Sat 21:00", pxMove: 0, naiveMargin: 32.0, ebMargin: 32.0, ebEvent: "Normal — both vaults fully hedged ($50K short)." },
  { t: "Sat 21:05", pxMove: 4, naiveMargin: 27.6, ebMargin: 27.6, ebEvent: "Breaking news hits weekend perp book (+4%)." },
  { t: "Sat 21:06", pxMove: 9, naiveMargin: 21.8, ebMargin: 21.8, ebEvent: "EL1Read monitors live margin every 100ms." },
  { t: "Sat 21:07", pxMove: 13, naiveMargin: 16.4, ebMargin: 16.4, ebEvent: "Approaching 15.0% safety guard threshold." },
  { t: "Sat 21:08", pxMove: 15, naiveMargin: 14.2, ebMargin: 14.2, ebEvent: "TRIGGER: EL1Read detects margin < 15%. Fires checkAndDeleverage()!" },
  { t: "Sat 21:08+100ms", pxMove: 16, naiveMargin: 12.1, ebMargin: 23.4, ebEvent: "CoreWriter trims 50% reduce-only within ±25bps book depth." },
  { t: "Sat 21:09", pxMove: 18, naiveMargin: 9.4, ebMargin: 24.8, ebEvent: "Naive vault hits liquidation. YieldX stays solvent." },
  { t: "Mon 09:30", pxMove: 18, naiveMargin: 0.0, ebMargin: 24.8, ebEvent: "Result: Naive wiped out; YieldX preserved principal." },
];

export function ProofLabTab({ data }: ProofLabTabProps) {
  const [preset, setPreset] = useState<ScenarioPreset>("NORMAL");
  const [params, setParams] = useState(PRESETS[0].overrides);
  const [result, setResult] = useState<SimulationResult | null>(null);

  // Crisis Replay state
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (frameIdx >= CRISIS_FRAMES.length - 1) {
      setPlaying(false);
      return;
    }
    const id = setTimeout(() => setFrameIdx((i) => i + 1), 900);
    return () => clearTimeout(id);
  }, [playing, frameIdx]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ticker: "xyz:NVDA",
        ...params,
        callbackOutcome: "FULL",
        scenarioPreset: preset,
      }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled) setResult(j.result);
      });
    return () => {
      cancelled = true;
    };
  }, [params, preset]);

  const frame = CRISIS_FRAMES[frameIdx];
  const naiveLiquidated = frame.naiveMargin <= 10;

  const maxBar = Math.max(
    params.depositUsd / 2,
    result?.cgSpotCapUsd ?? 1,
    result?.hcDepthCapUsd ?? 1,
    1
  );

  const barPct = (val: number) => `${Math.min(100, Math.max(2, (val / maxBar) * 100))}%`;

  return (
    <div className="min-w-0 space-y-4">
      {/* WOW: Weekend Rally Auto-Deleverage Replay */}
      <div className="rounded-2xl bg-surface p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-block rounded-full bg-inset px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fgSecondary">
              Risk &amp; Audit Lab · Crisis Replay
            </span>
            <h2 className="mt-2 text-base font-semibold text-fg">
              Weekend +18% Stock Rally: Naive Vault vs. YieldX
            </h2>
            <p className="mt-0.5 text-xs text-fgMuted">
              Mirrors Foundry test <code className="break-all">test_WeekendRallyAutoDeleverageGuard</code> — press play to
              watch EL1Read save the short leg in 100ms.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (frameIdx >= CRISIS_FRAMES.length - 1) setFrameIdx(0);
                setPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cta px-4 py-2 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : frameIdx >= CRISIS_FRAMES.length - 1 ? "Replay" : "Play Crisis"}
            </button>
            <button
              onClick={() => {
                setPlaying(false);
                setFrameIdx(0);
              }}
              className="rounded-xl bg-inset p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
              aria-label="Reset replay"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          {/* Naive Vault */}
          <div
            className="min-w-0 space-y-3 rounded-2xl p-4 sm:p-5"
            style={{
              backgroundColor: naiveLiquidated ? "var(--danger-bg)" : "var(--bg-inset)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-fg">Naive Basis Vault (No EL1Read)</span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                  naiveLiquidated ? "text-danger" : "bg-surface text-fgSecondary"
                }`}
              >
                {naiveLiquidated ? "LIQUIDATED" : "AT RISK"}
              </span>
            </div>
            <div className="font-mono text-2xl font-medium tabular-nums text-fg sm:text-3xl">
              <span className={naiveLiquidated ? "text-danger" : ""}>
                {frame.naiveMargin.toFixed(1)}%
              </span>
              <span className="ml-2 text-xs font-sans text-fgMuted">margin ratio</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(2, (frame.naiveMargin / 32) * 100)}%`,
                  backgroundColor: naiveLiquidated ? "var(--danger)" : "var(--bar-2)",
                }}
              />
            </div>
          </div>

          {/* YieldX Vault */}
          <div
            className="min-w-0 space-y-3 rounded-2xl p-4 sm:p-5"
            style={{
              backgroundColor: frameIdx >= 5 ? "var(--success-bg)" : "var(--bg-inset)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-fg">
                YieldX (EL1Read + CoreWriter)
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold text-success"
                style={{ backgroundColor: "var(--success-bg)" }}
              >
                {frameIdx >= 5 ? "AUTO-DELEVERAGED" : frameIdx === 4 ? "TRIGGERED <15%" : "PROTECTED"}
              </span>
            </div>
            <div className="font-mono text-2xl font-medium tabular-nums text-success sm:text-3xl">
              {frame.ebMargin.toFixed(1)}%
              <span className="ml-2 text-xs font-sans text-fgMuted">margin ratio</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(4, (frame.ebMargin / 32) * 100)}%`,
                  backgroundColor: "var(--success)",
                }}
              />
            </div>
          </div>
        </div>

        {/* Replay Scrubber + Event Narration */}
        <div className="rounded-xl bg-inset p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-medium text-fg">
              {frame.t} · Stock +{frame.pxMove}%
            </span>
            <span className="text-fgSecondary">{frame.ebEvent}</span>
          </div>
          <input
            type="range"
            min={0}
            max={CRISIS_FRAMES.length - 1}
            step={1}
            value={frameIdx}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            className="w-full"
          />
        </div>
      </div>

      {/* 5 Stress-Test Presets */}
      <div className="rounded-2xl bg-surface p-4 sm:p-6">
        <div className="mb-4">
          <h2 className="text-sm font-medium text-fg">Precompile &amp; CoinGecko Proof Lab</h2>
          <p className="mt-0.5 text-xs text-fgMuted">
            Toggle market regimes to verify EL1Read and CoinGecko controls independently.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {PRESETS.map((p) => {
            const active = preset === p.id;
            return (
              <button
                key={p.id}
                onClick={() => {
                  setPreset(p.id);
                  setParams(p.overrides);
                }}
                className={`rounded-xl p-4 text-left transition ${
                  active
                    ? "bg-cta text-ctaFg"
                    : "bg-inset text-fgSecondary hover:bg-elevated hover:text-fg"
                }`}
              >
                <span
                  className={`inline-block rounded-md px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider ${
                    active ? "bg-ctaFg/15 text-ctaFg" : "bg-elevated text-fgSecondary"
                  }`}
                >
                  {p.tag}
                </span>
                <div className="mt-2.5 text-xs font-medium">{p.label}</div>
                <div className="mt-1 text-[11px] leading-snug opacity-75">{p.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 rounded-2xl bg-surface p-4 sm:p-6 lg:col-span-5">
          <h3 className="text-sm font-medium text-fg">Override Inputs</h3>

          <SliderRow
            label="HyperCore ±25bps Depth"
            value={params.hcDepth25BpsUsd}
            min={20_000}
            max={600_000}
            step={10_000}
            display={fmtUsd(params.hcDepth25BpsUsd)}
            onChange={(v) => setParams({ ...params, hcDepth25BpsUsd: v })}
          />
          <SliderRow
            label="Elysium Pool Liquidity"
            value={params.cgPoolLiquidityUsd}
            min={50_000}
            max={2_500_000}
            step={50_000}
            display={fmtUsd(params.cgPoolLiquidityUsd)}
            onChange={(v) => setParams({ ...params, cgPoolLiquidityUsd: v })}
          />
          <SliderRow
            label="EL1Read Timestamp Age"
            value={params.staleAgeSec}
            min={0}
            max={30}
            step={1}
            display={`${params.staleAgeSec}s`}
            onChange={(v) => setParams({ ...params, staleAgeSec: v })}
          />
          <SliderRow
            label="Sequencer Price Drift"
            value={params.divergenceBps}
            min={0}
            max={500}
            step={5}
            display={`${params.divergenceBps} bps`}
            onChange={(v) => setParams({ ...params, divergenceBps: v })}
          />
          <SliderRow
            label="Short Margin Ratio"
            value={params.marginRatioBps}
            min={800}
            max={4000}
            step={100}
            display={`${(params.marginRatioBps / 100).toFixed(1)}%`}
            onChange={(v) => setParams({ ...params, marginRatioBps: v })}
          />
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-7">
          <div className="space-y-4 rounded-2xl bg-surface p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-fg">Dual-Cap Sizing Waterfall</h3>
              {result && (
                <span
                  className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium ${
                    result.canExecute ? "text-success" : "text-danger"
                  }`}
                  style={{
                    backgroundColor: result.canExecute ? "var(--success-bg)" : "var(--danger-bg)",
                  }}
                >
                  {result.canExecute
                    ? `EXECUTE · ${result.bindingConstraint}`
                    : `HALTED · ${result.revertError}`}
                </span>
              )}
            </div>

            {result && (
              <div className="space-y-3.5 font-mono text-xs tabular-nums">
                <WaterfallBar
                  label="50% Capital Split"
                  value={result.rawDeployableUsd}
                  pct={barPct(result.rawDeployableUsd)}
                  color="var(--bar-1)"
                />
                <WaterfallBar
                  label="CoinGecko Spot Cap (5%)"
                  value={result.cgSpotCapUsd}
                  pct={barPct(result.cgSpotCapUsd)}
                  color="var(--bar-2)"
                />
                <WaterfallBar
                  label="EL1Read Depth Cap (25%)"
                  value={result.hcDepthCapUsd}
                  pct={barPct(result.hcDepthCapUsd)}
                  color="var(--bar-3)"
                />
                <WaterfallBar
                  label="Effective On-Chain Leg"
                  value={result.effectiveLegUsd}
                  pct={result.canExecute ? barPct(result.effectiveLegUsd) : "2%"}
                  color={result.canExecute ? "var(--success)" : "var(--danger)"}
                />
              </div>
            )}

            {result?.revertReason && (
              <div
                className="rounded-xl p-4 text-xs text-danger"
                style={{ backgroundColor: "var(--danger-bg)" }}
              >
                <div className="font-mono font-medium">{result.revertError}</div>
                <div className="mt-1 opacity-90">{result.revertReason}</div>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-surface p-4 sm:p-6">
            <h3 className="mb-3 text-sm font-medium text-fg">Safety Matrix</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {result?.checks.map((c) => (
                <div
                  key={c.name}
                  className="flex items-start gap-2.5 rounded-xl p-3 text-xs"
                  style={{
                    backgroundColor: c.passed ? "var(--bg-inset)" : "var(--danger-bg)",
                  }}
                >
                  <div
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                      c.passed ? "text-success" : "text-danger"
                    }`}
                    style={{
                      backgroundColor: c.passed ? "var(--success-bg)" : "var(--danger-bg)",
                    }}
                  >
                    {c.passed ? (
                      <Check className="h-2.5 w-2.5" />
                    ) : (
                      <Minus className="h-2.5 w-2.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-fg">{c.name}</div>
                    <div className="mt-0.5 text-[11px] text-fgMuted">
                      {c.source} · {c.detail}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* CoinGecko Endpoint Audit Table — Risk & Audit Lab */}
      <div className="min-w-0 rounded-2xl bg-surface p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-medium text-fg">
              CoinGecko API → Vault Risk Feed Audit
            </h3>
            <p className="mt-0.5 text-xs text-fgMuted">
              Live Elysium liquidity checks, hourly volatility feeds, and sequencer divergence guards.
            </p>
          </div>
          <span className="text-[11px] text-fgMuted">Data by CoinGecko API</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] border-separate border-spacing-y-1.5 text-left text-xs">
            <thead>
              <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                <th className="px-4 py-1.5">Endpoint</th>
                <th className="px-3 py-1.5">Decision Powered</th>
                <th className="px-3 py-1.5 text-right">Status</th>
                <th className="px-4 py-1.5 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="font-mono text-[11px] tabular-nums">
              {data.coingecko.endpoints.map((ep) => (
                <tr key={ep.endpoint} className="bg-row transition hover:bg-rowHover">
                  <td className="rounded-l-xl px-4 py-2.5 text-fg break-all">{ep.endpoint}</td>
                  <td className="px-3 py-2.5 font-sans text-fgSecondary">{ep.decisionPowered}</td>
                  <td
                    className={`px-3 py-2.5 text-right font-medium ${
                      ep.ok ? "text-success" : "text-danger"
                    }`}
                  >
                    {ep.ok ? `${ep.status}` : `ERR ${ep.status}`}
                  </td>
                  <td className="rounded-r-xl px-4 py-2.5 text-right text-fgMuted">
                    {ep.latencyMs} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-fgSecondary">{label}</span>
        <span className="font-mono font-medium text-fg tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
}

function WaterfallBar({
  label,
  value,
  pct,
  color,
}: {
  label: string;
  value: number;
  pct: string;
  color: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between">
        <span className="font-sans text-fgSecondary">{label}</span>
        <span className="font-medium text-fg">{fmtUsd(value)}</span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-inset">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: pct, backgroundColor: color }}
        />
      </div>
    </div>
  );
}
