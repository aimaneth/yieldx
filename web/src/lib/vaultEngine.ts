export type MarketRegime = "OPEN" | "AFTER_HOURS" | "WEEKEND_24_7";

export type ScenarioPreset =
  | "NORMAL"
  | "THIN_HYPERCORE_BOOK"
  | "THIN_ELYSIUM_POOL"
  | "STALE_EL1READ"
  | "COINGECKO_DIVERGENCE";

export type BindingConstraint =
  | "AVAILABLE_CAPITAL"
  | "COINGECKO_SPOT_LIQUIDITY"
  | "EL1READ_HYPERCORE_DEPTH"
  | "SLIPPAGE_SCALED";

export interface MarketRegimeInfo {
  regime: MarketRegime;
  label: string;
  etTimeString: string;
  minBasisHurdleBps: number;
  note: string;
}

export function detectUsEquityRegime(now: Date = new Date()): MarketRegimeInfo {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 12);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const mins = hour * 60 + minute;

  const isWeekend =
    weekday === "Sat" ||
    weekday === "Sun" ||
    (weekday === "Fri" && mins >= 20 * 60) ||
    (weekday === "Mon" && mins < 4 * 60);

  const etTimeString = `${weekday} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} ET`;

  if (isWeekend) {
    return {
      regime: "WEEKEND_24_7",
      label: "Weekend 24/7 Regime",
      etTimeString,
      minBasisHurdleBps: 25,
      note: "Traditional equities closed. HIP-3 funding & basis can widen — elevated hurdle active.",
    };
  }
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) {
    return {
      regime: "OPEN",
      label: "US Market Open",
      etTimeString,
      minBasisHurdleBps: 10,
      note: "NYSE/NASDAQ active. Tight oracle parity and deep equity arbitrage liquidity.",
    };
  }
  return {
    regime: "AFTER_HOURS",
    label: "After-Hours Regime",
    etTimeString,
    minBasisHurdleBps: 18,
    note: "Extended hours trading. Moderate basis hurdle protecting thin-book rebalances.",
  };
}

export interface SimulationInput {
  ticker: string;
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
  callbackOutcome: "FULL" | "PARTIAL" | "FAILED";
  scenarioPreset?: ScenarioPreset;
}

export interface SimulationResult {
  canExecute: boolean;
  revertError: string | null;
  revertReason: string | null;
  bindingConstraint: BindingConstraint;
  rawDeployableUsd: number;
  cgSpotCapUsd: number;
  hcDepthCapUsd: number;
  effectiveLegUsd: number;
  reservedMarginUsd: number;
  requiredMinBasisBps: number;
  slippageAdjustedNetAprPct: number;
  estAnnualYieldUsd: number;
  hedgeStateAfterEmit: "PENDING_HEDGE" | "IDLE";
  hedgeStateAfterCallback: "HEDGED" | "PARTIAL_UNHEDGED" | "IDLE";
  filledNotionalUsd: number;
  unhedgedDeltaUsd: number;
  autoDeleverageTriggered: boolean;
  solidityTrace: string[];
  checks: Array<{
    name: string;
    source: "EL1Read" | "CoinGecko API" | "ElysiumCoreWriter";
    passed: boolean;
    detail: string;
  }>;
}

const RISK_PARAMS = {
  maxFreshnessAgeSec: 5,
  maxPriceDivergenceBps: 150,
  minBasisNormalBps: 10,
  minBasisWeekendBps: 25,
  maxSlippageBps: 50,
  cgSpotPoolCapBps: 500, // 5%
  hcDepthCapBps: 2500, // 25%
  minMarginRatioBps: 1500, // 15%
};

export function computeVaultDecision(input: SimulationInput): SimulationResult {
  const rawDeployableUsd = Math.round(input.depositUsd / 2);
  const cgSpotCapUsd = Math.round((input.cgPoolLiquidityUsd * RISK_PARAMS.cgSpotPoolCapBps) / 10_000);
  const hcDepthCapUsd = Math.round((input.hcDepth25BpsUsd * RISK_PARAMS.hcDepthCapBps) / 10_000);

  let effectiveLegUsd = rawDeployableUsd;
  let bindingConstraint: BindingConstraint = "AVAILABLE_CAPITAL";

  if (cgSpotCapUsd < effectiveLegUsd) {
    effectiveLegUsd = cgSpotCapUsd;
    bindingConstraint = "COINGECKO_SPOT_LIQUIDITY";
  }
  if (hcDepthCapUsd < effectiveLegUsd) {
    effectiveLegUsd = hcDepthCapUsd;
    bindingConstraint = "EL1READ_HYPERCORE_DEPTH";
  }
  if (input.flowImbalanceBps < -4000 && effectiveLegUsd > 0) {
    effectiveLegUsd = Math.round(effectiveLegUsd * 0.75);
    bindingConstraint = "SLIPPAGE_SCALED";
  }

  const baseMinBasis = input.weekendRegime
    ? RISK_PARAMS.minBasisWeekendBps
    : RISK_PARAMS.minBasisNormalBps;
  const requiredMinBasisBps = baseMinBasis + Math.round(input.realizedVol1hBps / 10);

  const freshOk = input.staleAgeSec <= RISK_PARAMS.maxFreshnessAgeSec;
  const divergenceOk = input.divergenceBps <= RISK_PARAMS.maxPriceDivergenceBps;
  const basisOk = input.basisBps >= requiredMinBasisBps;
  const slippageOk = input.expectedSlippageBps <= RISK_PARAMS.maxSlippageBps;
  const marginHealthy = input.marginRatioBps >= RISK_PARAMS.minMarginRatioBps;

  let revertError: string | null = null;
  let revertReason: string | null = null;

  if (!freshOk) {
    revertError = "StalePrecompileData()";
    revertReason = `EL1Read timestamp lagged ${input.staleAgeSec}s > max ${RISK_PARAMS.maxFreshnessAgeSec}s freshness window.`;
  } else if (!divergenceOk) {
    revertError = `SequencerPriceDivergence(${input.divergenceBps}, ${RISK_PARAMS.maxPriceDivergenceBps})`;
    revertReason = `Sequencer-attested EL1Read oracle diverged ${input.divergenceBps} bps from CoinGecko /simple/price reference (cap ${RISK_PARAMS.maxPriceDivergenceBps} bps).`;
  } else if (!slippageOk) {
    revertError = `SlippageTooHigh(${input.expectedSlippageBps}, ${RISK_PARAMS.maxSlippageBps})`;
    revertReason = `EL1Read expected slippage ${input.expectedSlippageBps} bps exceeds safety cap ${RISK_PARAMS.maxSlippageBps} bps.`;
  } else if (!basisOk) {
    revertError = `BasisBelowThreshold(${input.basisBps.toFixed(1)}, ${requiredMinBasisBps})`;
    revertReason = `Live basis ${input.basisBps.toFixed(1)} bps is below volatility/market-hours hurdle ${requiredMinBasisBps} bps.`;
  } else if (effectiveLegUsd <= 0) {
    revertError = "ZeroAmount()";
    revertReason = "Effective leg size collapsed to $0 under liquidity caps.";
  }

  const canExecute = revertError === null;
  const reservedMarginUsd = input.depositUsd - effectiveLegUsd;

  // Slippage-adjusted annual yield (amortize round-trip entry+exit slippage over 14d hold)
  const roundTripSlippageApr = ((input.expectedSlippageBps * 2) / 100) * (365 / 14);
  const netApr = canExecute ? Math.max(0, Number((input.fundingAprPct - roundTripSlippageApr).toFixed(2))) : 0;
  const estAnnualYieldUsd = Math.round((effectiveLegUsd * (netApr / 100)));

  let filledNotionalUsd = 0;
  let unhedgedDeltaUsd = 0;
  let hedgeStateAfterCallback: "HEDGED" | "PARTIAL_UNHEDGED" | "IDLE" = "IDLE";

  if (canExecute) {
    if (input.callbackOutcome === "FULL") {
      filledNotionalUsd = effectiveLegUsd;
      unhedgedDeltaUsd = 0;
      hedgeStateAfterCallback = "HEDGED";
    } else if (input.callbackOutcome === "PARTIAL") {
      filledNotionalUsd = Math.round(effectiveLegUsd * 0.6);
      unhedgedDeltaUsd = effectiveLegUsd - filledNotionalUsd;
      hedgeStateAfterCallback = "PARTIAL_UNHEDGED";
    } else {
      filledNotionalUsd = 0;
      unhedgedDeltaUsd = effectiveLegUsd;
      hedgeStateAfterCallback = "PARTIAL_UNHEDGED";
    }
  }

  const checks: SimulationResult["checks"] = [
    {
      name: "HyperCore Timestamp Freshness",
      source: "EL1Read",
      passed: freshOk,
      detail: `${input.staleAgeSec}s age (limit ${RISK_PARAMS.maxFreshnessAgeSec}s)`,
    },
    {
      name: "Sequencer-Divergence Circuit Breaker",
      source: "CoinGecko API",
      passed: divergenceOk,
      detail: `${input.divergenceBps} bps drift (limit ${RISK_PARAMS.maxPriceDivergenceBps} bps)`,
    },
    {
      name: "Spot-Leg Pool Liquidity Cap",
      source: "CoinGecko API",
      passed: cgSpotCapUsd > 0,
      detail: `5% of $${input.cgPoolLiquidityUsd.toLocaleString()} = $${cgSpotCapUsd.toLocaleString()}`,
    },
    {
      name: "HyperCore ±25bps Depth Cap",
      source: "EL1Read",
      passed: hcDepthCapUsd > 0,
      detail: `25% of $${input.hcDepth25BpsUsd.toLocaleString()} = $${hcDepthCapUsd.toLocaleString()}`,
    },
    {
      name: "Slippage & Flow Imbalance Check",
      source: "EL1Read",
      passed: slippageOk,
      detail: `${input.expectedSlippageBps} bps slippage | imbalance ${input.flowImbalanceBps} bps`,
    },
    {
      name: "Market-Hours Basis Hurdle",
      source: "CoinGecko API",
      passed: basisOk,
      detail: `${input.basisBps.toFixed(1)} bps live vs ${requiredMinBasisBps} bps hurdle`,
    },
    {
      name: "HYPE Callback Escrow Ready",
      source: "ElysiumCoreWriter",
      passed: true,
      detail: "0.10 HYPE escrowed · idempotent nonce dedup active",
    },
    {
      name: "Short Perp Margin Ratio Guard",
      source: "EL1Read",
      passed: marginHealthy,
      detail: `${(input.marginRatioBps / 100).toFixed(1)}% ratio (auto-deleverage < 15.0%)`,
    },
  ];

  const solidityTrace = canExecute
    ? [
        `el1Read.getMarketSnapshot(${input.ticker}) -> age=${input.staleAgeSec}s, depth25=$${input.hcDepth25BpsUsd.toLocaleString()}, slip=${input.expectedSlippageBps}bps`,
        `cgCircuitBreaker.check(div=${input.divergenceBps}bps <= 150bps) -> PASS`,
        `previewRebalance() -> raw=$${rawDeployableUsd.toLocaleString()}, cgCap=$${cgSpotCapUsd.toLocaleString()}, hcCap=$${hcDepthCapUsd.toLocaleString()}`,
        `bindingConstraint = "${bindingConstraint}" -> effectiveLeg = $${effectiveLegUsd.toLocaleString()}`,
        `Leg 1: spotAmm.swapUsdcForStock($${effectiveLegUsd.toLocaleString()}) -> Spot Leg OPEN`,
        `Leg 2: coreWriter.emitOrderIntent(SHORT, $${effectiveLegUsd.toLocaleString()}, reduceOnly=false) -> PENDING_HEDGE`,
        `Callback: onHyperCoreOrderResult(filled=${input.callbackOutcome !== "FAILED"}, $${filledNotionalUsd.toLocaleString()}) -> ${hedgeStateAfterCallback}`,
      ]
    : [
        `rebalance() called for ${input.ticker} with deposit=$${input.depositUsd.toLocaleString()}`,
        `REVERT ${revertError}`,
        `Reason: ${revertReason}`,
        `Zero funds moved. Vault remains safely parked in USDC.`,
      ];

  return {
    canExecute,
    revertError,
    revertReason,
    bindingConstraint,
    rawDeployableUsd,
    cgSpotCapUsd,
    hcDepthCapUsd,
    effectiveLegUsd: canExecute ? effectiveLegUsd : 0,
    reservedMarginUsd: canExecute ? reservedMarginUsd : input.depositUsd,
    requiredMinBasisBps,
    slippageAdjustedNetAprPct: netApr,
    estAnnualYieldUsd,
    hedgeStateAfterEmit: canExecute ? "PENDING_HEDGE" : "IDLE",
    hedgeStateAfterCallback,
    filledNotionalUsd,
    unhedgedDeltaUsd,
    autoDeleverageTriggered: !marginHealthy,
    solidityTrace,
    checks,
  };
}
