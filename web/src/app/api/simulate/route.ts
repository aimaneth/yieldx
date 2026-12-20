import { NextRequest, NextResponse } from "next/server";
import { computeVaultDecision, type ScenarioPreset, type SimulationInput } from "@/lib/vaultEngine";

const ALLOWED_PRESETS = new Set<ScenarioPreset>([
  "NORMAL",
  "THIN_HYPERCORE_BOOK",
  "THIN_ELYSIUM_POOL",
  "STALE_EL1READ",
  "COINGECKO_DIVERGENCE",
]);

export const dynamic = "force-dynamic";

function finiteClamp(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<SimulationInput>;
    const input: SimulationInput = {
      ticker: String(body.ticker ?? "xyz:NVDA").slice(0, 32),
      depositUsd: finiteClamp(body.depositUsd, 0, 100_000_000, 100_000),
      basisBps: finiteClamp(body.basisBps, -10_000, 10_000, 32),
      fundingAprPct: finiteClamp(body.fundingAprPct, -1_000, 5_000, 14.5),
      hcDepth25BpsUsd: finiteClamp(body.hcDepth25BpsUsd, 0, 1_000_000_000, 500_000),
      cgPoolLiquidityUsd: finiteClamp(body.cgPoolLiquidityUsd, 0, 1_000_000_000, 1_500_000),
      realizedVol1hBps: finiteClamp(body.realizedVol1hBps, 0, 10_000, 45),
      flowImbalanceBps: finiteClamp(body.flowImbalanceBps, -10_000, 10_000, 400),
      expectedSlippageBps: finiteClamp(body.expectedSlippageBps, 0, 10_000, 8),
      staleAgeSec: finiteClamp(body.staleAgeSec, 0, 86_400, 1),
      divergenceBps: finiteClamp(body.divergenceBps, 0, 10_000, 18),
      marginRatioBps: finiteClamp(body.marginRatioBps, 0, 100_000, 3200),
      weekendRegime: Boolean(body.weekendRegime ?? false),
      callbackOutcome:
        body.callbackOutcome === "PARTIAL" || body.callbackOutcome === "FAILED"
          ? body.callbackOutcome
          : "FULL",
      scenarioPreset:
        typeof body.scenarioPreset === "string" && ALLOWED_PRESETS.has(body.scenarioPreset as ScenarioPreset)
          ? (body.scenarioPreset as ScenarioPreset)
          : undefined,
    };

    const result = computeVaultDecision(input);
    return NextResponse.json({ input, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid simulation request" },
      { status: 400 }
    );
  }
}
