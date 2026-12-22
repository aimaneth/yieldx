"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { ELYSIUM_MAINNET, ELYSIUM_TESTNET } from "@/lib/elysium";
import { TokenAvatar } from "./TokenAvatar";
import { useWallet } from "./WalletContext";
import { fmtUsd } from "./types";

const LIVE_EXAMPLE_ADDRESS = "0xeaEA4Db6fedc542Aed31A6E25dA039610E89A8F1";

export function WalletModal() {
  const {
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
    closeModal,
    connectWallet,
    watchAddress,
    disconnect,
    switchNetwork,
    refreshAccount,
    verifySession,
    authorizeTradeAgent,
  } = useWallet();

  const [watchInput, setWatchInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [logos, setLogos] = useState<{ hype: string | null; whype: string | null; usdc: string | null }>({
    hype: null,
    whype: null,
    usdc: null,
  });

  useEffect(() => {
    if (!modalOpen) return;
    fetch("/api/markets")
      .then((r) => r.json())
      .then((j) => {
        if (j?.coingecko?.tokenLogos) setLogos(j.coingecko.tokenLogos);
      })
      .catch(() => {});
  }, [modalOpen]);

  if (!modalOpen) return null;

  function copyAddress() {
    if (!address) return;
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const onTestnet = chainId === ELYSIUM_TESTNET.chainId;
  const onMainnet = chainId === ELYSIUM_MAINNET.chainId;
  const agentReady = agentBoundLocal || (account?.hypercore.agents.length ?? 0) > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm md:items-center md:p-4"
      onClick={closeModal}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-2xl pb-safe sm:p-6 md:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-fg">
              {address ? "Elysium Account" : "Connect Wallet"}
            </h2>
            <p className="text-[11px] text-fgMuted">
              {address
                ? `${walletName ?? "Wallet"} · live Elysium & HyperCore state`
                : "EIP-6963 browser wallets or watch any 0x address"}
            </p>
          </div>
          <button
            onClick={closeModal}
            aria-label="Close account modal"
            className="rounded-xl bg-inset p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            className="mb-4 rounded-xl px-3.5 py-2.5 text-xs text-danger"
            style={{ backgroundColor: "var(--danger-bg)" }}
          >
            {error}
          </div>
        )}

        {!address ? (
          /* DISCONNECTED VIEW */
          <div className="space-y-5">
            <div className="space-y-2">
              {wallets.length > 0 ? (
                wallets.map((w) => (
                  <button
                    key={w.uuid}
                    onClick={() => connectWallet(w)}
                    disabled={busy === "connect"}
                    className="flex w-full items-center justify-between rounded-2xl bg-inset px-4 py-3.5 text-left transition hover:bg-elevated disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={w.icon}
                        alt={w.name}
                        className="h-7 w-7 rounded-lg object-contain"
                      />
                      <span className="text-sm font-medium text-fg">{w.name}</span>
                    </div>
                    <span className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-[10px] text-fgSecondary">
                      Detected
                    </span>
                  </button>
                ))
              ) : (
                <button
                  onClick={() => connectWallet()}
                  disabled={busy === "connect"}
                  className="flex w-full items-center justify-between rounded-2xl bg-cta px-4 py-3.5 text-sm font-medium text-ctaFg transition hover:bg-ctaHover disabled:opacity-50"
                >
                  <span className="flex items-center gap-2.5">
                    <Wallet className="h-4 w-4" />
                    Browser Wallet (MetaMask / Rabby)
                  </span>
                  <span className="font-mono text-[10px] opacity-75">Connect</span>
                </button>
              )}
            </div>

            {/* Watch-only address input */}
            <div className="space-y-3 rounded-2xl bg-inset p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-fg">
                <Eye className="h-3.5 w-3.5 text-fgMuted" />
                Watch any Elysium / Hyperliquid address
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="0x..."
                  value={watchInput}
                  onChange={(e) => setWatchInput(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl bg-surface px-3 py-2.5 font-mono text-xs text-fg outline-none placeholder:text-fgMuted"
                />
                <button
                  onClick={() => watchAddress(watchInput)}
                  className="rounded-xl bg-cta px-4 py-2.5 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
                >
                  Inspect
                </button>
              </div>
              <button
                onClick={() => watchAddress(LIVE_EXAMPLE_ADDRESS)}
                className="text-[11px] font-medium text-fgSecondary underline-offset-2 transition hover:text-fg hover:underline"
              >
                Inspect live HyperCore address →
              </button>
            </div>
          </div>
        ) : (
          /* CONNECTED / WATCH ACCOUNT SYSTEM */
          <div className="space-y-4">
            {/* Identity Row */}
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-inset p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-medium text-fg">
                    {address.slice(0, 6)}…{address.slice(-4)}
                  </span>
                  <button
                    onClick={copyAddress}
                    className="text-fgMuted transition hover:text-fg"
                    aria-label="Copy address"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                  <a
                    href={`${onMainnet ? ELYSIUM_MAINNET.explorerUrl : ELYSIUM_TESTNET.explorerUrl}/address/${address}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-fgMuted transition hover:text-fg"
                    aria-label="View on explorer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider ${
                      isVerified ? "text-success" : "bg-elevated text-fgSecondary"
                    }`}
                    style={isVerified ? { backgroundColor: "var(--success-bg)" } : undefined}
                  >
                    {isWatchOnly ? "Watch-Only" : isVerified ? "SIWE Verified" : "Unverified"}
                  </span>
                  {chainId && (
                    <span className="font-mono text-[10px] text-fgMuted">
                      Chain {chainId}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => refreshAccount()}
                  disabled={accountLoading}
                  aria-label="Refresh balances"
                  className="rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${accountLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  onClick={disconnect}
                  aria-label="Disconnect wallet"
                  className="rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-danger"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Network Switcher (when real wallet connected) */}
            {!isWatchOnly && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
                <button
                  onClick={() => switchNetwork("testnet")}
                  disabled={busy === "testnet"}
                  className={`rounded-lg py-2 text-xs font-medium transition ${
                    onTestnet ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                  }`}
                >
                  {busy === "testnet" ? "Switching…" : "Testnet · 99801"}
                </button>
                <button
                  onClick={() => switchNetwork("mainnet")}
                  disabled={busy === "mainnet"}
                  className={`rounded-lg py-2 text-xs font-medium transition ${
                    onMainnet ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
                  }`}
                >
                  {busy === "mainnet" ? "Switching…" : "Mainnet · 99901"}
                </button>
              </div>
            )}

            {/* Live Balances */}
            <div className="space-y-2.5 rounded-2xl bg-inset p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  Elysium Balances
                </span>
                <span className="font-mono text-[10px] text-fgMuted">
                  {accountLoading ? "Syncing…" : "Live RPC"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
                <div className="rounded-xl bg-surface p-3">
                  <div className="flex items-center gap-1.5 font-sans text-[10px] text-fgMuted">
                    <TokenAvatar src={logos.hype} symbol="HYPE" size={14} />
                    Testnet HYPE
                  </div>
                  <div className="mt-1 font-medium text-fg">
                    {account?.testnet.hype ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-surface p-3">
                  <div className="flex items-center gap-1.5 font-sans text-[10px] text-fgMuted">
                    <TokenAvatar src={logos.hype} symbol="HYPE" size={14} />
                    Mainnet HYPE
                  </div>
                  <div className="mt-1 font-medium text-fg">
                    {account?.mainnet.hype ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-surface p-3">
                  <div className="flex items-center gap-1.5 font-sans text-[10px] text-fgMuted">
                    <TokenAvatar src={logos.usdc} symbol="USDC" size={14} />
                    Mainnet USDC
                  </div>
                  <div className="mt-1 font-medium text-fg">
                    {account?.mainnet.usdc ?? "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-surface p-3">
                  <div className="flex items-center gap-1.5 font-sans text-[10px] text-fgMuted">
                    <TokenAvatar src={logos.whype} symbol="WHYPE" size={14} />
                    WHYPE / KNTQ
                  </div>
                  <div className="mt-1 font-medium text-fg">
                    {account ? `${account.mainnet.whype} / ${account.mainnet.kntq}` : "—"}
                  </div>
                </div>
              </div>

              {account && account.testnet.hypeNumber === 0 && (
                <a
                  href={ELYSIUM_TESTNET.faucetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between rounded-xl bg-surface px-3.5 py-2.5 text-xs font-medium text-fg transition hover:bg-elevated"
                >
                  <span>Need testnet gas? Get free HYPE</span>
                  <ExternalLink className="h-3.5 w-3.5 text-fgMuted" />
                </a>
              )}
            </div>

            {/* Live HyperCore Account */}
            <div className="space-y-2.5 rounded-2xl bg-inset p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  HyperCore Account
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    account?.hypercore.exists ? "text-success" : "text-fgMuted"
                  }`}
                >
                  {account?.hypercore.exists ? "Active" : "Not funded"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums">
                <div className="rounded-xl bg-surface p-2.5">
                  <div className="font-sans text-[9px] uppercase text-fgMuted">Equity</div>
                  <div className="mt-0.5 font-medium text-fg">
                    {fmtUsd(account?.hypercore.accountValue ?? 0, 2)}
                  </div>
                </div>
                <div className="rounded-xl bg-surface p-2.5">
                  <div className="font-sans text-[9px] uppercase text-fgMuted">Withdrawable</div>
                  <div className="mt-0.5 text-fg">
                    {fmtUsd(account?.hypercore.withdrawable ?? 0, 2)}
                  </div>
                </div>
                <div className="rounded-xl bg-surface p-2.5">
                  <div className="font-sans text-[9px] uppercase text-fgMuted">Positions</div>
                  <div className="mt-0.5 text-fg">
                    {account?.hypercore.positions.length ?? 0}
                  </div>
                </div>
              </div>
            </div>

            {/* 3-Step Precompile Account Readiness */}
            <div className="space-y-2 rounded-2xl bg-inset p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                Precompile Readiness
              </div>

              {/* 1. SIWE Session */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <KeyRound className={`h-3.5 w-3.5 ${isVerified ? "text-success" : "text-fgMuted"}`} />
                  <span className="text-fg">Wallet Sign-In (SIWE)</span>
                </div>
                {isVerified ? (
                  <span className="font-mono text-[10px] font-medium text-success">Verified</span>
                ) : !isWatchOnly ? (
                  <button
                    onClick={verifySession}
                    disabled={busy === "siwe"}
                    className="rounded-lg bg-cta px-2.5 py-1 text-[10px] font-medium text-ctaFg transition hover:bg-ctaHover disabled:opacity-50"
                  >
                    {busy === "siwe" ? "Signing…" : "Sign In"}
                  </button>
                ) : (
                  <span className="font-mono text-[10px] text-fgMuted">Watch</span>
                )}
              </div>

              {/* 2. HyperCore Funded */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 ${
                      account?.hypercore.exists ? "text-success" : "text-fgMuted"
                    }`}
                  />
                  <span className="text-fg">HyperCore Funded</span>
                </div>
                <span
                  className={`font-mono text-[10px] font-medium ${
                    account?.hypercore.exists ? "text-success" : "text-fgMuted"
                  }`}
                >
                  {account?.hypercore.exists ? "Ready" : "Required"}
                </span>
              </div>

              {/* 3. Trade-Only API Agent */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <ShieldCheck className={`h-3.5 w-3.5 ${agentReady ? "text-success" : "text-fgMuted"}`} />
                  <span className="text-fg">Trade-Only Agent</span>
                </div>
                {agentReady ? (
                  <span className="font-mono text-[10px] font-medium text-success">
                    {account?.hypercore.agents.length
                      ? `${account.hypercore.agents.length} Active`
                      : "Authorized"}
                  </span>
                ) : !isWatchOnly ? (
                  <button
                    onClick={authorizeTradeAgent}
                    disabled={busy === "agent"}
                    className="rounded-lg bg-elevated px-2.5 py-1 text-[10px] font-medium text-fg transition hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === "agent" ? "Signing…" : "Authorize"}
                  </button>
                ) : (
                  <span className="font-mono text-[10px] text-fgMuted">None</span>
                )}
              </div>
              <p className="pt-0.5 text-[10px] text-fgMuted">
                HyperCore enforces that API agents can only place/cancel orders and can never withdraw or transfer funds.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
