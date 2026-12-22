export interface ElysiumPool {
  poolId: string; // opaque string (supports 66-char Uniswap v4 bytes32 pool IDs)
  name: string;
  dexId: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseLogoUrl: string | null;
  quoteLogoUrl: string | null;
  reserveUsd: number;
  volume24hUsd: number;
  basePriceUsd: number;
  quotePriceUsd: number;
  priceChange24hPct: number;
  txns24h: number;
}

export interface TokenLogos {
  hype: string | null;
  whype: string | null;
  usdc: string | null;
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PoolTrade {
  txHash: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  priceUsd: number;
  blockTimestamp: string;
}

export interface ReferencePrices {
  hypeUsd: number;
  whypeUsd: number;
  usdcUsd: number;
}

export interface EndpointTelemetry {
  endpoint: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  decisionPowered: string;
}

export interface CoinGeckoData {
  pools: ElysiumPool[];
  totalLiquidityUsd: number;
  dexes: string[];
  topPoolId: string;
  topPoolName: string;
  ohlcv: OhlcvCandle[];
  realizedVol1hBps: number;
  realizedVol24hPct: number;
  trades: PoolTrade[];
  buySellRatio: number;
  referencePrices: ReferencePrices;
  tokenLogos: TokenLogos;
  endpoints: EndpointTelemetry[];
  apiTier: "pro";
  hasKey: boolean;
  fetchedAt: string;
  cached: boolean;
}

const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";

async function cgGet(
  path: string,
  decisionPowered: string,
  apiKey: string
): Promise<{ data: unknown | null; telemetry: EndpointTelemetry }> {
  const start = Date.now();
  try {
    const res = await fetch(`${CG_PRO_BASE}${path}`, {
      headers: {
        "x-cg-pro-api-key": apiKey,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        data: null,
        telemetry: { endpoint: path, status: res.status, ok: false, latencyMs, decisionPowered },
      };
    }
    const json = await res.json();
    return {
      data: json,
      telemetry: { endpoint: path, status: res.status, ok: true, latencyMs, decisionPowered },
    };
  } catch {
    return {
      data: null,
      telemetry: {
        endpoint: path,
        status: 0,
        ok: false,
        latencyMs: Date.now() - start,
        decisionPowered,
      },
    };
  }
}

function computeVolatility(candles: OhlcvCandle[]): { vol1hBps: number; vol24hPct: number } {
  if (candles.length < 2) return { vol1hBps: 45, vol24hPct: 2.2 };
  const returns: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1].close;
    const curr = candles[i].close;
    if (prev > 0 && curr > 0) {
      returns.push(Math.log(curr / prev));
    }
  }
  if (returns.length === 0) return { vol1hBps: 45, vol24hPct: 2.2 };
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / returns.length;
  const stdHourly = Math.sqrt(variance);
  return {
    vol1hBps: Math.round(stdHourly * 10_000),
    vol24hPct: Number((stdHourly * Math.sqrt(24) * 100).toFixed(2)),
  };
}

let cgCache: { data: CoinGeckoData; ts: number } | null = null;
const CG_CACHE_TTL_MS = 15_000;

export async function fetchCoinGeckoElysiumData(): Promise<CoinGeckoData> {
  if (cgCache && Date.now() - cgCache.ts < CG_CACHE_TTL_MS) {
    return { ...cgCache.data, cached: true };
  }

  const apiKey = process.env.COINGECKO_API_KEY ?? "";
  if (!apiKey) {
    return {
      pools: [],
      totalLiquidityUsd: 0,
      dexes: [],
      topPoolId: "",
      topPoolName: "",
      ohlcv: [],
      realizedVol1hBps: 50,
      realizedVol24hPct: 2.4,
      trades: [],
      buySellRatio: 1,
      referencePrices: { hypeUsd: 0, whypeUsd: 0, usdcUsd: 1 },
      tokenLogos: {
        hype: "https://assets.coingecko.com/coins/images/50882/small/hyperliquid.jpg",
        whype: "https://assets.coingecko.com/coins/images/50882/small/hyperliquid.jpg",
        usdc: "https://assets.coingecko.com/coins/images/6319/small/usdc.png",
      },
      endpoints: [],
      apiTier: "pro",
      hasKey: false,
      fetchedAt: new Date().toISOString(),
      cached: false,
    };
  }

  // Parallel call for pools, dexes, and independent reference prices + coin logos
  const [poolsRes, dexesRes, marketsRes] = await Promise.all([
    cgGet(
      "/onchain/networks/elysium/pools?page=1&include=dex,base_token,quote_token",
      "Spot-leg liquidity cap (5% of pool reserves) + token logos",
      apiKey
    ),
    cgGet(
      "/onchain/networks/elysium/dexes",
      "Indexed Elysium DEX venue discovery (incl. Montra, Uniswap v4)",
      apiKey
    ),
    cgGet(
      "/coins/markets?vs_currency=usd&ids=hyperliquid,kinetiq-wrapped-hype,usd-coin",
      "Independent sequencer-divergence circuit breaker + core logos",
      apiKey
    ),
  ]);

  // Parse reference prices + core CoinGecko token logos
  const rawMarkets = Array.isArray(marketsRes.data)
    ? (marketsRes.data as Array<{ id?: string; current_price?: number; image?: string }>)
    : [];
  const marketById = new Map<string, { price: number; image: string | null }>();
  for (const m of rawMarkets) {
    if (m.id) {
      marketById.set(m.id, {
        price: Number(m.current_price ?? 0),
        image: typeof m.image === "string" && m.image.length > 0 ? m.image : null,
      });
    }
  }
  const referencePrices: ReferencePrices = {
    hypeUsd: marketById.get("hyperliquid")?.price ?? 0,
    whypeUsd: marketById.get("kinetiq-wrapped-hype")?.price ?? 0,
    usdcUsd: marketById.get("usd-coin")?.price ?? 1,
  };
  const tokenLogos: TokenLogos = {
    hype: marketById.get("hyperliquid")?.image ?? null,
    whype: marketById.get("kinetiq-wrapped-hype")?.image ?? null,
    usdc: marketById.get("usd-coin")?.image ?? null,
  };

  // Build included token map for Elysium pool base/quote logos
  const includedItems = Array.isArray((poolsRes.data as { included?: unknown[] } | null)?.included)
    ? ((poolsRes.data as { included: Array<{ id?: string; type?: string; attributes?: { symbol?: string; image_url?: string | null } }> }).included)
    : [];
  const tokenMap = new Map<string, { symbol: string; logoUrl: string | null }>();
  for (const item of includedItems) {
    if (item.type === "token" && item.id) {
      const sym = String(item.attributes?.symbol ?? "").toUpperCase();
      let logoUrl = item.attributes?.image_url ?? null;
      // Native HYPE on Elysium has null onchain image_url -> use official Hyperliquid logo
      if (!logoUrl && (sym === "HYPE" || item.id.endsWith("0x0000000000000000000000000000000000000000"))) {
        logoUrl = tokenLogos.hype;
      } else if (!logoUrl && sym === "WHYPE") {
        logoUrl = tokenLogos.whype;
      } else if (!logoUrl && sym === "USDC") {
        logoUrl = tokenLogos.usdc;
      }
      tokenMap.set(item.id, { symbol: sym, logoUrl });
    }
  }

  // Parse pools (preserving 66-char Uniswap v4 pool IDs as opaque strings)
  const rawPools = Array.isArray((poolsRes.data as { data?: unknown[] } | null)?.data)
    ? ((poolsRes.data as { data: Array<Record<string, unknown>> }).data)
    : [];

  const pools: ElysiumPool[] = rawPools
    .map((p) => {
      const attrs = (p.attributes ?? {}) as Record<string, unknown>;
      const rels = (p.relationships ?? {}) as {
        dex?: { data?: { id?: string } };
        base_token?: { data?: { id?: string } };
        quote_token?: { data?: { id?: string } };
      };
      const volObj = (attrs.volume_usd ?? {}) as Record<string, string>;
      const chgObj = (attrs.price_change_percentage ?? {}) as Record<string, string>;
      const txObj = (attrs.transactions ?? {}) as { h24?: { buys?: number; sells?: number } };
      const buys = Number(txObj.h24?.buys ?? 0);
      const sells = Number(txObj.h24?.sells ?? 0);

      const baseInfo = rels.base_token?.data?.id ? tokenMap.get(rels.base_token.data.id) : undefined;
      const quoteInfo = rels.quote_token?.data?.id ? tokenMap.get(rels.quote_token.data.id) : undefined;
      const nameParts = String(attrs.name ?? "").split("/").map((s) => s.trim().split(" ")[0]);

      return {
        poolId: String(attrs.address ?? ""),
        name: String(attrs.name ?? "Unknown Pool"),
        dexId: String(rels.dex?.data?.id ?? "unknown"),
        baseSymbol: baseInfo?.symbol || nameParts[0] || "?",
        quoteSymbol: quoteInfo?.symbol || nameParts[1] || "?",
        baseLogoUrl: baseInfo?.logoUrl ?? null,
        quoteLogoUrl: quoteInfo?.logoUrl ?? null,
        reserveUsd: Math.round(Number(attrs.reserve_in_usd ?? 0)),
        volume24hUsd: Math.round(Number(volObj.h24 ?? 0)),
        basePriceUsd: Number(attrs.base_token_price_usd ?? 0),
        quotePriceUsd: Number(attrs.quote_token_price_usd ?? 0),
        priceChange24hPct: Number(Number(chgObj.h24 ?? 0).toFixed(2)),
        txns24h: buys + sells,
      };
    })
    .sort((a, b) => b.reserveUsd - a.reserveUsd);

  const totalLiquidityUsd = pools.reduce((acc, p) => acc + p.reserveUsd, 0);

  // Parse DEX list
  const rawDexes = Array.isArray((dexesRes.data as { data?: unknown[] } | null)?.data)
    ? ((dexesRes.data as { data: Array<{ id?: string }> }).data)
    : [];
  const dexes = rawDexes.map((d) => String(d.id ?? "")).filter(Boolean);

  // Pick deepest pool (works seamlessly with both 42-char and 66-char v4 pool IDs)
  const topPool = pools[0];
  const topPoolId = topPool?.poolId ?? "";
  const topPoolName = topPool?.name ?? "USDC / WHYPE";

  const endpoints: EndpointTelemetry[] = [
    poolsRes.telemetry,
    dexesRes.telemetry,
    marketsRes.telemetry,
  ];

  let ohlcv: OhlcvCandle[] = [];
  let trades: PoolTrade[] = [];

  if (topPoolId) {
    const [ohlcvRes, tradesRes] = await Promise.all([
      cgGet(
        `/onchain/networks/elysium/pools/${encodeURIComponent(topPoolId)}/ohlcv/hour?aggregate=1&limit=24`,
        "Realized 1h/24h volatility -> dynamic basis hurdle adjustment",
        apiKey
      ),
      cgGet(
        `/onchain/networks/elysium/pools/${encodeURIComponent(topPoolId)}/trades`,
        "Live trade tape & buy/sell flow imbalance check",
        apiKey
      ),
    ]);
    endpoints.push(ohlcvRes.telemetry, tradesRes.telemetry);

    const rawList = (
      ohlcvRes.data as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null
    )?.data?.attributes?.ohlcv_list;
    if (Array.isArray(rawList)) {
      ohlcv = rawList
        .map((c) => ({
          timestamp: c[0],
          open: c[1],
          high: c[2],
          low: c[3],
          close: c[4],
          volume: c[5],
        }))
        .sort((a, b) => a.timestamp - b.timestamp);
    }

    const rawTrades = (
      tradesRes.data as { data?: Array<{ attributes?: Record<string, unknown> }> } | null
    )?.data;
    if (Array.isArray(rawTrades)) {
      trades = rawTrades.slice(0, 16).map((t) => {
        const a = t.attributes ?? {};
        return {
          txHash: String(a.tx_hash ?? ""),
          kind: a.kind === "sell" ? "sell" : "buy",
          volumeUsd: Number(Number(a.volume_in_usd ?? 0).toFixed(2)),
          priceUsd: Number(Number(a.price_to_in_usd ?? a.price_from_in_usd ?? 0).toFixed(4)),
          blockTimestamp: String(a.block_timestamp ?? ""),
        };
      });
    }
  }

  const { vol1hBps, vol24hPct } = computeVolatility(ohlcv);
  const buys = trades.filter((t) => t.kind === "buy").length;
  const sells = trades.filter((t) => t.kind === "sell").length;
  const buySellRatio = sells > 0 ? Number((buys / sells).toFixed(2)) : buys > 0 ? buys : 1;

  const result: CoinGeckoData = {
    pools: pools.slice(0, 12),
    totalLiquidityUsd,
    dexes,
    topPoolId,
    topPoolName,
    ohlcv,
    realizedVol1hBps: vol1hBps,
    realizedVol24hPct: vol24hPct,
    trades,
    buySellRatio,
    referencePrices,
    tokenLogos,
    endpoints,
    apiTier: "pro",
    hasKey: true,
    fetchedAt: new Date().toISOString(),
    cached: false,
  };

  cgCache = { data: result, ts: Date.now() };
  return result;
}
