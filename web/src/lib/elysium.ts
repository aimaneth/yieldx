export const ELYSIUM_TESTNET = {
  chainId: 99801,
  chainIdHex: "0x185d9",
  name: "Elysium Testnet",
  rpcUrl: "https://testnet-rpc.elysium.kinetiq.xyz",
  explorerUrl: "https://elysium.kinetiq.xyz/testnet-explorer",
  faucetUrl: "https://elysium.kinetiq.xyz/testnet-faucet",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
} as const;

export const ELYSIUM_MAINNET = {
  chainId: 99901,
  chainIdHex: "0x1863d",
  name: "Elysium Mainnet",
  rpcUrl: "https://rpc.elysium.kinetiq.xyz",
  explorerUrl: "https://elysium.kinetiq.xyz/explorer",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
} as const;

export interface ElysiumRpcStatus {
  ok: boolean;
  chainId: number;
  chainIdHex: string;
  blockNumber: number;
  latencyMs: number;
  rpcUrl: string;
}

export async function fetchElysiumTestnetStatus(): Promise<ElysiumRpcStatus> {
  const rpcUrl = process.env.ELYSIUM_TESTNET_RPC || ELYSIUM_TESTNET.rpcUrl;
  const start = Date.now();
  try {
    const blkRes = await fetch(rpcUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "YieldX/1.0",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
      signal: AbortSignal.timeout(8000),
    });

    if (!blkRes.ok) {
      throw new Error(`RPC HTTP ${blkRes.status}`);
    }
    const blkJson = (await blkRes.json()) as { result?: string };
    const blockHex = String(blkJson?.result ?? "0x0");
    return {
      ok: true,
      chainId: ELYSIUM_TESTNET.chainId,
      chainIdHex: ELYSIUM_TESTNET.chainIdHex,
      blockNumber: parseInt(blockHex, 16),
      latencyMs: Date.now() - start,
      rpcUrl,
    };
  } catch {
    return {
      ok: false,
      chainId: 99801,
      chainIdHex: "0x185d9",
      blockNumber: 0,
      latencyMs: Date.now() - start,
      rpcUrl,
    };
  }
}

export const YIELDX_VAULT_ABI = [
  {
    type: "function",
    name: "deposit",
    stateMutability: "nonpayable",
    inputs: [
      { name: "assets", type: "uint256" },
      { name: "receiver", type: "address" },
    ],
    outputs: [{ name: "shares", type: "uint256" }],
  },
  {
    type: "function",
    name: "previewRebalance",
    stateMutability: "view",
    inputs: [],
    outputs: [
      {
        name: "plan",
        type: "tuple",
        components: [
          { name: "canExecute", type: "bool" },
          { name: "rawDeployableUsd", type: "uint256" },
          { name: "cgSpotCapUsd", type: "uint256" },
          { name: "hcDepthCapUsd", type: "uint256" },
          { name: "effectiveLegUsd", type: "uint256" },
          { name: "basisBps", type: "uint256" },
          { name: "requiredMinBasisBps", type: "uint256" },
          { name: "divergenceBps", type: "uint256" },
          { name: "slippageBps", type: "uint256" },
          { name: "bindingConstraint", type: "string" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "rebalance",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "nonce", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalAssets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;
