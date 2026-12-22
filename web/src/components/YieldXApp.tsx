"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { Briefcase, FlaskConical, Radar, Vault } from "lucide-react";
import type { Hip3Market } from "@/lib/hyperliquid";
import {
  loadPortfolio,
  savePortfolio,
  type ActivityItem,
  type PortfolioState,
  type VaultPosition,
} from "@/lib/portfolio";
import { Header } from "./Header";
import { ToastStack, type ToastItem } from "./ToastBanner";
import { TokenAvatar } from "./TokenAvatar";
import { useLiveHyperliquidWs } from "./useLiveHyperliquidWs";
import { VaultTab } from "./VaultTab";
import { useWallet } from "./WalletContext";
import type { MarketsPayload } from "./types";
import { usePwa } from "./usePwa";
import { useTheme } from "./useTheme";

const TabSkeleton = () => <div className="h-96 animate-pulse rounded-2xl bg-surface" />;

const ScannerTab = dynamic(() => import("./ScannerTab").then((m) => m.ScannerTab), {
  loading: TabSkeleton,
});
const PortfolioTab = dynamic(() => import("./PortfolioTab").then((m) => m.PortfolioTab), {
  loading: TabSkeleton,
});
const ProofLabTab = dynamic(() => import("./ProofLabTab").then((m) => m.ProofLabTab), {
  loading: TabSkeleton,
});
const GuideModal = dynamic(() => import("./GuideModal").then((m) => m.GuideModal), {
  ssr: false,
});
const CommandPalette = dynamic(
  () => import("./CommandPalette").then((m) => m.CommandPalette),
  { ssr: false }
);

type TabId = "vault" | "scanner" | "portfolio" | "proof";

export function YieldXApp({ initialData = null }: { initialData?: MarketsPayload | null }) {
  const searchParams = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwa();
  const { address } = useWallet();

  const [data, setData] = useState<MarketsPayload | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const lastFetchedRef = useRef<number>(initialData ? Date.now() : 0);
  const { mids: liveMids, connected: wsLive } = useLiveHyperliquidWs(Boolean(data));
  const [tab, setTab] = useState<TabId>("vault");
  const [selectedCoin, setSelectedCoin] = useState<string>("yxUSD");
  const [depositUsd, setDepositUsd] = useState<number>(50_000);
  const [guideOpen, setGuideOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [proMode, setProMode] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [portfolio, setPortfolio] = useState<PortfolioState>({ positions: {}, activities: [] });

  const switchTab = useCallback((next: TabId) => {
    setTab(next);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  }, []);

  const pushToast = useCallback((message: string, tone: ToastItem["tone"] = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Hydrate persisted UI preferences (client-only to prevent SSR mismatch)
  useEffect(() => {
    try {
      const savedMode = localStorage.getItem("yieldx-ui-mode");
      if (savedMode === "pro") setProMode(true);
      const rawWatch = localStorage.getItem("yieldx-watchlist-v1");
      if (rawWatch) {
        const parsed = JSON.parse(rawWatch);
        if (Array.isArray(parsed)) setWatchlist(parsed.filter((x) => typeof x === "string"));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleProMode = useCallback(() => {
    setProMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("yieldx-ui-mode", next ? "pro" : "simple");
      } catch {}
      pushToast(next ? "Switched to Pro view" : "Switched to Simple view", "info");
      return next;
    });
  }, [pushToast]);

  const toggleWatchlist = useCallback(
    (id: string) => {
      setWatchlist((prev) => {
        const exists = prev.includes(id);
        const next = exists ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 24);
        try {
          localStorage.setItem("yieldx-watchlist-v1", JSON.stringify(next));
        } catch {}
        const label = id.replace("arb:", "").replace(/^[^:]+:/, "");
        pushToast(exists ? `Removed ${label} from watchlist` : `Saved ${label} to watchlist`, "success");
        return next;
      });
    },
    [pushToast]
  );

  // Global Cmd+K / Ctrl+K / "/" quick search shortcut
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === "/" && !searchOpen) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen]);

  // Hydrate ?vault= param
  useEffect(() => {
    const v = searchParams.get("vault");
    if (v) {
      setSelectedCoin(v);
      setTab("vault");
    }
  }, [searchParams]);

  // Scope portfolio per connected / watched wallet address
  useEffect(() => {
    setPortfolio(loadPortfolio(address));
  }, [address]);

  function updatePortfolio(updater: (prev: PortfolioState) => PortfolioState) {
    setPortfolio((prev) => {
      const next = updater(prev);
      savePortfolio(next, address);
      return next;
    });
  }

  function recordDeposit(pos: VaultPosition, activity: ActivityItem) {
    updatePortfolio((prev) => ({
      positions: { ...prev.positions, [pos.coin]: pos },
      activities: [activity, ...prev.activities].slice(0, 40),
    }));
  }

  function recordWithdraw(coin: string, redeemAmt: number, activity: ActivityItem) {
    updatePortfolio((prev) => {
      const existing = prev.positions[coin];
      const nextPositions = { ...prev.positions };
      if (existing) {
        const remaining = Math.max(0, existing.shares - redeemAmt);
        if (remaining === 0) {
          delete nextPositions[coin];
        } else {
          const ratio = remaining / existing.shares;
          nextPositions[coin] = {
            ...existing,
            shares: remaining,
            depositedUsd: remaining,
            spotUsd: Math.round(existing.spotUsd * ratio),
            shortUsd: Math.round(existing.shortUsd * ratio),
            unhedgedUsd: Math.round(existing.unhedgedUsd * ratio),
            updatedAt: new Date().toISOString(),
          };
        }
      }
      return {
        positions: nextPositions,
        activities: [activity, ...prev.activities].slice(0, 40),
      };
    });
  }

  function recordActivity(activity: ActivityItem) {
    updatePortfolio((prev) => ({
      ...prev,
      activities: [activity, ...prev.activities].slice(0, 40),
    }));
  }

  function clearPortfolio() {
    const empty = { positions: {}, activities: [] };
    setPortfolio(empty);
    savePortfolio(empty, address);
  }

  const loadMarkets = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const url = force ? `/api/markets?t=${Date.now()}` : "/api/markets";
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as MarketsPayload;
      setData(json);
      lastFetchedRef.current = Date.now();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load market data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialData) {
      loadMarkets(false);
    }
    const id = setInterval(() => {
      if (!document.hidden) {
        loadMarkets(false);
      }
    }, 30_000);
    const onVis = () => {
      if (!document.hidden && Date.now() - lastFetchedRef.current > 15_000) {
        loadMarkets(false);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [initialData, loadMarkets]);

  const liveData = useMemo<MarketsPayload | null>(() => {
    if (!data) return null;
    const keys = Object.keys(liveMids);
    if (keys.length === 0) return data;

    let anyChanged = false;
    const nextMarkets = data.hyperliquid.markets.map((m) => {
      const liveMid = liveMids[m.coin];
      if (!liveMid || liveMid <= 0 || liveMid === m.midPx) return m;
      anyChanged = true;
      const basisBps =
        m.oraclePx > 0 ? Number((((liveMid - m.oraclePx) / m.oraclePx) * 10_000).toFixed(2)) : m.basisBps;
      return {
        ...m,
        markPx: liveMid,
        midPx: liveMid,
        basisBps,
      };
    });

    if (!anyChanged) return data;
    return {
      ...data,
      hyperliquid: {
        ...data.hyperliquid,
        markets: nextMarkets,
      },
    };
  }, [data, liveMids]);

  const selectedMarket: Hip3Market | undefined =
    liveData?.hyperliquid.markets.find((m) => m.coin === selectedCoin) ?? liveData?.hyperliquid.markets[0];

  const activePositionsCount = Object.values(portfolio.positions).filter((p) => p.shares > 0).length;

  const tabs: Array<{ id: TabId; label: string; shortLabel: string; icon: React.ReactNode; badge?: number }> = [
    { id: "vault", label: "Vaults", shortLabel: "Vaults", icon: <Vault className="h-4 w-4 md:h-3.5 md:w-3.5" /> },
    { id: "scanner", label: "Markets", shortLabel: "Markets", icon: <Radar className="h-4 w-4 md:h-3.5 md:w-3.5" /> },
    {
      id: "portfolio",
      label: "Portfolio",
      shortLabel: "Portfolio",
      icon: <Briefcase className="h-4 w-4 md:h-3.5 md:w-3.5" />,
      badge: activePositionsCount > 0 ? activePositionsCount : undefined,
    },
    { id: "proof", label: "Risk & Proof", shortLabel: "Proof", icon: <FlaskConical className="h-4 w-4 md:h-3.5 md:w-3.5" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-canvas text-fg">
      <Header
        data={liveData}
        loading={loading}
        onRefresh={() => loadMarkets(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenGuide={() => setGuideOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        canInstallPwa={canInstall}
        onInstallPwa={promptInstall}
      />

      <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-4 px-3.5 pb-44 pt-3 sm:space-y-5 sm:px-5 md:pb-10 md:pt-6">
        {/* Desktop Segmented Navigation + Live Telemetry */}
        <div className="hidden items-center justify-between gap-4 md:flex">
          <div className="inline-flex gap-1 rounded-2xl bg-surface p-1.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition ${
                  tab === t.id
                    ? "bg-cta text-ctaFg"
                    : "text-fgSecondary hover:bg-inset hover:text-fg"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none ${
                      tab === t.id ? "bg-ctaFg/15 text-ctaFg" : "bg-elevated text-fg"
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {liveData && (
            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-fgMuted tabular-nums">
              {wsLive && (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
                  Live
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <TokenAvatar src={liveData.coingecko.tokenLogos?.hype} symbol="HYPE" size={16} />
                HYPE{" "}
                <strong className="font-medium text-fg">
                  ${(liveMids["HYPE"] ?? liveData.coingecko.referencePrices.hypeUsd).toFixed(2)}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <TokenAvatar src={liveData.coingecko.tokenLogos?.whype} symbol="WHYPE" size={16} />
                WHYPE{" "}
                <strong className="font-medium text-fg">
                  ${liveData.coingecko.referencePrices.whypeUsd.toFixed(2)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {error && (
          <div
            className="rounded-2xl p-4 text-xs text-danger"
            style={{ backgroundColor: "var(--danger-bg)" }}
          >
            Error loading live feeds: {error}
          </div>
        )}

        {!liveData && loading ? (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="h-44 animate-pulse rounded-2xl bg-surface" />
              <div className="h-56 animate-pulse rounded-2xl bg-surface" />
            </div>
            <div className="hidden h-96 animate-pulse rounded-2xl bg-surface lg:col-span-4 lg:block" />
          </div>
        ) : (
          liveData && (
            <>
              {tab === "vault" && selectedMarket && (
                <VaultTab
                  data={liveData}
                  selectedCoin={selectedCoin}
                  selectedMarket={selectedMarket}
                  onSelectTicker={setSelectedCoin}
                  depositUsd={depositUsd}
                  onDepositChange={setDepositUsd}
                  walletAddress={address}
                  position={portfolio.positions[selectedCoin]}
                  onRecordDeposit={recordDeposit}
                  onRecordWithdraw={recordWithdraw}
                  onRecordActivity={recordActivity}
                  proMode={proMode}
                  onToggleProMode={toggleProMode}
                  watchlist={watchlist}
                  onToggleWatchlist={toggleWatchlist}
                  onOpenSearch={() => setSearchOpen(true)}
                  onToast={pushToast}
                />
              )}
              {tab === "scanner" && (
                <ScannerTab
                  data={liveData}
                  onSelectMarket={(m) => {
                    setSelectedCoin(m.coin);
                    switchTab("vault");
                  }}
                  onSelectArb={(arb) => {
                    setSelectedCoin(arb.id);
                    switchTab("vault");
                  }}
                />
              )}
              {tab === "portfolio" && (
                <PortfolioTab
                  data={liveData}
                  portfolio={portfolio}
                  onManageVault={(coin) => {
                    setSelectedCoin(coin);
                    switchTab("vault");
                  }}
                  onClearPortfolio={clearPortfolio}
                />
              )}
              {tab === "proof" && <ProofLabTab data={liveData} />}
            </>
          )
        )}
      </main>

      <footer className="hidden py-8 text-center text-[11px] text-fgMuted md:block">
        YieldX · Elysium Precompiles ·{" "}
        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noreferrer"
          className="text-fgSecondary transition hover:text-fg"
        >
          Data by CoinGecko API
        </a>
      </footer>

      {/* Mobile Native Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 bg-surface/95 backdrop-blur-lg pb-safe md:hidden">
        <div className="grid grid-cols-4 px-2 pt-2">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => switchTab(t.id)}
                className={`relative flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium transition ${
                  active ? "text-fg" : "text-fgMuted"
                }`}
              >
                <span
                  className={`flex h-7 w-10 items-center justify-center rounded-full transition ${
                    active ? "bg-cta text-ctaFg" : ""
                  }`}
                >
                  {t.icon}
                </span>
                <span>{t.shortLabel}</span>
                {t.badge && (
                  <span className="absolute right-4 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-success px-1 font-mono text-[9px] font-semibold text-white dark:text-canvas">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {guideOpen && <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />}
      {searchOpen && liveData && (
        <CommandPalette
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          data={liveData}
          watchlist={watchlist}
          onToggleWatchlist={toggleWatchlist}
          onSelectVault={(coin) => {
            setSelectedCoin(coin);
            switchTab("vault");
          }}
        />
      )}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
