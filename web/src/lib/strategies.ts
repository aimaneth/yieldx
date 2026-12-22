import type { Hip3Market, MarketCategory } from "./hyperliquid";

export interface YxUsdSleeve {
  coin: string;
  symbol: string;
  dex: string;
  category: MarketCategory;
  logoUrl: string;
  weightPct: number;
  fundingAprPct: number;
  openInterestUsd: number;
  safeCapUsd: number;
  mainnetReady: boolean;
}

export interface YxUsdStrategy {
  symbol: "yxUSD";
  name: string;
  blendedAprPct: number;
  grossAprPct: number;
  performanceFeePct: number;
  maxSleeveWeightPct: number;
  activeSleevesCount: number;
  totalSafeCapacityUsd: number;
  totalUnderlyingOiUsd: number;
  sleeves: YxUsdSleeve[];
  excludedNegativeCount: number;
}

export interface ArbLeg {
  coin: string;
  dex: string;
  symbol: string;
  fundingAprPct: number;
  markPx: number;
  oraclePx: number;
  basisBps: number;
  openInterestUsd: number;
  dayNtlVlm: number;
}

export interface CrossVenueArb {
  id: string; // e.g. "arb:EWY"
  canonicalSymbol: string;
  category: MarketCategory;
  logoUrl: string;
  longLeg: ArbLeg;
  shortLeg: ArbLeg;
  grossSpreadAprPct: number;
  estFeeDragAprPct: number;
  netSpreadAprPct: number;
  markSpreadBps: number;
  minOiUsd: number;
  combinedOiUsd: number;
  safeLegCapUsd: number;
}

const CANONICAL_ALIASES: Record<string, string> = {
  ANT: "ANTH",
  OAI: "OPENAI",
  SP500: "US500",
  XYZ100: "USTECH",
  GOLD: "XAU",
  SILVER: "XAG",
};

function canonicalizeSymbol(raw: string): string {
  const upper = raw.toUpperCase().trim();
  return CANONICAL_ALIASES[upper] ?? upper;
}

/**
 * Computes live Cross-HIP-3 perp-to-perp funding arbitrage pairs strictly from the
 * already-fetched Hip3Market[] array (zero extra upstream API subrequests).
 *
 * Enforces mark price parity (<= 250 bps), matching asset category, and minimum
 * live OI on both venues so ticker collisions (e.g. Stacks STX vs Seagate STX or
 * differently scaled Pre-IPO marks) are strictly excluded.
 */
export function computeCrossVenueArbs(markets: Hip3Market[]): CrossVenueArb[] {
  const groups = new Map<string, Hip3Market[]>();

  for (const m of markets) {
    if (!(m.markPx > 0) || !(m.openInterestUsd >= 25_000)) continue;
    const key = canonicalizeSymbol(m.symbol);
    const list = groups.get(key);
    if (list) list.push(m);
    else groups.set(key, [m]);
  }

  const results: CrossVenueArb[] = [];

  for (const [canonicalSymbol, legs] of groups.entries()) {
    if (legs.length < 2) continue;

    let best: CrossVenueArb | null = null;

    for (let i = 0; i < legs.length; i++) {
      for (let j = i + 1; j < legs.length; j++) {
        const a = legs[i];
        const b = legs[j];

        // Distinct venues only
        if (a.dex === b.dex) continue;
        // Same category only (blocks crypto vs stock ticker collisions)
        if (a.category !== b.category) continue;

        const minMark = Math.min(a.markPx, b.markPx);
        const markDiffRatio = Math.abs(a.markPx - b.markPx) / minMark;
        // Strict mark parity <= 250 bps proves identical underlying & contract scaling
        if (markDiffRatio > 0.025) continue;

        // Long leg = lower funding APR (pays less or gets paid negative funding)
        // Short leg = higher funding APR (collects higher positive funding)
        const [longM, shortM] = a.fundingAprPct <= b.fundingAprPct ? [a, b] : [b, a];
        const grossSpreadAprPct = Number((shortM.fundingAprPct - longM.fundingAprPct).toFixed(2));
        if (grossSpreadAprPct < 2.0) continue;

        const markSpreadBps = Number((((shortM.markPx - longM.markPx) / longM.markPx) * 10_000).toFixed(1));
        const minOiUsd = Math.min(longM.openInterestUsd, shortM.openInterestUsd);
        const combinedOiUsd = longM.openInterestUsd + shortM.openInterestUsd;
        const estFeeDragAprPct = 1.2;
        // 50% margin on long leg + 50% margin on short leg => 0.5x capital efficiency on total USDC
        const netSpreadAprPct = Number(Math.max(0, grossSpreadAprPct * 0.5 - estFeeDragAprPct).toFixed(2));
        if (netSpreadAprPct <= 0) continue;
        const safeLegCapUsd = Math.round(Math.min(minOiUsd * 0.05, 500_000));

        const candidate: CrossVenueArb = {
          id: `arb:${canonicalSymbol}`,
          canonicalSymbol,
          category: longM.category,
          logoUrl: longM.logoUrl || shortM.logoUrl,
          longLeg: {
            coin: longM.coin,
            dex: longM.dex,
            symbol: longM.symbol,
            fundingAprPct: Number(longM.fundingAprPct.toFixed(2)),
            markPx: longM.markPx,
            oraclePx: longM.oraclePx,
            basisBps: longM.basisBps,
            openInterestUsd: longM.openInterestUsd,
            dayNtlVlm: longM.dayNtlVlm,
          },
          shortLeg: {
            coin: shortM.coin,
            dex: shortM.dex,
            symbol: shortM.symbol,
            fundingAprPct: Number(shortM.fundingAprPct.toFixed(2)),
            markPx: shortM.markPx,
            oraclePx: shortM.oraclePx,
            basisBps: shortM.basisBps,
            openInterestUsd: shortM.openInterestUsd,
            dayNtlVlm: shortM.dayNtlVlm,
          },
          grossSpreadAprPct,
          estFeeDragAprPct,
          netSpreadAprPct,
          markSpreadBps,
          minOiUsd,
          combinedOiUsd,
          safeLegCapUsd,
        };

        if (
          !best ||
          candidate.netSpreadAprPct > best.netSpreadAprPct ||
          (candidate.netSpreadAprPct === best.netSpreadAprPct && candidate.minOiUsd > best.minOiUsd)
        ) {
          best = candidate;
        }
      }
    }

    if (best) results.push(best);
  }

  results.sort((a, b) => {
    if (b.netSpreadAprPct !== a.netSpreadAprPct) return b.netSpreadAprPct - a.netSpreadAprPct;
    return b.minOiUsd - a.minOiUsd;
  });

  return results;
}

/**
 * Computes the live auto-rotating allocation for the yxUSD synthetic yield dollar
 * meta-vault across the highest risk-adjusted positive-funding vaults, enforcing
 * a 30% max sleeve weight cap and underlying liquidity constraints.
 */
export function computeYxUsdStrategy(markets: Hip3Market[], cgTotalLiquidityUsd: number): YxUsdStrategy {
  const MAX_SLEEVE_WEIGHT = 30;
  const TARGET_SLEEVES = 6;
  const FEE_PCT = 10;

  const excludedNegativeCount = markets.filter((m) => m.fundingAprPct <= 0).length;

  // Deduplicate by symbol keeping the deepest OI venue (prefer >= $25M institutional OI)
  const buildEligible = (minOi: number) => {
    const map = new Map<string, Hip3Market>();
    for (const m of markets) {
      if (!(m.fundingAprPct > 0.5) || !(m.openInterestUsd >= minOi) || !(m.markPx > 0)) continue;
      const key = m.symbol.toUpperCase();
      const prev = map.get(key);
      if (!prev || m.openInterestUsd > prev.openInterestUsd) {
        map.set(key, m);
      }
    }
    return map;
  };
  let bySymbol = buildEligible(25_000_000);
  if (bySymbol.size < 4) bySymbol = buildEligible(10_000_000);

  // Dampen 1-hour funding squeeze spikes so headline USD vault yield stays realistic
  const SUSTAINABLE_CAP_APR = 55;
  const scored = Array.from(bySymbol.values()).map((m) => ({
    market: m,
    score: Math.min(m.fundingAprPct, SUSTAINABLE_CAP_APR) * Math.log10(Math.max(m.openInterestUsd, 1e6)),
  }));
  scored.sort((a, b) => b.score - a.score);

  // Category-diverse selection: pick top market from each core class first, then fill by score
  const selected: typeof scored = [];
  const usedCoins = new Set<string>();
  const preferredOrder: MarketCategory[] = ["crypto", "stocks", "commodities", "indices"];

  for (const cat of preferredOrder) {
    const match = scored.find((s) => s.market.category === cat && !usedCoins.has(s.market.coin));
    if (match && selected.length < TARGET_SLEEVES) {
      selected.push(match);
      usedCoins.add(match.market.coin);
    }
  }

  for (const item of scored) {
    if (selected.length >= TARGET_SLEEVES) break;
    if (!usedCoins.has(item.market.coin)) {
      selected.push(item);
      usedCoins.add(item.market.coin);
    }
  }

  if (selected.length === 0) {
    return {
      symbol: "yxUSD",
      name: "YieldX Synthetic Dollar",
      blendedAprPct: 0,
      grossAprPct: 0,
      performanceFeePct: FEE_PCT,
      maxSleeveWeightPct: MAX_SLEEVE_WEIGHT,
      activeSleevesCount: 0,
      totalSafeCapacityUsd: 0,
      totalUnderlyingOiUsd: 0,
      sleeves: [],
      excludedNegativeCount,
    };
  }

  // Water-filling cap at MAX_SLEEVE_WEIGHT (30%) so weights sum to 100
  const rawWeights = new Array<number>(selected.length).fill(0);
  const locked = new Array<boolean>(selected.length).fill(false);
  let remaining = 100;

  for (let pass = 0; pass < selected.length; pass++) {
    const freeIdx = selected.map((_, i) => i).filter((i) => !locked[i]);
    if (freeIdx.length === 0 || remaining <= 0) break;
    const scoreSum = freeIdx.reduce((acc, i) => acc + selected[i].score, 0) || 1;
    let clampedAny = false;

    for (const i of freeIdx) {
      const share = (selected[i].score / scoreSum) * remaining;
      if (share > MAX_SLEEVE_WEIGHT) {
        rawWeights[i] = MAX_SLEEVE_WEIGHT;
        locked[i] = true;
        remaining -= MAX_SLEEVE_WEIGHT;
        clampedAny = true;
      }
    }

    if (!clampedAny) {
      for (const i of freeIdx) {
        rawWeights[i] = (selected[i].score / scoreSum) * remaining;
      }
      remaining = 0;
      break;
    }
  }

  // Convert to exact integers summing to 100
  const intWeights = rawWeights.map((w) => Math.floor(w));
  let diff = 100 - intWeights.reduce((a, b) => a + b, 0);
  const order = rawWeights
    .map((w, i) => ({ i, frac: w - Math.floor(w) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (diff <= 0) break;
    if (intWeights[item.i] < MAX_SLEEVE_WEIGHT) {
      intWeights[item.i] += 1;
      diff -= 1;
    }
  }

  const perPoolCgCap = Math.round(Math.max(cgTotalLiquidityUsd, 500_000) * 0.05);

  const sleeves: YxUsdSleeve[] = selected.map((item, idx) => {
    const m = item.market;
    const hcCap = m.l2?.depth25BpsUsd ? Math.round(m.l2.depth25BpsUsd * 0.25) : Math.round(m.openInterestUsd * 0.005);
    const safeCapUsd = Math.max(25_000, Math.min(perPoolCgCap, hcCap) * 2);
    return {
      coin: m.coin,
      symbol: m.symbol,
      dex: m.dex,
      category: m.category,
      logoUrl: m.logoUrl,
      weightPct: intWeights[idx],
      fundingAprPct: Number(m.fundingAprPct.toFixed(2)),
      openInterestUsd: m.openInterestUsd,
      safeCapUsd,
      mainnetReady: m.mainnetReady,
    };
  });

  sleeves.sort((a, b) => b.weightPct - a.weightPct || b.fundingAprPct - a.fundingAprPct);

  // True delta-neutral yield on total USDC = 0.5x short perp funding (50% spot / 50% perp margin),
  // with extreme 1h squeeze prints capped at SUSTAINABLE_CAP_APR to avoid misleading spikes.
  const grossAprPct = Number(
    sleeves
      .reduce((acc, s) => acc + (s.weightPct / 100) * Math.min(s.fundingAprPct, SUSTAINABLE_CAP_APR) * 0.5, 0)
      .toFixed(2)
  );
  const blendedAprPct = Number((grossAprPct * (1 - FEE_PCT / 100)).toFixed(2));
  const totalSafeCapacityUsd = sleeves.reduce((acc, s) => acc + s.safeCapUsd, 0);
  const totalUnderlyingOiUsd = sleeves.reduce((acc, s) => acc + s.openInterestUsd, 0);

  return {
    symbol: "yxUSD",
    name: "YieldX Synthetic Dollar",
    blendedAprPct,
    grossAprPct,
    performanceFeePct: FEE_PCT,
    maxSleeveWeightPct: MAX_SLEEVE_WEIGHT,
    activeSleevesCount: sleeves.length,
    totalSafeCapacityUsd,
    totalUnderlyingOiUsd,
    sleeves,
    excludedNegativeCount,
  };
}
