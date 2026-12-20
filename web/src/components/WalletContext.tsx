"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isAddress } from "viem";
import { ELYSIUM_MAINNET, ELYSIUM_TESTNET } from "@/lib/elysium";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
}

export interface DiscoveredWallet {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
  provider: Eip1193Provider;
}

export interface LiveAccountData {
  address: string;
  testnet: {
    ok: boolean;
    chainId: number;
    hype: string;
    hypeNumber: number;
    txCount: number;
  };
  mainnet: {
    ok: boolean;
    chainId: number;
    hype: string;
    hypeNumber: number;
    whype: string;
    usdc: string;
    usdcNumber: number;
    kntq: string;
  };
  hypercore: {
    ok: boolean;
    exists: boolean;
    accountValue: number;
    totalMarginUsed: number;
    withdrawable: number;
    positions: Array<{
      coin: string;
      size: number;
      entryPx: number;
      unrealizedPnl: number;
      positionValue: number;
    }>;
    agents: Array<{
      name: string;
      address: string;
      validUntil: number;
    }>;
  };
  fetchedAt: string;
}

interface VerifiedSession {
  address: string;
  verifiedAt: string;
  agentBoundLocal?: boolean;
}

interface WalletContextValue {
  wallets: DiscoveredWallet[];
  address: string | null;
  chainId: number | null;
  walletName: string | null;
  isWatchOnly: boolean;
  isVerified: boolean;
  agentBoundLocal: boolean;
  account: LiveAccountData | null;
  accountLoading: boolean;
  error: string | null;
  busy: string | null;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  connectWallet: (wallet?: DiscoveredWallet) => Promise<void>;
  watchAddress: (addr: string) => void;
  disconnect: () => void;
  switchNetwork: (target: "testnet" | "mainnet") => Promise<void>;
  refreshAccount: (targetAddr?: string) => Promise<void>;
  verifySession: () => Promise<void>;
  authorizeTradeAgent: () => Promise<void>;
  getProvider: () => Eip1193Provider | null;
}

const SESSION_KEY = "yieldx-session-v1";
const WATCH_KEY = "yieldx-watch-v1";

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [isWatchOnly, setIsWatchOnly] = useState(false);
  const [session, setSession] = useState<VerifiedSession | null>(null);
  const [account, setAccount] = useState<LiveAccountData | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const activeProviderRef = useRef<Eip1193Provider | null>(null);

  // Discover EIP-6963 wallets
  useEffect(() => {
    if (typeof window === "undefined") return;
    const found = new Map<string, DiscoveredWallet>();

    const onAnnounce = (event: Event) => {
      const detail = (event as CustomEvent<{ info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193Provider }>).detail;
      if (!detail?.info?.uuid || !detail?.provider) return;
      found.set(detail.info.uuid, {
        uuid: detail.info.uuid,
        name: detail.info.name,
        icon: detail.info.icon,
        rdns: detail.info.rdns,
        provider: detail.provider,
      });
      setWallets(Array.from(found.values()));
    };

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
    };
  }, []);

  // Load persisted session / watch address on mount
  useEffect(() => {
    try {
      const savedSession = localStorage.getItem(SESSION_KEY);
      if (savedSession) {
        setSession(JSON.parse(savedSession) as VerifiedSession);
      }
      const savedWatch = localStorage.getItem(WATCH_KEY);
      if (savedWatch && isAddress(savedWatch)) {
        setAddress(savedWatch);
        setIsWatchOnly(true);
        setWalletName("Watch-Only");
      }
    } catch {
      // ignore storage issues
    }
  }, []);

  const refreshAccount = useCallback(
    async (targetAddr?: string) => {
      const addr = targetAddr ?? address;
      if (!addr || !isAddress(addr)) return;
      setAccountLoading(true);
      try {
        const res = await fetch(`/api/account?address=${encodeURIComponent(addr)}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error("Failed to load live account balances");
        const json = (await res.json()) as LiveAccountData;
        setAccount(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Account sync failed");
      } finally {
        setAccountLoading(false);
      }
    },
    [address]
  );

  useEffect(() => {
    if (address) {
      refreshAccount(address);
    } else {
      setAccount(null);
    }
  }, [address, refreshAccount]);

  const attachProviderListeners = useCallback((provider: Eip1193Provider) => {
    activeProviderRef.current = provider;
    const onAccountsChanged = (accs: unknown) => {
      const list = Array.isArray(accs) ? (accs as string[]) : [];
      if (list[0] && isAddress(list[0])) {
        setAddress(list[0]);
        setIsWatchOnly(false);
      } else {
        setAddress(null);
        setChainId(null);
        setWalletName(null);
      }
    };
    const onChainChanged = (cid: unknown) => {
      if (typeof cid === "string") {
        setChainId(parseInt(cid, 16));
      }
    };
    provider.on?.("accountsChanged", onAccountsChanged);
    provider.on?.("chainChanged", onChainChanged);
  }, []);

  const switchNetwork = useCallback(async (target: "testnet" | "mainnet") => {
    const provider = activeProviderRef.current;
    if (!provider) {
      setError("Connect a browser wallet to switch networks.");
      return;
    }
    const net = target === "mainnet" ? ELYSIUM_MAINNET : ELYSIUM_TESTNET;
    setBusy(target);
    setError(null);
    try {
      try {
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: net.chainIdHex }],
        });
      } catch {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: net.chainIdHex,
              chainName: net.name,
              rpcUrls: [net.rpcUrl],
              blockExplorerUrls: [net.explorerUrl],
              nativeCurrency: net.nativeCurrency,
            },
          ],
        });
      }
      setChainId(net.chainId);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to switch to ${net.name}`);
    } finally {
      setBusy(null);
    }
  }, []);

  const connectWallet = useCallback(
    async (chosen?: DiscoveredWallet) => {
      setError(null);
      const injected =
        chosen?.provider ??
        ((typeof window !== "undefined"
          ? (window as unknown as { ethereum?: Eip1193Provider }).ethereum
          : undefined) as Eip1193Provider | undefined);

      if (!injected) {
        setError(
          "No browser wallet detected. Install MetaMask or Rabby, or watch any 0x address below."
        );
        return;
      }

      setBusy("connect");
      try {
        const accounts = (await injected.request({
          method: "eth_requestAccounts",
        })) as string[];
        const addr = accounts?.[0];
        if (!addr || !isAddress(addr)) throw new Error("No account returned by wallet");

        try {
          localStorage.removeItem(WATCH_KEY);
        } catch {
          // ignore
        }

        attachProviderListeners(injected);
        setAddress(addr);
        setIsWatchOnly(false);
        setWalletName(chosen?.name ?? "Browser Wallet");

        const cidHex = (await injected.request({ method: "eth_chainId" })) as string;
        setChainId(parseInt(cidHex, 16));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Connection cancelled");
      } finally {
        setBusy(null);
      }
    },
    [attachProviderListeners]
  );

  const watchAddress = useCallback((raw: string) => {
    setError(null);
    const trimmed = raw.trim();
    if (!isAddress(trimmed)) {
      setError("Enter a valid 0x EVM address.");
      return;
    }
    activeProviderRef.current = null;
    setAddress(trimmed);
    setChainId(null);
    setIsWatchOnly(true);
    setWalletName("Watch-Only");
    try {
      localStorage.setItem(WATCH_KEY, trimmed);
    } catch {
      // ignore
    }
  }, []);

  const verifySession = useCallback(async () => {
    const provider = activeProviderRef.current;
    if (!provider || !address) {
      setError("Connect a real wallet (not watch-only) to sign in.");
      return;
    }
    setBusy("siwe");
    setError(null);
    try {
      const nonceBytes = new Uint8Array(8);
      crypto.getRandomValues(nonceBytes);
      const nonce = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase();
      const issuedAt = new Date().toISOString();
      const message = [
        "YieldX Account Sign-In",
        "",
        `Address: ${address}`,
        `Network: Elysium (${chainId ?? ELYSIUM_TESTNET.chainId})`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
        "",
        "Signing verifies wallet ownership. No gas fee or funds move.",
      ].join("\n");

      const signature = (await provider.request({
        method: "personal_sign",
        params: [message, address],
      })) as string;

      const res = await fetch("/api/account/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, message, signature }),
      });
      const json = (await res.json()) as { verified?: boolean; verifiedAt?: string; error?: string };
      if (!res.ok || !json.verified) {
        throw new Error(json.error || "Signature verification rejected");
      }

      const nextSession: VerifiedSession = {
        address,
        verifiedAt: json.verifiedAt ?? new Date().toISOString(),
        agentBoundLocal:
          session?.address.toLowerCase() === address.toLowerCase()
            ? session.agentBoundLocal
            : false,
      };
      setSession(nextSession);
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      } catch {
        // ignore
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in cancelled");
    } finally {
      setBusy(null);
    }
  }, [address, chainId, session]);

  const authorizeTradeAgent = useCallback(async () => {
    const provider = activeProviderRef.current;
    if (!provider || !address) {
      setError("Connect a real wallet to authorize a trade-only agent.");
      return;
    }
    setBusy("agent");
    setError(null);
    try {
      const message = [
        "YieldX Trade-Only Agent Authorization",
        "",
        `HyperCore Account: ${address}`,
        "Permissions: PLACE & CANCEL orders only",
        "Withdrawals / Transfers: BLOCKED by HyperCore",
        `Timestamp: ${new Date().toISOString()}`,
      ].join("\n");

      const signature = (await provider.request({
        method: "personal_sign",
        params: [message, address],
      })) as string;

      const res = await fetch("/api/account/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, message, signature }),
      });
      if (!res.ok) throw new Error("Agent authorization signature failed verification");

      const nextSession: VerifiedSession = {
        address,
        verifiedAt: session?.verifiedAt ?? new Date().toISOString(),
        agentBoundLocal: true,
      };
      setSession(nextSession);
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      } catch {
        // ignore
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authorization cancelled");
    } finally {
      setBusy(null);
    }
  }, [address, session]);

  const disconnect = useCallback(() => {
    activeProviderRef.current = null;
    setAddress(null);
    setChainId(null);
    setWalletName(null);
    setIsWatchOnly(false);
    setAccount(null);
    setError(null);
    try {
      localStorage.removeItem(WATCH_KEY);
    } catch {
      // ignore
    }
  }, []);

  const isVerified = Boolean(
    address && !isWatchOnly && session?.address.toLowerCase() === address.toLowerCase()
  );
  const agentBoundLocal = Boolean(
    address && session?.address.toLowerCase() === address.toLowerCase() && session.agentBoundLocal
  );

  return (
    <WalletContext.Provider
      value={{
        wallets,
        address,
        chainId,
        walletName,
        isWatchOnly,
        isVerified,
        agentBoundLocal,
        account,
        accountLoading,
        error,
        busy,
        modalOpen,
        openModal: () => {
          setError(null);
          setModalOpen(true);
        },
        closeModal: () => setModalOpen(false),
        connectWallet,
        watchAddress,
        disconnect,
        switchNetwork,
        refreshAccount,
        verifySession,
        authorizeTradeAgent,
        getProvider: () => activeProviderRef.current,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
