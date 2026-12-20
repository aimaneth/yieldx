#!/usr/bin/env node
/**
 * YieldX Autonomous Keeper
 *
 * Fetches live CoinGecko Pro Elysium pool liquidity, realized volatility, and reference prices
 * alongside live Hyperliquid market data & L2 depth. Computes exact basis/cap decisions.
 *
 * Usage:
 *   node keeper/keeper.mjs --dry-run                 # Live telemetry report (no private key needed)
 *   node keeper/keeper.mjs --coin HYPE --dry-run     # Target a specific market
 *   node keeper/keeper.mjs --live                    # Broadcast risk feed + rebalance on Elysium 99801
 *                                                    # (requires KEEPER_PRIVATE_KEY & deployed vault)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function loadEnvLocal() {
  const envPath = path.join(rootDir, "web", ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvLocal();

const args = process.argv.slice(2);
const isLive = args.includes("--live");
const coinIdx = args.indexOf("--coin");
const targetCoin = coinIdx >= 0 && args[coinIdx + 1] ? args[coinIdx + 1] : "HYPE";

const CG_API_KEY = process.env.COINGECKO_API_KEY || "";
const ELYSIUM_RPC = process.env.ELYSIUM_TESTNET_RPC || "https://testnet-rpc.elysium.kinetiq.xyz";
const VAULT_ADDRESS = process.env.NEXT_PUBLIC_VAULT_ADDRESS || "";
const EL1_ADDRESS = process.env.NEXT_PUBLIC_EL1READ_ADDRESS || "";
const KEEPER_PK = process.env.KEEPER_PRIVATE_KEY || "";

const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const HL_INFO_URL = "https://api.hyperliquid.xyz/info";

async function fetchCoinGecko() {
  if (!CG_API_KEY) throw new Error("COINGECKO_API_KEY missing in web/.env.local");
  const headers = { "x-cg-pro-api-key": CG_API_KEY, accept: "application/json" };

  const [poolsRes, mktRes] = await Promise.all([
    fetch(`${CG_PRO_BASE}/onchain/networks/elysium/pools?page=1`, { headers }),
    fetch(`${CG_PRO_BASE}/coins/markets?vs_currency=usd&ids=hyperliquid,kinetiq-wrapped-hype,usd-coin`, { headers }),
  ]);
  if (!poolsRes.ok || !mktRes.ok) {
    throw new Error(`CoinGecko error pools=${poolsRes.status} markets=${mktRes.status}`);
  }
  const poolsJson = await poolsRes.json();
  const mktsJson = await mktRes.json();

  const pools = (poolsJson.data || []).sort(
    (a, b) => Number(b.attributes?.reserve_in_usd || 0) - Number(a.attributes?.reserve_in_usd || 0)
  );
  const topPool = pools[0];
  const poolId = String(topPool?.attributes?.address || "");
  const poolLiquidityUsd = Math.round(Number(topPool?.attributes?.reserve_in_usd || 0));

  let vol1hBps = 45;
  if (poolId) {
    const ohlcvRes = await fetch(
      `${CG_PRO_BASE}/onchain/networks/elysium/pools/${encodeURIComponent(poolId)}/ohlcv/hour?aggregate=1&limit=24`,
      { headers }
    );
    if (ohlcvRes.ok) {
      const ohlcvJson = await ohlcvRes.json();
      const list = ohlcvJson?.data?.attributes?.ohlcv_list || [];
      const sorted = [...list].sort((a, b) => a[0] - b[0]);
      const rets = [];
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i - 1][4] > 0 && sorted[i][4] > 0) {
          rets.push(Math.log(sorted[i][4] / sorted[i - 1][4]));
        }
      }
      if (rets.length > 0) {
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length;
        vol1hBps = Math.round(Math.sqrt(variance) * 10_000);
      }
    }
  }

  const hypeMkt = (mktsJson || []).find((m) => m.id === "hyperliquid");
  return {
    poolId,
    poolName: String(topPool?.attributes?.name || "Unknown"),
    poolLiquidityUsd,
    cgSpotCapUsd: Math.round(poolLiquidityUsd * 0.05),
    hypeRefPrice: Number(hypeMkt?.current_price || 0),
    vol1hBps,
  };
}

async function fetchHyperliquid(coin) {
  const dex = coin.includes(":") ? coin.split(":")[0] : undefined;
  const ctxBody = dex ? { type: "metaAndAssetCtxs", dex } : { type: "metaAndAssetCtxs" };

  const [ctxRes, bookRes] = await Promise.all([
    fetch(HL_INFO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(ctxBody),
    }),
    fetch(HL_INFO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "l2Book", coin }),
    }),
  ]);

  const ctxJson = await ctxRes.json();
  const bookJson = await bookRes.json();

  const idx = ctxJson[0].universe.findIndex((u) => u.name === coin);
  if (idx < 0) throw new Error(`Coin ${coin} not found on Hyperliquid`);
  const ctx = ctxJson[1][idx];

  const markPx = Number(ctx.markPx || 0);
  const oraclePx = Number(ctx.oraclePx || 0);
  const fundingAprPct = Number(ctx.funding || 0) * 24 * 365 * 100;
  const basisBps = oraclePx > 0 ? ((markPx - oraclePx) / oraclePx) * 10_000 : 0;

  const bids = bookJson?.levels?.[0] || [];
  const asks = bookJson?.levels?.[1] || [];
  const topBid = Number(bids[0]?.px || 0);
  const topAsk = Number(asks[0]?.px || 0);
  const mid = (topBid + topAsk) / 2 || markPx;

  const sum25 = (lvls) =>
    lvls.reduce((acc, l) => {
      const px = Number(l.px);
      const sz = Number(l.sz);
      return Math.abs((px - mid) / mid) * 10_000 <= 25 ? acc + px * sz : acc;
    }, 0);

  const bid25 = sum25(bids);
  const ask25 = sum25(asks);
  const depth25Usd = Math.round(bid25 + ask25);
  const flowImbalanceBps = depth25Usd > 0 ? Math.round(((bid25 - ask25) / depth25Usd) * 10_000) : 0;

  return {
    coin,
    markPx,
    oraclePx,
    basisBps: Number(basisBps.toFixed(2)),
    fundingAprPct: Number(fundingAprPct.toFixed(2)),
    depth25Usd,
    hcDepthCapUsd: Math.round(depth25Usd * 0.25),
    flowImbalanceBps,
  };
}

function isWeekendEt() {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
  }).format(new Date());
  return day === "Sat" || day === "Sun";
}

async function main() {
  const [cg, hl] = await Promise.all([fetchCoinGecko(), fetchHyperliquid(targetCoin)]);
  const weekend = isWeekendEt();
  const refPx = targetCoin === "HYPE" && cg.hypeRefPrice > 0 ? cg.hypeRefPrice : hl.oraclePx;
  const divergenceBps = refPx > 0 ? Math.round((Math.abs(hl.oraclePx - refPx) / refPx) * 10_000) : 0;
  const minBasisHurdleBps = (weekend ? 25 : 10) + Math.round(cg.vol1hBps / 10);
  const effectiveLegCapUsd = Math.min(cg.cgSpotCapUsd, hl.hcDepthCapUsd);

  const decision = {
    mode: isLive ? "LIVE" : "DRY_RUN",
    timestamp: new Date().toISOString(),
    targetCoin,
    weekendRegime: weekend,
    coingecko: cg,
    hyperliquid: hl,
    guards: {
      divergenceBps,
      divergencePass: divergenceBps <= 150,
      minBasisHurdleBps,
      basisPass: hl.basisBps >= minBasisHurdleBps,
      effectiveLegCapUsd,
      bindingCap: hl.hcDepthCapUsd < cg.cgSpotCapUsd ? "EL1READ_HYPERCORE_DEPTH" : "COINGECKO_SPOT_LIQUIDITY",
    },
  };

  console.log(JSON.stringify(decision, null, 2));

  if (!isLive) return;

  if (!KEEPER_PK || !VAULT_ADDRESS || !EL1_ADDRESS) {
    throw new Error("Live mode requires KEEPER_PRIVATE_KEY, NEXT_PUBLIC_VAULT_ADDRESS, and NEXT_PUBLIC_EL1READ_ADDRESS.");
  }

  // Dynamically load viem from web/node_modules so keeper requires zero duplicate install
  const viemEntry = pathToFileURL(path.join(rootDir, "web", "node_modules", "viem", "_esm", "index.js")).href;
  const accountsEntry = pathToFileURL(path.join(rootDir, "web", "node_modules", "viem", "_esm", "accounts", "index.js")).href;
  const { createWalletClient, http, defineChain } = await import(viemEntry);
  const { privateKeyToAccount } = await import(accountsEntry);

  const elysiumTestnet = defineChain({
    id: 99801,
    name: "Elysium Testnet",
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [ELYSIUM_RPC] } },
  });

  const account = privateKeyToAccount(KEEPER_PK);
  const walletClient = createWalletClient({
    account,
    chain: elysiumTestnet,
    transport: http(ELYSIUM_RPC),
  });

  const VAULT_ABI = [
    {
      type: "function",
      name: "updateCoinGeckoRiskFeed",
      stateMutability: "nonpayable",
      inputs: [
        { name: "refPrice", type: "uint256" },
        { name: "elysiumPoolLiquidityUsd", type: "uint256" },
        { name: "realizedVol1hBps", type: "uint256" },
        { name: "weekendRegime", type: "bool" },
        { name: "poolId", type: "string" },
      ],
      outputs: [],
    },
  ];

  const txHash = await walletClient.writeContract({
    address: VAULT_ADDRESS,
    abi: VAULT_ABI,
    functionName: "updateCoinGeckoRiskFeed",
    args: [
      BigInt(Math.round(refPx * 1e8)),
      BigInt(cg.poolLiquidityUsd) * 1_000_000n,
      BigInt(cg.vol1hBps),
      weekend,
      cg.poolId,
    ],
  });

  console.log(`Risk feed updated on Elysium Testnet: https://elysium.kinetiq.xyz/testnet-explorer/tx/${txHash}`);
}

main().catch((err) => {
  console.error("KEEPER_ERROR:", err.message);
  process.exit(1);
});
