import {
  createPublicClient,
  encodeFunctionData,
  formatUnits,
  http,
  isAddress,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { ELYSIUM_TESTNET } from "./elysium";
import type { Eip1193Provider } from "@/components/WalletContext";

export const VAULT_ADDRESS = (process.env.NEXT_PUBLIC_VAULT_ADDRESS ||
  "0x6fb196b9824c12009029e5a7437891188208bbb1") as string;
export const META_VAULT_ADDRESS = (process.env.NEXT_PUBLIC_META_VAULT_ADDRESS ||
  "0x978f7250159d5bd02338ade6103a64dfd0cc6fe0") as string;
export const ARB_VAULT_ADDRESS = (process.env.NEXT_PUBLIC_ARB_VAULT_ADDRESS ||
  "0x034699b9f2154f9938677c7c20afb570672c043a") as string;
export const FACTORY_ADDRESS = (process.env.NEXT_PUBLIC_FACTORY_ADDRESS ||
  "0xea1d4f3c2efaf4ee2c84904b20040d9a37acd645") as string;
export const USDC_ADDRESS = (process.env.NEXT_PUBLIC_USDC_ADDRESS ||
  "0x011ed327f1b089f7b97f6bcbaacede627b05618c") as string;

export function isOnChainVaultConfigured(): boolean {
  return isAddress(VAULT_ADDRESS) && isAddress(USDC_ADDRESS);
}

const TESTNET_ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "faucet",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
  },
] as const;

const TESTNET_VAULT_ABI = [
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
    name: "redeem",
    stateMutability: "nonpayable",
    inputs: [
      { name: "shares", type: "uint256" },
      { name: "receiver", type: "address" },
      { name: "shareOwner", type: "address" },
    ],
    outputs: [{ name: "assets", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const testnetClient = createPublicClient({
  transport: http(ELYSIUM_TESTNET.rpcUrl, { timeout: 8000 }),
});

async function waitForReceipt(txHash: Hex): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const receipt = await testnetClient.getTransactionReceipt({ hash: txHash });
      if (receipt) {
        if (receipt.status === "reverted") {
          throw new Error(`Transaction reverted on-chain (${txHash})`);
        }
        return;
      }
    } catch {
      // keep polling until mined
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Timed out waiting for Elysium Testnet confirmation.");
}

export async function readOnChainVaultBalances(
  userAddress: string,
  targetVault: string = VAULT_ADDRESS
): Promise<{
  usdc: number;
  shares: number;
}> {
  if (!isAddress(targetVault) || !isAddress(USDC_ADDRESS) || !isAddress(userAddress)) {
    return { usdc: 0, shares: 0 };
  }
  const [usdcRaw, sharesRaw] = await Promise.all([
    testnetClient.readContract({
      address: USDC_ADDRESS as Address,
      abi: TESTNET_ERC20_ABI,
      functionName: "balanceOf",
      args: [userAddress as Address],
    }),
    testnetClient.readContract({
      address: targetVault as Address,
      abi: TESTNET_VAULT_ABI,
      functionName: "balanceOf",
      args: [userAddress as Address],
    }),
  ]);
  return {
    usdc: Number(formatUnits(usdcRaw, 6)),
    shares: Number(formatUnits(sharesRaw, 6)),
  };
}

export async function mintTestnetUsdc(
  provider: Eip1193Provider,
  userAddress: string,
  amountUsd = 50_000
): Promise<{ txHash: string; explorerUrl: string }> {
  const data = encodeFunctionData({
    abi: TESTNET_ERC20_ABI,
    functionName: "faucet",
    args: [parseUnits(String(Math.min(100_000, amountUsd)), 6)],
  });
  const txHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [{ from: userAddress, to: USDC_ADDRESS, data }],
  })) as Hex;
  await waitForReceipt(txHash);
  return {
    txHash,
    explorerUrl: `${ELYSIUM_TESTNET.explorerUrl}/tx/${txHash}`,
  };
}

export async function executeOnChainDeposit(
  provider: Eip1193Provider,
  userAddress: string,
  amountUsd: number,
  onStep: (step: number) => void,
  targetVault: string = VAULT_ADDRESS
): Promise<{ approveTxHash: string; depositTxHash: string; explorerUrl: string }> {
  const rawAmt = parseUnits(String(amountUsd), 6);

  onStep(1);
  const approveData = encodeFunctionData({
    abi: TESTNET_ERC20_ABI,
    functionName: "approve",
    args: [targetVault as Address, rawAmt],
  });
  const approveTxHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [{ from: userAddress, to: USDC_ADDRESS, data: approveData }],
  })) as Hex;
  await waitForReceipt(approveTxHash);

  onStep(2);
  const depositData = encodeFunctionData({
    abi: TESTNET_VAULT_ABI,
    functionName: "deposit",
    args: [rawAmt, userAddress as Address],
  });
  const depositTxHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [{ from: userAddress, to: targetVault, data: depositData }],
  })) as Hex;
  await waitForReceipt(depositTxHash);
  onStep(3);

  return {
    approveTxHash,
    depositTxHash,
    explorerUrl: `${ELYSIUM_TESTNET.explorerUrl}/tx/${depositTxHash}`,
  };
}

export async function executeOnChainWithdraw(
  provider: Eip1193Provider,
  userAddress: string,
  sharesUsd: number,
  onStep: (step: number) => void,
  targetVault: string = VAULT_ADDRESS
): Promise<{ withdrawTxHash: string; explorerUrl: string }> {
  const rawShares = parseUnits(String(sharesUsd), 6);
  onStep(1);
  const data = encodeFunctionData({
    abi: TESTNET_VAULT_ABI,
    functionName: "redeem",
    args: [rawShares, userAddress as Address, userAddress as Address],
  });
  const withdrawTxHash = (await provider.request({
    method: "eth_sendTransaction",
    params: [{ from: userAddress, to: targetVault, data }],
  })) as Hex;
  await waitForReceipt(withdrawTxHash);
  onStep(3);

  return {
    withdrawTxHash,
    explorerUrl: `${ELYSIUM_TESTNET.explorerUrl}/tx/${withdrawTxHash}`,
  };
}
