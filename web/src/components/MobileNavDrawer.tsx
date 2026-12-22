"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  BookOpen,
  Clock,
  Download,
  ExternalLink,
  HelpCircle,
  Home,
  Layers,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { ELYSIUM_TESTNET } from "@/lib/elysium";
import { useWallet } from "./WalletContext";
import { usePwa } from "./usePwa";
import { useTheme } from "./useTheme";
import { YieldXLogo } from "./YieldXLogo";

interface MobileNavDrawerProps {
  activePath: "/" | "/app" | "/docs";
  onOpenGuide?: () => void;
  onRefresh?: () => void;
  loading?: boolean;
  elysiumOk?: boolean;
  elysiumBlock?: number;
  regimeLabel?: string;
  buttonClassName?: string;
  noHyphens?: boolean;
}

export function MobileNavDrawer({
  activePath,
  onOpenGuide,
  onRefresh,
  loading,
  elysiumOk,
  elysiumBlock,
  regimeLabel,
  buttonClassName = "",
  noHyphens = false,
}: MobileNavDrawerProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const { address, isVerified, isWatchOnly, openModal } = useWallet();
  const { theme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwa();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cleanRegime = regimeLabel
    ? noHyphens
      ? regimeLabel.replace(/[-–—]/g, " ")
      : regimeLabel
    : undefined;

  const navItems: Array<{ href: "/" | "/app" | "/docs"; label: string; icon: typeof Home }> = [
    { href: "/", label: "Home", icon: Home },
    { href: "/app", label: "Vaults & App", icon: Layers },
    { href: "/docs", label: "Developer Docs", icon: BookOpen },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        className={`flex items-center justify-center rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg ${buttonClassName}`}
      >
        <Menu className="h-4 w-4" />
      </button>

      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex justify-start"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            {/* Full Viewport Dimmed Scrim */}
            <button
              type="button"
              aria-label="Close menu backdrop"
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />

            {/* Solid Full-Height Left Slide Over Panel */}
            <div className="relative z-10 flex h-[100dvh] w-[84vw] max-w-[320px] flex-col overflow-y-auto bg-surface p-5 shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between">
              <Link
                href="/"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cta text-ctaFg">
                  <YieldXLogo className="h-5 w-5" />
                </div>
                <span className="text-[15px] font-semibold tracking-tight text-fg">YieldX</span>
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="rounded-xl bg-inset p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Wallet Card */}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openModal();
              }}
              className="mt-5 flex w-full items-center justify-between rounded-2xl bg-inset px-4 py-3.5 text-left transition hover:bg-elevated"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-fg">
                  <Wallet className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-medium text-fg">
                    {address ? (
                      <span className="font-mono">
                        {address.slice(0, 6)}…{address.slice(-4)}
                      </span>
                    ) : (
                      "Connect Wallet"
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-fgMuted">
                    {address ? (
                      <>
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isVerified ? "bg-success" : isWatchOnly ? "bg-fgMuted" : "bg-fgSecondary"
                          }`}
                        />
                        <span>
                          {isVerified ? "Verified" : isWatchOnly ? "Watch Only" : "Connected"}
                        </span>
                      </>
                    ) : (
                      <span>Elysium 99801 &amp; 99901</span>
                    )}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-3.5 w-3.5 text-fgMuted" />
            </button>

            {/* Primary Navigation */}
            <div className="mt-6 space-y-2">
              <div className="px-1 text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                Navigation
              </div>
              <nav className="space-y-1.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePath === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-xs font-medium transition ${
                        active
                          ? "bg-cta text-ctaFg"
                          : "bg-inset text-fgSecondary hover:bg-elevated hover:text-fg"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4" />
                        {item.label}
                      </span>
                      {active && <span className="h-1.5 w-1.5 rounded-full bg-ctaFg" />}
                    </Link>
                  );
                })}
              </nav>
            </div>

            {/* Live Network Strip */}
            {(elysiumBlock !== undefined || cleanRegime) && (
              <div className="mt-5 rounded-2xl bg-inset p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-fgSecondary">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        elysiumOk ? "bg-success" : "bg-fgMuted"
                      }`}
                    />
                    Elysium 99801
                  </span>
                  <span className="font-mono text-[11px] text-fg tabular-nums">
                    {elysiumBlock ? `#${elysiumBlock.toLocaleString()}` : "Live"}
                  </span>
                </div>
                {cleanRegime && (
                  <div className="mt-2 flex items-center justify-between text-[11px] text-fgMuted">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3" />
                      Regime
                    </span>
                    <span className="text-fgSecondary">{cleanRegime}</span>
                  </div>
                )}
              </div>
            )}

            {/* Utility Actions */}
            <div className="mt-6 space-y-1.5">
              <div className="px-1 text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                Tools
              </div>

              {onOpenGuide && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenGuide();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-inset px-3.5 py-2.5 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <HelpCircle className="h-4 w-4" />
                  How It Works
                </button>
              )}

              {onRefresh && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    onRefresh();
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-inset px-3.5 py-2.5 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:opacity-40"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                  Refresh Live Data
                </button>
              )}

              {canInstall && (
                <button
                  type="button"
                  onClick={() => {
                    promptInstall();
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl bg-inset px-3.5 py-2.5 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <Download className="h-4 w-4" />
                  Install App
                </button>
              )}

              <a
                href={ELYSIUM_TESTNET.faucetUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-between rounded-xl bg-inset px-3.5 py-2.5 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                <span>Testnet Faucet</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              <a
                href={ELYSIUM_TESTNET.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-between rounded-xl bg-inset px-3.5 py-2.5 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                <span>Block Explorer</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {/* Footer Theme Switch */}
            <div className="mt-auto pt-5">
              <button
                type="button"
                onClick={toggleTheme}
                className="flex w-full items-center justify-between rounded-xl bg-inset px-3.5 py-3 text-xs font-medium text-fg transition hover:bg-elevated"
              >
                <span className="flex items-center gap-2.5">
                  {theme === "dark" ? (
                    <Sun className="h-4 w-4 text-fgSecondary" />
                  ) : (
                    <Moon className="h-4 w-4 text-fgSecondary" />
                  )}
                  {theme === "dark" ? "Light Mode" : "Dark Mode"}
                </span>
                <span className="rounded-md bg-surface px-2 py-0.5 font-mono text-[10px] uppercase text-fgMuted">
                  {theme}
                </span>
              </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
