export type MarketCategory = "stocks" | "crypto" | "indices" | "commodities" | "preipo";

export interface MarketCategoryMeta {
  id: MarketCategory;
  label: string;
  shortLabel: string;
}

export const MARKET_CATEGORIES: MarketCategoryMeta[] = [
  { id: "stocks", label: "Stocks", shortLabel: "Stock" },
  { id: "crypto", label: "Crypto", shortLabel: "Crypto" },
  { id: "indices", label: "Indices & ETFs", shortLabel: "Index" },
  { id: "commodities", label: "Commodities & FX", shortLabel: "Macro" },
  { id: "preipo", label: "Pre-IPO & AI", shortLabel: "Pre-IPO" },
];

export const CATEGORY_SHORT_LABEL: Record<MarketCategory, string> = {
  stocks: "Stock",
  crypto: "Crypto",
  indices: "Index",
  commodities: "Macro",
  preipo: "Pre-IPO",
};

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
  dex: string;
  symbol: string;
  category: MarketCategory;
  logoUrl: string;
  mainnetReady: boolean;
  featured?: boolean;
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

const HL_INFO_URL = "https://api.hyperliquid.xyz/info";
const DEX_SOURCES = ["core", "xyz", "para", "io", "mkts"] as const;

const CRYPTO_INDEX_TICKERS = new Set(["BTCD", "TOTAL2", "TOTAL3", "OTHERS", "ETHBTC", "SOLBTC", "ALT"]);

const COMMODITIES_FX_TICKERS = new Set([
  "GOLD",
  "SILVER",
  "CL",
  "BRENTOIL",
  "WTI",
  "OIL",
  "NATGAS",
  "COPPER",
  "PLATINUM",
  "PALLADIUM",
  "URANIUM",
  "WHEAT",
  "CORN",
  "EUR",
  "JPY",
  "GBP",
  "CHF",
  "AUD",
  "CAD",
  "DXY",
  "KRW",
  "CNH",
  "XAU",
  "XAG",
]);

const INDICES_ETF_TICKERS = new Set([
  "XYZ100",
  "SP500",
  "US500",
  "USTECH",
  "NDX",
  "QQQ",
  "SPY",
  "IWM",
  "DIA",
  "SOXL",
  "EWY",
  "TLT",
  "KORU",
  "GDX",
  "BVIV",
  "VIX",
  "SMALL2000",
  "10Y",
  "2Y",
  "30Y",
  "EWJ",
  "FXI",
  "XLF",
  "XLE",
  "ARKK",
  "SMH",
  "JP225",
  "KR200",
  "NIFTY",
]);

const PREIPO_AI_TICKERS = new Set([
  "ANT",
  "ANTH",
  "SPCX",
  "OAI",
  "OPENAI",
  "UNITREE",
  "CBRS",
  "PRL",
  "KIOXIA",
  "CXMT",
  "DRAM",
  "XAI",
  "STRIPE",
  "ANDURIL",
  "DATABRICKS",
  "BYTEDANCE",
  "FIGMA",
  "DISCORD",
  "KLARNA",
  "MINIMAX",
  "ZHIPU",
  "SHEIN",
  "JIO",
]);

const FEATURED_COINS = new Set([
  "HYPE",
  "BTC",
  "ETH",
  "SOL",
  "xyz:NVDA",
  "xyz:TSLA",
  "xyz:AAPL",
  "xyz:GOOGL",
  "xyz:XYZ100",
  "xyz:SP500",
  "xyz:GOLD",
  "xyz:ANT",
]);

const CRYPTO_LOGOS: Record<string, string> = {
  HYPE: "https://coin-images.coingecko.com/coins/images/50882/large/hyperliquid.jpg",
  BTC: "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png",
  ETH: "https://coin-images.coingecko.com/coins/images/279/large/ethereum.png",
  SOL: "https://coin-images.coingecko.com/coins/images/4128/large/solana.png",
  XRP: "https://coin-images.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png",
  LINK: "https://coin-images.coingecko.com/coins/images/877/large/chainlink-new-logo.png",
  AAVE: "https://coin-images.coingecko.com/coins/images/12645/large/aave-token-round.png",
  ENA: "https://coin-images.coingecko.com/coins/images/36530/large/ethena.png",
  SUI: "https://coin-images.coingecko.com/coins/images/26375/large/sui-ocean-square.png",
  AVAX: "https://coin-images.coingecko.com/coins/images/12559/large/Avalanche_Circle_RedWhite_Trans.png",
  NEAR: "https://coin-images.coingecko.com/coins/images/10365/large/near.jpg",
  DOGE: "https://coin-images.coingecko.com/coins/images/5/large/dogecoin.png",
  ZEC: "https://coin-images.coingecko.com/coins/images/486/large/circle-zcash-color.png",
  XMR: "https://coin-images.coingecko.com/coins/images/69/large/monero_logo.png",
  ARB: "https://coin-images.coingecko.com/coins/images/16547/large/arb.jpg",
  OP: "https://coin-images.coingecko.com/coins/images/25244/large/Optimism.png",
  WLD: "https://coin-images.coingecko.com/coins/images/31069/large/worldcoin.jpeg",
  ONDO: "https://coin-images.coingecko.com/coins/images/26580/large/ONDO.png",
  PENDLE: "https://coin-images.coingecko.com/coins/images/15069/large/Pendle_Logo_Normal-03.png",
  UNI: "https://coin-images.coingecko.com/coins/images/12504/large/uni.jpg",
};

const INDEX_LOGO_PROXY: Record<string, string> = {
  XYZ100: "QQQ",
  USTECH: "QQQ",
  NDX: "QQQ",
  SP500: "SPY",
  US500: "SPY",
};

const COMMODITY_ETF_PROXY: Record<string, string> = {
  GOLD: "GLD",
  XAU: "GLD",
  SILVER: "SLV",
  XAG: "SLV",
  CL: "USO",
  WTI: "USO",
  OIL: "USO",
  BRENTOIL: "USO",
  COPPER: "CPER",
  PLATINUM: "PPLT",
  PALLADIUM: "PALL",
  NATGAS: "BOIL",
};

const FX_FLAG_MAP: Record<string, string> = {
  EUR: "eu",
  JPY: "jp",
  GBP: "gb",
  CHF: "ch",
  AUD: "au",
  CAD: "ca",
  KRW: "kr",
  CNH: "cn",
  DXY: "us",
  "10Y": "us",
  "2Y": "us",
  "30Y": "us",
  JP225: "jp",
  KR200: "kr",
  NIFTY: "in",
};

const BRAND_DOMAIN_MAP: Record<string, string> = {
  // Pre-IPO & AI
  ANT: "anthropic.com",
  ANTH: "anthropic.com",
  SPCX: "spacex.com",
  OAI: "openai.com",
  OPENAI: "openai.com",
  UNITREE: "unitree.com",
  CBRS: "cerebras.ai",
  PRL: "perplexity.ai",
  KIOXIA: "kioxia.com",
  CXMT: "cxmt.com",
  DRAM: "micron.com",
  XAI: "x.ai",
  STRIPE: "stripe.com",
  ANDURIL: "anduril.com",
  DATABRICKS: "databricks.com",
  BYTEDANCE: "bytedance.com",
  FIGMA: "figma.com",
  DISCORD: "discord.com",
  KLARNA: "klarna.com",
  // International / non-US stock aliases
  SKHX: "skhynix.com",
  SKHY: "skhynix.com",
  SMSN: "samsung.com",
  SNDK: "sandisk.com",
  CRCL: "circle.com",
  NBIS: "nebius.com",
  SOFI: "sofi.com",
  XIAOMI: "mi.com",
  AMEC: "amec-inc.com",
  HO: "thalesgroup.com",
  BIRD: "allbirds.com",
  COHR: "coherent.com",
  GIGADEV: "gigadevice.com",
  HYUNDAI: "hyundai.com",
  JIO: "jio.com",
  MINIMAX: "minimaxi.com",
  SHEIN: "shein.com",
  SOFTBANK: "group.softbank",
  TCNT: "tencent.com",
  ZHIPU: "zhipuai.cn",
};

const STOCK_LOGO_PROXY: Record<string, string> = {
  NVDL: "NVDA",
  MUU: "MU",
};

const PARQET_UNSUPPORTED = new Set([
  "BOT",
  "LYTE",
  "NCLD",
  "PURRDAT",
  "SHAZ",
  "SNXX",
  "TREAD",
  "VAR",
]);

const CRYPTO_PROXY_MAP: Record<string, string> = {
  BTCD: "BTC",
  TOTAL2: "ETH",
  TOTAL3: "SOL",
  OTHERS: "SOL",
  ETHBTC: "ETH",
  SOLBTC: "SOL",
  BVIV: "BTC",
  HYPE2: "HYPE",
  QNT: "QNT",
};

let cgLogoCache: { map: Map<string, string>; ts: number } | null = null;
const LOGO_CACHE_TTL_MS = 6 * 3600 * 1000;

async function fetchCoinGeckoLogoMap(): Promise<Map<string, string>> {
  if (cgLogoCache && Date.now() - cgLogoCache.ts < LOGO_CACHE_TTL_MS) {
    return cgLogoCache.map;
  }

  const map = new Map<string, string>(Object.entries(CRYPTO_LOGOS));
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  const baseUrl = apiKey ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
  const headers: Record<string, string> = { accept: "application/json" };
  if (apiKey) headers["x-cg-pro-api-key"] = apiKey;

  try {
    const pages = await Promise.allSettled(
      [1, 2, 3].map(async (page) => {
        const res = await fetch(
          `${baseUrl}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`,
          { headers, signal: AbortSignal.timeout(7000), cache: "no-store" }
        );
        if (!res.ok) return [];
        const json = await res.json();
        return Array.isArray(json) ? (json as Array<{ symbol?: string; image?: string }>) : [];
      })
    );

    for (const settled of pages) {
      if (settled.status !== "fulfilled") continue;
      for (const row of settled.value) {
        const sym = row.symbol?.toUpperCase();
        if (sym && row.image && !map.has(sym)) {
          map.set(sym, row.image);
        }
      }
    }
    if (map.size > Object.keys(CRYPTO_LOGOS).length) {
      cgLogoCache = { map, ts: Date.now() };
    }
  } catch {
    // Keep baseline CRYPTO_LOGOS + Hyperliquid CDN fallback on transient errors
  }

  return map;
}

function faviconUrl(domain: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
}

function stripDexPrefix(coin: string): string {
  const idx = coin.indexOf(":");
  return idx >= 0 ? coin.slice(idx + 1) : coin;
}

export function classifyMarket(dex: string, symbol: string): MarketCategory {
  const upper = symbol.toUpperCase();
  if (dex === "core" || CRYPTO_INDEX_TICKERS.has(upper)) return "crypto";
  if (COMMODITIES_FX_TICKERS.has(upper)) return "commodities";
  if (INDICES_ETF_TICKERS.has(upper)) return "indices";
  if (PREIPO_AI_TICKERS.has(upper)) return "preipo";
  return "stocks";
}

function resolveMarketLogo(category: MarketCategory, symbol: string, cgLogoMap: Map<string, string>): string {
  const upper = symbol.toUpperCase();

  // Official brand icons for Pre-IPO / AI & international stock aliases
  if (BRAND_DOMAIN_MAP[upper]) {
    return faviconUrl(BRAND_DOMAIN_MAP[upper]);
  }

  // FlagCDN for FX currencies & US Treasury yields
  if (FX_FLAG_MAP[upper]) {
    return `https://flagcdn.com/w80/${FX_FLAG_MAP[upper]}.png`;
  }

  // Commodity ETF official logos via Parqet
  if (COMMODITY_ETF_PROXY[upper]) {
    return `https://assets.parqet.com/logos/symbol/${COMMODITY_ETF_PROXY[upper]}?format=png`;
  }

  // Crypto index proxies (e.g. BTCD -> BTC, BVIV -> BTC)
  if (CRYPTO_PROXY_MAP[upper]) {
    const target = CRYPTO_PROXY_MAP[upper];
    return cgLogoMap.get(target) ?? `https://app.hyperliquid.xyz/coins/${target}.svg`;
  }

  if (category === "crypto") {
    const norm = upper.replace(/^K([A-Z]{3,})$/, "$1");
    return (
      cgLogoMap.get(upper) ??
      cgLogoMap.get(norm) ??
      `https://app.hyperliquid.xyz/coins/${encodeURIComponent(norm)}.svg`
    );
  }

  if (category === "stocks") {
    if (STOCK_LOGO_PROXY[upper]) {
      return `https://assets.parqet.com/logos/symbol/${encodeURIComponent(STOCK_LOGO_PROXY[upper])}?format=png`;
    }
    if (PARQET_UNSUPPORTED.has(upper) || !/^[A-Z]{1,5}$/.test(upper)) {
      return cgLogoMap.get(upper) ?? "";
    }
    return `https://assets.parqet.com/logos/symbol/${encodeURIComponent(upper)}?format=png`;
  }

  if (category === "indices") {
    const proxy = INDEX_LOGO_PROXY[upper] ?? upper;
    if (/^[A-Z]{2,5}$/.test(proxy)) {
      return `https://assets.parqet.com/logos/symbol/${encodeURIComponent(proxy)}?format=png`;
    }
  }

  return "";
}

interface RawLevel {
  px: string;
  sz: string;
  n: number;
}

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

export async function fetchSingleL2Book(coin: string): Promise<L2Metrics | null> {
  try {
    const r = await fetch(HL_INFO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "l2Book", coin }),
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
}

let cache: { data: Hip3Market[]; ts: number } | null = null;
const CACHE_TTL_MS = 12_000;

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
    const [cgLogoMap, responses] = await Promise.all([
      fetchCoinGeckoLogoMap(),
      Promise.allSettled(
        DEX_SOURCES.map(async (dex) => {
          const body = dex === "core" ? { type: "metaAndAssetCtxs" } : { type: "metaAndAssetCtxs", dex };
          const res = await fetch(HL_INFO_URL, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(8000),
            cache: "no-store",
          });
          if (!res.ok) return { dex, universe: [], ctxs: [] };
          const json = await res.json();
          const universe = (Array.isArray(json) && Array.isArray(json[0]?.universe) ? json[0].universe : []) as Array<{
            name: string;
            isDelisted?: boolean;
          }>;
          const ctxs = (Array.isArray(json) && Array.isArray(json[1]) ? json[1] : []) as Array<Record<string, string>>;
          return { dex, universe, ctxs };
        })
      ),
    ]);

    const markets: Hip3Market[] = [];
    const seen = new Set<string>();

    for (const settled of responses) {
      if (settled.status !== "fulfilled") continue;
      const { dex, universe, ctxs } = settled.value;
      for (let idx = 0; idx < universe.length; idx++) {
        const u = universe[idx];
        const ctx = ctxs[idx];
        if (!u?.name || u.isDelisted || !ctx) continue;

        const coin = u.name;
        if (seen.has(coin)) continue;

        const markPx = Number(ctx.markPx ?? 0);
        if (!Number.isFinite(markPx) || markPx <= 0) continue;

        const oraclePx = Number(ctx.oraclePx ?? markPx);
        const midPx = Number(ctx.midPx ?? markPx);
        const fundingHourly = Number(ctx.funding ?? 0);
        const openInterest = Number(ctx.openInterest ?? 0);
        const dayNtlVlm = Number(ctx.dayNtlVlm ?? 0);
        const openInterestUsd = Math.round(openInterest * markPx);
        const volUsd = Math.round(dayNtlVlm);

        // Keep every active liquid market (always keep HYPE)
        if (coin !== "HYPE" && openInterestUsd < 50_000 && volUsd < 25_000) continue;

        seen.add(coin);
        const symbol = stripDexPrefix(coin);
        const category = classifyMarket(dex, symbol);
        const basisBps = oraclePx > 0 ? ((markPx - oraclePx) / oraclePx) * 10_000 : 0;
        const fundingAprPct = fundingHourly * 24 * 365 * 100;

        markets.push({
          coin,
          dex,
          symbol,
          category,
          logoUrl: resolveMarketLogo(category, symbol, cgLogoMap),
          mainnetReady: coin === "HYPE",
          featured: FEATURED_COINS.has(coin),
          markPx,
          oraclePx,
          midPx,
          openInterest,
          openInterestUsd,
          dayNtlVlm: volUsd,
          fundingHourly,
          fundingAprPct: Number(fundingAprPct.toFixed(2)),
          basisBps: Number(basisBps.toFixed(2)),
          l2: null,
        });
      }
    }

    // Pin HYPE (mainnetReady) first, then sort by open interest descending
    markets.sort((a, b) => {
      if (a.mainnetReady !== b.mainnetReady) return a.mainnetReady ? -1 : 1;
      return b.openInterestUsd - a.openInterestUsd;
    });

    // Pre-fetch live 20-level L2 book ONLY for top 4 flagship coins (fast cold start; others lazy-load via /api/l2)
    const l2Targets = markets.filter((m) => m.featured).slice(0, 4);
    const l2Results = await Promise.all(l2Targets.map((m) => fetchSingleL2Book(m.coin)));
    l2Targets.forEach((m, i) => {
      m.l2 = l2Results[i];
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
