import { fetchHip3Markets } from "@/lib/hyperliquid";
import { fetchCoinGeckoElysiumData } from "@/lib/coingecko";
import { fetchElysiumTestnetStatus } from "@/lib/elysium";
import { computeCrossVenueArbs, computeYxUsdStrategy } from "@/lib/strategies";
import { detectUsEquityRegime } from "@/lib/vaultEngine";

const FRESH_TTL_MS = 15_000;
const STALE_TTL_MS = 90_000;

export interface MarketsResponse {
  timestamp: string;
  regime: ReturnType<typeof detectUsEquityRegime>;
  elysium: Awaited<ReturnType<typeof fetchElysiumTestnetStatus>>;
  hyperliquid: Awaited<ReturnType<typeof fetchHip3Markets>>;
  coingecko: Awaited<ReturnType<typeof fetchCoinGeckoElysiumData>>;
  yxUsd: ReturnType<typeof computeYxUsdStrategy>;
  crossVenueArbs: ReturnType<typeof computeCrossVenueArbs>;
}

export type MarketCacheStatus = "HIT" | "STALE" | "MISS";

export interface MarketsSnapshotResult {
  data: MarketsResponse;
  cacheStatus: MarketCacheStatus;
}

let cachedPayload: { data: MarketsResponse; ts: number } | null = null;
let inflight: Promise<MarketsResponse> | null = null;

async function fetchFreshMarkets(): Promise<MarketsResponse> {
  const [hl, cg, elysium] = await Promise.all([
    fetchHip3Markets(),
    fetchCoinGeckoElysiumData(),
    fetchElysiumTestnetStatus(),
  ]);

  const yxUsd = computeYxUsdStrategy(hl.markets, cg.totalLiquidityUsd);
  const crossVenueArbs = computeCrossVenueArbs(hl.markets);

  return {
    timestamp: new Date().toISOString(),
    regime: detectUsEquityRegime(new Date()),
    elysium,
    hyperliquid: hl,
    coingecko: cg,
    yxUsd,
    crossVenueArbs,
  };
}

function startBackgroundRefresh(): Promise<MarketsResponse> {
  if (!inflight) {
    inflight = fetchFreshMarkets()
      .then((data) => {
        cachedPayload = { data, ts: Date.now() };
        return data;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/**
 * Returns the latest YieldX market snapshot using an L1 stale-while-revalidate memory cache.
 * When `timeoutMs` is provided (for SSR), resolves to `null` if upstream exceeds the budget
 * so the page still renders instantaneously without hanging.
 */
export async function getMarketsSnapshot(options?: {
  timeoutMs?: number;
  forceRefresh?: boolean;
}): Promise<MarketsSnapshotResult | null> {
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh && cachedPayload) {
    const age = now - cachedPayload.ts;
    if (age < FRESH_TTL_MS) {
      return { data: cachedPayload.data, cacheStatus: "HIT" };
    }
    if (age < STALE_TTL_MS) {
      // Kick off non-blocking background refresh and immediately return stale data.
      startBackgroundRefresh().catch(() => {});
      return { data: cachedPayload.data, cacheStatus: "STALE" };
    }
  }

  const refreshPromise = startBackgroundRefresh().then((data) => ({
    data,
    cacheStatus: "MISS" as MarketCacheStatus,
  }));

  if (options?.timeoutMs && options.timeoutMs > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), options.timeoutMs);
    });
    try {
      return await Promise.race([refreshPromise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return refreshPromise;
}
