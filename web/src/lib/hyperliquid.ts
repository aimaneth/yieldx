export interface L2Metrics {
  topBid: number;
  topAsk: number;
  midPx: number;
  spreadBps: number;
  depth10BpsUsd: number;
  depth25BpsUsd: number;
  depth50BpsUsd: number;
  bidDepth25BpsUsd: number;
  askDepth25BpsUsd: number;
  flowImbalanceBps: number; // -10000 (ask heavy) to +10000 (bid heavy)
  slippage10kBps: number;
  slippage50kBps: number;
  slippage100kBps: number;
  levelsCount: number;
}

export interface Hip3Market {
  coin: string;
  dex: "core" | "xyz" | "mkts";
  symbol: string;
  logoUrl: string;
  mainnetReady: boolean;
  markPx: number;
  oraclePx: number;
  midPx: number;
  openInterest: number;
  openInterestUsd: number;
  dayNtlVlm: number;
  fundingHourly: number;
  fundingAprPct: number;
  basisBps: number;
  l2: L2Metrics | null;
}

const TARGET_COINS: Array<{
  coin: string;
  dex: "core" | "xyz" | "mkts";
  symbol: string;
  logoUrl: string;
  mainnetReady: boolean;
}> = [
  {
    coin: "HYPE",
    dex: "core",
    symbol: "HYPE",
    logoUrl: "https://coin-images.coingecko.com/coins/images/50882/large/hyperliquid.jpg?1729431300",
    mainnetReady: true,
  },
  {
    coin: "xyz:NVDA",
    dex: "xyz",
    symbol: "NVDA",
    logoUrl: "https://assets.parqet.com/logos/symbol/NVDA?format=png",
    mainnetReady: false,
  },
  {
    coin: "xyz:TSLA",
    dex: "xyz",
    symbol: "TSLA",
    logoUrl: "https://assets.parqet.com/logos/symbol/TSLA?format=png",
    mainnetReady: false,
  },
  {
    coin: "xyz:PLTR",
    dex: "xyz",
    symbol: "PLTR",
    logoUrl: "https://assets.parqet.com/logos/symbol/PLTR?format=png",
    mainnetReady: false,
  },
  {
    coin: "xyz:COIN",
    dex: "xyz",
    symbol: "COIN",
    logoUrl: "https://assets.parqet.com/logos/symbol/COIN?format=png",
    mainnetReady: false,
  },
  {
    coin: "xyz:HOOD",
    dex: "xyz",
    symbol: "HOOD",
    logoUrl: "https://assets.parqet.com/logos/symbol/HOOD?format=png",
    mainnetReady: false,
  },
  {
    coin: "xyz:XYZ100",
    dex: "xyz",
    symbol: "XYZ100",
    logoUrl: "https://assets.parqet.com/logos/symbol/QQQ?format=png",
    mainnetReady: false,
  },
  {
    coin: "mkts:USTECH",
    dex: "mkts",
    symbol: "USTECH",
    logoUrl: "https://assets.parqet.com/logos/symbol/QQQ?format=png",
    mainnetReady: false,
  },
  {
    coin: "mkts:US500",
    dex: "mkts",
    symbol: "US500",
    logoUrl: "https://assets.parqet.com/logos/symbol/SPY?format=png",
    mainnetReady: false,
  },
];

interface RawLevel {
  px: string;
  sz: string;
  n: number;
}

const HL_INFO_URL = "https://api.hyperliquid.xyz/info";

function computeSlippageForNotional(levels: RawLevel[], mid: number, notionalUsd: number): number {
  if (!levels.length || mid <= 0 || notionalUsd <= 0) return 0;
  let remaining = notionalUsd;
  let filledNotional = 0;
  let filledQty = 0;
  for (const lvl of levels) {
    const px = Number(lvl.px);
    const sz = Number(lvl.sz);
    if (!Number.isFinite(px) || !Number.isFinite(sz) || px <= 0 || sz <= 0) continue;
    const lvlUsd = px * sz;
    const takeUsd = Math.min(remaining, lvlUsd);
    filledNotional += takeUsd;
    filledQty += takeUsd / px;
    remaining -= takeUsd;
    if (remaining <= 0) break;
  }
  if (filledQty <= 0) return 500;
  const avgPx = filledNotional / filledQty;
  const baseImpactBps = (Math.abs(avgPx - mid) / mid) * 10_000;
  if (remaining > 0) {
    const unfilledRatio = remaining / notionalUsd;
    return Number((baseImpactBps + unfilledRatio * 120).toFixed(2));
  }
  return Number(baseImpactBps.toFixed(2));
}

function parseL2Book(bids: RawLevel[], asks: RawLevel[]): L2Metrics | null {
  if (!bids.length || !asks.length) return null;
  const topBid = Number(bids[0].px);
  const topAsk = Number(asks[0].px);
  if (!topBid || !topAsk) return null;

  const midPx = (topBid + topAsk) / 2;
  const spreadBps = ((topAsk - topBid) / midPx) * 10_000;

  const sumWithin = (levels: RawLevel[], bps: number) =>
    levels.reduce((acc, lvl) => {
      const px = Number(lvl.px);
      const sz = Number(lvl.sz);
      const distBps = (Math.abs(px - midPx) / midPx) * 10_000;
      return distBps <= bps ? acc + px * sz : acc;
    }, 0);

  const bid10 = sumWithin(bids, 10);
  const ask10 = sumWithin(asks, 10);
  const bid25 = sumWithin(bids, 25);
  const ask25 = sumWithin(asks, 25);
  const bid50 = sumWithin(bids, 50);
  const ask50 = sumWithin(asks, 50);

  const total25 = bid25 + ask25;
  const flowImbalanceBps = total25 > 0 ? Math.round(((bid25 - ask25) / total25) * 10_000) : 0;

  return {
    topBid,
    topAsk,
    midPx,
    spreadBps: Number(spreadBps.toFixed(2)),
    depth10BpsUsd: Math.round(bid10 + ask10),
    depth25BpsUsd: Math.round(total25),
    depth50BpsUsd: Math.round(bid50 + ask50),
    bidDepth25BpsUsd: Math.round(bid25),
    askDepth25BpsUsd: Math.round(ask25),
    flowImbalanceBps,
    slippage10kBps: computeSlippageForNotional(bids, midPx, 10_000),
    slippage50kBps: computeSlippageForNotional(bids, midPx, 50_000),
    slippage100kBps: computeSlippageForNotional(bids, midPx, 100_000),
    levelsCount: bids.length + asks.length,
  };
}

let cache: { data: Hip3Market[]; ts: number } | null = null;
const CACHE_TTL_MS = 10_000;

export async function fetchHip3Markets(): Promise<{
  markets: Hip3Market[];
  fetchedAt: string;
  cached: boolean;
  error?: string;
}> {
  if (cache && Date.now() - cache.ts < CACHE_TTL_MS) {
    return { markets: cache.data, fetchedAt: new Date(cache.ts).toISOString(), cached: true };
  }

  try {
    const [coreRes, xyzRes, mktsRes] = await Promise.all([
      fetch(HL_INFO_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs" }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
      fetch(HL_INFO_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "xyz" }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
      fetch(HL_INFO_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs", dex: "mkts" }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      }),
    ]);

    const ctxMap = new Map<string, Record<string, string>>();
    for (const res of [coreRes, xyzRes, mktsRes]) {
      if (!res.ok) continue;
      const json = await res.json();
      if (Array.isArray(json) && json[0]?.universe && Array.isArray(json[1])) {
        const universe = json[0].universe as Array<{ name: string }>;
        const ctxs = json[1] as Array<Record<string, string>>;
        universe.forEach((u, idx) => {
          if (u?.name && ctxs[idx]) ctxMap.set(u.name, ctxs[idx]);
        });
      }
    }

    const l2Results = await Promise.all(
      TARGET_COINS.map(async (t) => {
        try {
          const r = await fetch(HL_INFO_URL, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "l2Book", coin: t.coin }),
            signal: AbortSignal.timeout(6000),
            cache: "no-store",
          });
          if (!r.ok) return null;
          const j = await r.json();
          const bids = (j?.levels?.[0] ?? []) as RawLevel[];
          const asks = (j?.levels?.[1] ?? []) as RawLevel[];
          return parseL2Book(bids, asks);
        } catch {
          return null;
        }
      })
    );

    const markets: Hip3Market[] = TARGET_COINS.map((t, i) => {
      const ctx = ctxMap.get(t.coin) ?? {};
      const markPx = Number(ctx.markPx ?? 0);
      const oraclePx = Number(ctx.oraclePx ?? 0);
      const midPx = Number(ctx.midPx ?? markPx);
      const fundingHourly = Number(ctx.funding ?? 0);
      const openInterest = Number(ctx.openInterest ?? 0);
      const dayNtlVlm = Number(ctx.dayNtlVlm ?? 0);
      const basisBps = oraclePx > 0 ? ((markPx - oraclePx) / oraclePx) * 10_000 : 0;
      const fundingAprPct = fundingHourly * 24 * 365 * 100;

      return {
        coin: t.coin,
        dex: t.dex,
        symbol: t.symbol,
        logoUrl: t.logoUrl,
        mainnetReady: t.mainnetReady,
        markPx,
        oraclePx,
        midPx,
        openInterest,
        openInterestUsd: Math.round(openInterest * markPx),
        dayNtlVlm: Math.round(dayNtlVlm),
        fundingHourly,
        fundingAprPct: Number(fundingAprPct.toFixed(2)),
        basisBps: Number(basisBps.toFixed(2)),
        l2: l2Results[i],
      };
    });

    cache = { data: markets, ts: Date.now() };
    return { markets, fetchedAt: new Date(cache.ts).toISOString(), cached: false };
  } catch (err) {
    return {
      markets: cache?.data ?? [],
      fetchedAt: new Date().toISOString(),
      cached: Boolean(cache),
      error: err instanceof Error ? err.message : "Failed to fetch Hyperliquid markets",
    };
  }
}
