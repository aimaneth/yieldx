import { NextRequest, NextResponse } from "next/server";
import {
  createPublicClient,
  formatUnits,
  http,
  isAddress,
  type Address,
} from "viem";

export const dynamic = "force-dynamic";

const ELYSIUM_TESTNET_RPC =
  process.env.ELYSIUM_TESTNET_RPC || "https://testnet-rpc.elysium.kinetiq.xyz";
const ELYSIUM_MAINNET_RPC =
  process.env.ELYSIUM_MAINNET_RPC || "https://rpc.elysium.kinetiq.xyz";
const HL_INFO_URL = "https://api.hyperliquid.xyz/info";

// Canonical Elysium Mainnet addresses (verified from elysium.kinetiq.xyz/docs/contract-addresses)
const MAINNET_TOKENS = {
  WHYPE: {
    address: "0xbA876237B0F021A6c6D852d6c26E107997cC5E81" as Address,
    decimals: 18,
  },
  USDC: {
    address: "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as Address,
    decimals: 6,
  },
  KNTQ: {
    address: "0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0" as Address,
    decimals: 18,
  },
} as const;

const ERC20_BALANCE_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

function numFmt(raw: bigint, decimals: number, maxFrac = 4): string {
  const n = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(n)) return "0";
  if (n === 0) return "0";
  if (n < 0.0001) return "<0.0001";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFrac,
  });
}

export async function GET(req: NextRequest) {
  const rawAddr = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(rawAddr)) {
    return NextResponse.json(
      { error: "Invalid EVM wallet address" },
      { status: 400 }
    );
  }
  const address = rawAddr as Address;

  const testnetClient = createPublicClient({
    transport: http(ELYSIUM_TESTNET_RPC, { timeout: 6000 }),
  });
  const mainnetClient = createPublicClient({
    transport: http(ELYSIUM_MAINNET_RPC, { timeout: 6000 }),
  });

  const [
    tnBal,
    tnNonce,
    mnHypeBal,
    mnWhypeBal,
    mnUsdcBal,
    mnKntqBal,
    hlStateRes,
    hlAgentsRes,
  ] = await Promise.allSettled([
    testnetClient.getBalance({ address }),
    testnetClient.getTransactionCount({ address }),
    mainnetClient.getBalance({ address }),
    mainnetClient.readContract({
      address: MAINNET_TOKENS.WHYPE.address,
      abi: ERC20_BALANCE_ABI,
      functionName: "balanceOf",
      args: [address],
    }),
    mainnetClient.readContract({
      address: MAINNET_TOKENS.USDC.address,
      abi: ERC20_BALANCE_ABI,
      functionName: "balanceOf",
      args: [address],
    }),
    mainnetClient.readContract({
      address: MAINNET_TOKENS.KNTQ.address,
      abi: ERC20_BALANCE_ABI,
      functionName: "balanceOf",
      args: [address],
    }),
    fetch(HL_INFO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "clearinghouseState", user: address }),
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    }).then((r) => (r.ok ? r.json() : null)),
    fetch(HL_INFO_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "extraAgents", user: address }),
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    }).then((r) => (r.ok ? r.json() : [])),
  ]);

  const tnHypeRaw = tnBal.status === "fulfilled" ? tnBal.value : 0n;
  const mnHypeRaw = mnHypeBal.status === "fulfilled" ? mnHypeBal.value : 0n;
  const mnWhypeRaw = mnWhypeBal.status === "fulfilled" ? mnWhypeBal.value : 0n;
  const mnUsdcRaw = mnUsdcBal.status === "fulfilled" ? mnUsdcBal.value : 0n;
  const mnKntqRaw = mnKntqBal.status === "fulfilled" ? mnKntqBal.value : 0n;

  // Parse HyperCore clearinghouseState
  const hlState =
    hlStateRes.status === "fulfilled" && hlStateRes.value
      ? (hlStateRes.value as {
          marginSummary?: {
            accountValue?: string;
            totalMarginUsed?: string;
            totalNtlPos?: string;
          };
          withdrawable?: string;
          assetPositions?: Array<{
            position?: {
              coin?: string;
              szi?: string;
              entryPx?: string;
              unrealizedPnl?: string;
              positionValue?: string;
            };
          }>;
        })
      : null;

  const accountValue = Number(hlState?.marginSummary?.accountValue ?? 0);
  const totalMarginUsed = Number(hlState?.marginSummary?.totalMarginUsed ?? 0);
  const withdrawable = Number(hlState?.withdrawable ?? 0);

  const positions = (hlState?.assetPositions ?? [])
    .map((ap) => ap.position)
    .filter((p): p is NonNullable<typeof p> => Boolean(p && Number(p.szi ?? 0) !== 0))
    .map((p) => ({
      coin: String(p.coin ?? ""),
      size: Number(p.szi ?? 0),
      entryPx: Number(p.entryPx ?? 0),
      unrealizedPnl: Number(p.unrealizedPnl ?? 0),
      positionValue: Number(p.positionValue ?? 0),
    }));

  const rawAgents =
    hlAgentsRes.status === "fulfilled" && Array.isArray(hlAgentsRes.value)
      ? (hlAgentsRes.value as Array<{ name?: string; address?: string; validUntil?: number }>)
      : [];

  const agents = rawAgents.map((a) => ({
    name: String(a.name ?? "API Agent"),
    address: String(a.address ?? ""),
    validUntil: Number(a.validUntil ?? 0),
  }));

  return NextResponse.json({
    address,
    testnet: {
      ok: tnBal.status === "fulfilled",
      chainId: 99801,
      hype: numFmt(tnHypeRaw, 18, 4),
      hypeNumber: Number(formatUnits(tnHypeRaw, 18)),
      txCount: tnNonce.status === "fulfilled" ? tnNonce.value : 0,
    },
    mainnet: {
      ok: mnHypeBal.status === "fulfilled",
      chainId: 99901,
      hype: numFmt(mnHypeRaw, 18, 4),
      hypeNumber: Number(formatUnits(mnHypeRaw, 18)),
      whype: numFmt(mnWhypeRaw, 18, 4),
      usdc: numFmt(mnUsdcRaw, 6, 2),
      usdcNumber: Number(formatUnits(mnUsdcRaw, 6)),
      kntq: numFmt(mnKntqRaw, 18, 2),
    },
    hypercore: {
      ok: hlStateRes.status === "fulfilled" && hlState !== null,
      exists: accountValue > 0 || positions.length > 0,
      accountValue,
      totalMarginUsed,
      withdrawable,
      positions,
      agents,
    },
    fetchedAt: new Date().toISOString(),
  });
}
