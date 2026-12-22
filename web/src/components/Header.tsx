"use client";

import Link from "next/link";
import { Moon, Search, Sun, Wallet } from "lucide-react";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { useWallet } from "./WalletContext";
import { YieldXLogo } from "./YieldXLogo";
import type { MarketsPayload } from "./types";

export type AppTabId = "vault" | "scanner" | "portfolio" | "proof";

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
  activeTab?: AppTabId;
  onSelectTab?: (tab: AppTabId) => void;
  activePositionsCount?: number;
}

export function Header({
  data,
  loading,
  onRefresh,
  theme,
  onToggleTheme,
  onOpenGuide,
  onOpenSearch,
  activeTab = "vault",
  onSelectTab,
  activePositionsCount = 0,
}: HeaderProps) {
  const { address, isVerified, isWatchOnly, openModal } = useWallet();
  const regime = data?.regime;
  const elysium = data?.elysium;

  const navItems: Array<{ id: AppTabId; label: string; badge?: number; activeWhen?: AppTabId[] }> = [
    { id: "scanner", label: "Vaults", activeWhen: ["scanner", "vault"] },
    {
      id: "portfolio",
      label: "Portfolio",
      badge: activePositionsCount > 0 ? activePositionsCount : undefined,
    },
    { id: "proof", label: "Risk" },
  ];

  return (
    <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-2 md:gap-6">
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
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cta text-ctaFg">
              <YieldXLogo className="h-4 w-4" />
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-fg">YieldX</span>
          </Link>

          {onSelectTab && (
            <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
              {navItems.map((item) => {
                const active = item.activeWhen
                  ? item.activeWhen.includes(activeTab)
                  : activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium transition ${
                      active ? "bg-surface text-fg" : "text-fgSecondary hover:text-fg"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-elevated px-1.5 py-0.5 font-mono text-[10px] leading-none text-fg">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <Link
                href="/docs"
                className="inline-flex h-9 items-center rounded-lg px-3.5 text-[13px] font-medium text-fgSecondary transition hover:text-fg"
              >
                Docs
              </Link>
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search vaults and markets"
              title="Search vaults (⌘K)"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <Search className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={openModal}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition sm:px-4 ${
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
                <span className="hidden font-mono sm:inline">
                  {address.slice(0, 6)}…{address.slice(-4)}
                </span>
                <span className="font-mono sm:hidden">{address.slice(0, 4)}…</span>
              </>
            ) : (
              <>
                <Wallet className="h-3.5 w-3.5 sm:hidden" />
                <span className="hidden sm:inline">Connect</span>
                <span className="sm:hidden">Connect</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
