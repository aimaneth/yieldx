"use client";

import Link from "next/link";
import {
  BookOpen,
  Clock,
  Download,
  ExternalLink,
  HelpCircle,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Wallet,
} from "lucide-react";
import { ELYSIUM_TESTNET } from "@/lib/elysium";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { useWallet } from "./WalletContext";
import { YieldXLogo } from "./YieldXLogo";
import type { MarketsPayload } from "./types";

interface HeaderProps {
  data: MarketsPayload | null;
  loading: boolean;
  onRefresh: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onOpenGuide: () => void;
  onOpenSearch?: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

export function Header({
  data,
  loading,
  onRefresh,
  theme,
  onToggleTheme,
  onOpenGuide,
  onOpenSearch,
  canInstallPwa,
  onInstallPwa,
}: HeaderProps) {
  const { address, isVerified, isWatchOnly, openModal } = useWallet();
  const regime = data?.regime;
  const elysium = data?.elysium;

  return (
    <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-2 px-4 sm:h-16 sm:px-5">
        <div className="flex items-center gap-2">
          <MobileNavDrawer
            activePath="/app"
            onOpenGuide={onOpenGuide}
            onRefresh={onRefresh}
            loading={loading}
            elysiumOk={Boolean(elysium?.ok)}
            elysiumBlock={elysium?.blockNumber ?? undefined}
            regimeLabel={regime?.label}
            buttonClassName="md:hidden"
          />
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cta text-ctaFg">
              <YieldXLogo className="h-5 w-5" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[15px] font-semibold tracking-tight text-fg">YieldX</span>
              <span className="hidden text-xs text-fgMuted lg:inline">
                Tokenized-Stock Basis Vault
              </span>
            </div>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <a
            href={ELYSIUM_TESTNET.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-2 rounded-xl bg-surface px-3 py-2 text-xs text-fgSecondary transition hover:bg-elevated hover:text-fg md:flex"
            title="Live Elysium Testnet (Chain ID 99801)"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                elysium?.ok ? "bg-success" : "bg-danger"
              }`}
            />
            <span className="font-mono text-fg">99801</span>
            <span className="font-mono text-[11px] text-fgMuted tabular-nums">
              {elysium?.blockNumber ? `#${elysium.blockNumber.toLocaleString()}` : "offline"}
            </span>
          </a>

          {regime && (
            <div
              className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs text-fgSecondary lg:flex"
              title={regime.note}
            >
              <Clock className="h-3.5 w-3.5 text-fgMuted" />
              <span className="text-fg">{regime.label}</span>
            </div>
          )}

          <a
            href={ELYSIUM_TESTNET.faucetUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs text-fgSecondary transition hover:bg-elevated hover:text-fg xl:flex"
          >
            <span>Faucet</span>
            <ExternalLink className="h-3 w-3" />
          </a>

          <Link
            href="/docs"
            className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg md:flex"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Docs</span>
          </Link>

          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search vaults and markets"
              className="flex items-center gap-1.5 rounded-xl bg-surface p-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg sm:px-3"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <span className="hidden rounded bg-inset px-1.5 py-0.5 font-mono text-[9px] text-fgMuted lg:inline">
                ⌘K
              </span>
            </button>
          )}

          <button
            onClick={onOpenGuide}
            aria-label="How it works"
            className="hidden items-center gap-1.5 rounded-xl bg-surface p-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg sm:flex sm:px-3"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Guide</span>
          </button>

          {canInstallPwa && (
            <button
              onClick={onInstallPwa}
              aria-label="Install app"
              title="Install YieldX App"
              className="flex items-center justify-center rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh live data"
            className="hidden items-center justify-center rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-40 sm:flex"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>

          <button
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex items-center justify-center rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
          >
            {theme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

            <button
              onClick={openModal}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition sm:px-3.5 ${
                address
                  ? "bg-surface text-fg hover:bg-elevated"
                  : "bg-cta text-ctaFg hover:bg-ctaHover"
              }`}
            >
              {address ? (
                <>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isVerified ? "bg-success" : isWatchOnly ? "bg-fgMuted" : "bg-fgSecondary"
                    }`}
                  />
                  <span className="font-mono hidden sm:inline">
                    {address.slice(0, 6)}…{address.slice(-4)}
                  </span>
                  <span className="font-mono sm:hidden">{address.slice(0, 4)}…</span>
                </>
              ) : (
                <>
                  <Wallet className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Connect Wallet</span>
                  <span className="sm:hidden">Connect</span>
                </>
              )}
            </button>
          </div>
      </div>
    </header>
  );
}
