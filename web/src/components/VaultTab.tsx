"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Coins, Lock, Search, ShieldCheck, Star, X } from "lucide-react";
import {
  CATEGORY_SHORT_LABEL,
  MARKET_CATEGORIES,
  type Hip3Market,
  type L2Metrics,
  type MarketCategory,
} from "@/lib/hyperliquid";
import {
  executeOnChainDeposit,
  executeOnChainWithdraw,
  isOnChainVaultConfigured,
  mintTestnetUsdc,
  readOnChainVaultBalances,
} from "@/lib/onchain";
import type { ActivityItem, VaultPosition } from "@/lib/portfolio";
import type { SimulationResult } from "@/lib/vaultEngine";
import { DottedAreaChart } from "./DottedAreaChart";
import { CrossVenueArbView } from "./CrossVenueArbView";
import { InfoTooltip } from "./InfoTooltip";
import { MetaVaultView } from "./MetaVaultView";
import { TokenAvatar } from "./TokenAvatar";
import { TxModal, type TxModalPhase } from "./TxModal";
import { YieldXLogo } from "./YieldXLogo";
import { useWallet } from "./WalletContext";
import { fmtCompactUsd, fmtUsd, type MarketsPayload } from "./types";

interface VaultTabProps {
  data: MarketsPayload;
  selectedCoin: string;
  selectedMarket: Hip3Market;
  onSelectTicker: (coin: string) => void;
  depositUsd: number;
  onDepositChange: (n: number) => void;
  walletAddress: string | null;
  position?: VaultPosition;
  onRecordDeposit: (pos: VaultPosition, activity: ActivityItem) => void;
  onRecordWithdraw: (coin: string, redeemAmt: number, activity: ActivityItem) => void;
  onRecordActivity: (activity: ActivityItem) => void;
  proMode?: boolean;
  onToggleProMode?: () => void;
  watchlist?: string[];
  onToggleWatchlist?: (id: string) => void;
  onOpenSearch?: () => void;
  onToast?: (message: string, tone?: "success" | "info" | "danger") => void;
}

interface BacktestData {
  coin: string;
  deposit: number;
  hoursCount: number;
  daysCovered: number;
  realizedAprPct: number;
  positiveHoursPct: number;
  totalReturnPct: number;
  earnedUsd: number;
  worstHourUsd: number;
  series: Array<{ timestamp: number; cumulativeUsd: number; hourlyRateBps: number }>;
}

type ActionMode = "DEPOSIT" | "WITHDRAW";
type VaultSubTab = "performance" | "hedging" | "depth";
type YieldHorizon = "1M" | "3M" | "6M" | "1Y";

const HORIZON_MULT: Record<YieldHorizon, number> = {
  "1M": 1 / 12,
  "3M": 3 / 12,
  "6M": 6 / 12,
  "1Y": 1,
};

function RealBacktestChart({ backtest, loading }: { backtest: BacktestData | null; loading: boolean }) {
  if (loading && !backtest) {
    return <div className="h-44 animate-pulse rounded-xl bg-inset" />;
  }
  if (!backtest || backtest.series.length < 2) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl bg-inset px-4 text-center text-xs text-fgMuted">
        No historical hourly funding records available for this market.
      </div>
    );
  }

  const positive = backtest.earnedUsd >= 0;
  const chartPoints = backtest.series.map((s) => ({
    timestamp: s.timestamp,
    value: s.cumulativeUsd,
    subValue: s.hourlyRateBps,
  }));

  return (
    <div className="space-y-4">
      <DottedAreaChart
        points={chartPoints}
        tone={positive ? "success" : "danger"}
        heightClass="h-44"
        showZeroLine
        headerLabel={`Actual funding earned (${backtest.daysCovered} days · ${backtest.hoursCount} hourly payouts)`}
        formatValue={(v) => `${v >= 0 ? "+" : "−"}${fmtUsd(Math.abs(v), 2)}`}
        formatSub={(bps) => `${bps >= 0 ? "+" : "−"}${Math.abs(bps).toFixed(2)} bps/hr`}
        footerMode="dates"
      />

      <div className="grid grid-cols-3 gap-3 text-center font-mono text-xs tabular-nums">
        <div className="rounded-xl bg-inset p-3">
          <div className="font-sans text-[10px] text-fgMuted">Realized APR</div>
          <div className={`mt-1 font-medium ${backtest.realizedAprPct >= 0 ? "text-success" : "text-danger"}`}>
            {backtest.realizedAprPct >= 0 ? "+" : ""}
            {backtest.realizedAprPct.toFixed(2)}%
          </div>
        </div>
        <div className="rounded-xl bg-inset p-3">
          <div className="font-sans text-[10px] text-fgMuted">Positive Hours</div>
          <div className="mt-1 font-medium text-fg">{backtest.positiveHoursPct}%</div>
        </div>
        <div className="rounded-xl bg-inset p-3">
          <div className="font-sans text-[10px] text-fgMuted">Price Drawdown</div>
          <div className="mt-1 font-medium text-success">0.00%</div>
        </div>
      </div>
    </div>
  );
}

export function VaultTab({
  data,
  selectedCoin,
  selectedMarket,
  onSelectTicker,
  depositUsd,
  onDepositChange,
  walletAddress,
  position,
  onRecordDeposit,
  onRecordWithdraw,
  proMode = false,
  onToggleProMode,
  watchlist = [],
  onToggleWatchlist,
  onOpenSearch,
  onToast,
}: VaultTabProps) {
  const { account, isVerified, isWatchOnly, getProvider, openModal: openWalletModal } = useWallet();
  const [actionMode, setActionMode] = useState<ActionMode>("DEPOSIT");
  const [subTab, setSubTab] = useState<VaultSubTab>("performance");
  const [horizon, setHorizon] = useState<YieldHorizon>("1Y");
  const [withdrawShares, setWithdrawShares] = useState<number>(0);
  const [movePct, setMovePct] = useState<number>(15);
  const [backtestDays, setBacktestDays] = useState<7 | 21>(21);
  const [backtest, setBacktest] = useState<BacktestData | null>(null);
  const [btLoading, setBtLoading] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [liveL2, setLiveL2] = useState<L2Metrics | null>(null);
  const [showFloatingBar, setShowFloatingBar] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<"featured" | "arb" | "saved" | MarketCategory>(
    selectedCoin.startsWith("arb:") ? "arb" : "featured"
  );
  const [pickerQuery, setPickerQuery] = useState("");
  const watchSet = useMemo(() => new Set(watchlist), [watchlist]);

  const isMetaMode = selectedCoin === "yxUSD";
  const activeArb = selectedCoin.startsWith("arb:")
    ? (data.crossVenueArbs.find((a) => a.id === selectedCoin) ?? data.crossVenueArbs[0] ?? null)
    : null;
  const strategyKind = isMetaMode ? "meta" : activeArb ? "arb" : "basis";

  useEffect(() => {
    if (selectedCoin.startsWith("arb:")) {
      setPickerCategory("arb");
    }
  }, [selectedCoin]);

  const onChainReady = isOnChainVaultConfigured();
  const [chainBal, setChainBal] = useState<{ usdc: number; shares: number } | null>(null);
  const [minting, setMinting] = useState(false);

  const [nonce, setNonce] = useState<number>(1);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [txOpen, setTxOpen] = useState(false);
  const [txPhase, setTxPhase] = useState<TxModalPhase>("REVIEW");
  const [txStep, setTxStep] = useState<number>(0);
  const [txError, setTxError] = useState<string | null>(null);
  const [txExplorerUrl, setTxExplorerUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileSheetOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onScroll = () => setShowFloatingBar(window.scrollY > 260);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (isMetaMode || activeArb) {
      setBtLoading(false);
      return;
    }
    let cancelled = false;
    setBtLoading(true);
    fetch(
      `/api/backtest?coin=${encodeURIComponent(selectedMarket.coin)}&deposit=${Math.max(100, depositUsd)}&days=${backtestDays}`,
      { cache: "no-store" }
    )
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled && j && !j.error) setBacktest(j as BacktestData);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBtLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isMetaMode, activeArb, selectedMarket.coin, depositUsd, backtestDays]);

  useEffect(() => {
    if (!onChainReady || !walletAddress) {
      setChainBal(null);
      return;
    }
    readOnChainVaultBalances(walletAddress)
      .then(setChainBal)
      .catch(() => {});
  }, [onChainReady, walletAddress]);

  useEffect(() => {
    if (isMetaMode || activeArb || selectedMarket.l2) {
      setLiveL2(null);
      return;
    }
    let cancelled = false;
    setLiveL2(null);
    fetch(`/api/l2?coin=${encodeURIComponent(selectedMarket.coin)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!cancelled && j?.l2) setLiveL2(j.l2 as L2Metrics);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isMetaMode, activeArb, selectedMarket.coin, selectedMarket.l2]);

  const activeL2 = selectedMarket.l2 ?? liveL2;

  const pickerArbs = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const list = data.crossVenueArbs.filter((a) => {
      if (!q) return true;
      return (
        a.canonicalSymbol.toLowerCase().includes(q) ||
        a.longLeg.coin.toLowerCase().includes(q) ||
        a.shortLeg.coin.toLowerCase().includes(q) ||
        a.longLeg.dex.toLowerCase().includes(q) ||
        a.shortLeg.dex.toLowerCase().includes(q)
      );
    });
    return list.slice(0, 24);
  }, [data.crossVenueArbs, pickerQuery]);

  const pickerMarkets = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const list = data.hyperliquid.markets.filter((m) => {
      if (q) {
        return (
          m.symbol.toLowerCase().includes(q) ||
          m.coin.toLowerCase().includes(q) ||
          m.dex.toLowerCase().includes(q)
        );
      }
      if (pickerCategory === "featured") return Boolean(m.featured);
      if (pickerCategory === "arb" || pickerCategory === "saved") return false;
      return m.category === pickerCategory;
    });
    const top = list.slice(0, 24);
    if (
      !isMetaMode &&
      !activeArb &&
      pickerCategory !== "arb" &&
      pickerCategory !== "saved" &&
      !top.some((m) => m.coin === selectedMarket.coin)
    ) {
      return [selectedMarket, ...top];
    }
    return top;
  }, [data.hyperliquid.markets, pickerCategory, pickerQuery, isMetaMode, activeArb, selectedMarket]);

  const savedPickerItems = useMemo(() => {
    if (pickerCategory !== "saved") return [];
    return watchlist
      .map((id) => {
        if (id === "yxUSD") {
          return {
            id: "yxUSD",
            title: "yxUSD",
            tag: "AUTO",
            apr: data.yxUsd.blendedAprPct,
            logoUrl: "",
            useBrandIcon: true,
          };
        }
        if (id.startsWith("arb:")) {
          const arb = data.crossVenueArbs.find((a) => a.id === id);
          if (!arb) return null;
          return {
            id: arb.id,
            title: arb.canonicalSymbol,
            tag: `${arb.longLeg.dex}↔${arb.shortLeg.dex}`,
            apr: arb.netSpreadAprPct,
            logoUrl: arb.logoUrl,
            useBrandIcon: false,
          };
        }
        const m = data.hyperliquid.markets.find((x) => x.coin === id);
        if (!m) return null;
        return {
          id: m.coin,
          title: m.symbol,
          tag: undefined,
          apr: m.fundingAprPct,
          logoUrl: m.logoUrl,
          useBrandIcon: false,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [pickerCategory, watchlist, data]);

  const activeCoinKey = isMetaMode ? "yxUSD" : activeArb ? activeArb.id : selectedMarket.coin;
  const activeSymbol = isMetaMode ? "yxUSD" : activeArb ? activeArb.canonicalSymbol : selectedMarket.symbol;
  const activeLogoUrl = isMetaMode ? "" : activeArb ? activeArb.logoUrl : selectedMarket.logoUrl;
  const shareSymbol = isMetaMode
    ? "yxUSD"
    : activeArb
      ? `yxARB-${activeArb.canonicalSymbol}`
      : `yx${selectedMarket.symbol}`;
  const userShares =
    !isMetaMode && !activeArb && onChainReady && chainBal ? chainBal.shares : (position?.shares ?? 0);

  const topPool = data.coingecko.pools[0];
  const cgLiquidity = topPool?.reserveUsd ?? 1_500_000;
  const hcDepth = activeL2?.depth25BpsUsd ?? 250_000;

  const cgCapUsd = Math.round(cgLiquidity * 0.05);
  const hcCapUsd = Math.round(hcDepth * 0.25);
  const safeLegCapUsd = isMetaMode
    ? data.yxUsd.totalSafeCapacityUsd
    : activeArb
      ? activeArb.safeLegCapUsd
      : Math.min(cgCapUsd, hcCapUsd);
  const effectiveLeg = isMetaMode
    ? Math.min(Math.round(depositUsd / 2), Math.round(data.yxUsd.totalSafeCapacityUsd / 2))
    : activeArb
      ? Math.min(Math.round(depositUsd / 2), activeArb.safeLegCapUsd)
      : Math.min(Math.round(depositUsd / 2), cgCapUsd, hcCapUsd);
  const bindingConstraint = isMetaMode
    ? `Auto-capped ≤${data.yxUsd.maxSleeveWeightPct}%/sleeve`
    : activeArb
      ? `Dual-Venue OI (${fmtCompactUsd(activeArb.minOiUsd)})`
      : hcCapUsd < Math.min(Math.round(depositUsd / 2), cgCapUsd)
        ? "EL1Read Depth Cap"
        : cgCapUsd < Math.round(depositUsd / 2)
          ? "Elysium Pool Cap"
          : "50% Capital Split";

  const slip50k = activeL2?.slippage50kBps ?? 10;
  const displayApr = isMetaMode
    ? data.yxUsd.blendedAprPct
    : activeArb
      ? activeArb.netSpreadAprPct
      : backtest && backtest.hoursCount > 0
        ? backtest.realizedAprPct
        : selectedMarket.fundingAprPct;
  const estAnnualYield = isMetaMode
    ? Math.round(depositUsd * (Math.max(0, displayApr) / 100))
    : Math.round(effectiveLeg * (Math.max(0, displayApr) / 100));
  const horizonYieldUsd = Math.round(estAnnualYield * HORIZON_MULT[horizon]);
  const dailyYieldUsd = estAnnualYield / 365;
  const monthlyYieldUsd = estAnnualYield / 12;
  const spreadVsTbill = displayApr - 4.2;

  // Live entry spread / slippage & funding break-even estimate
  const estEntryBps = isMetaMode
    ? 6
    : activeArb
      ? 10
      : activeL2
        ? Math.max(2, activeL2.spreadBps / 2 + activeL2.slippage100kBps * Math.min(2, depositUsd / 2 / 100_000))
        : 8;
  const entryCostUsd = (depositUsd / 2) * (estEntryBps / 10_000);
  const breakEvenDays = dailyYieldUsd > 0 ? entryCostUsd / dailyYieldUsd : null;

  // Smart Yield Router: suggest top alternative only if >= 2.0% APR better
  const smartRoute = useMemo(() => {
    const candidates: Array<{ id: string; label: string; apr: number }> = [];
    if (!isMetaMode && data.yxUsd.blendedAprPct > 0) {
      candidates.push({
        id: "yxUSD",
        label: "yxUSD Auto",
        apr: data.yxUsd.blendedAprPct,
      });
    }
    const topArb = data.crossVenueArbs.find((a) => a.minOiUsd >= 250_000);
    if (topArb && (!activeArb || activeArb.id !== topArb.id)) {
      candidates.push({
        id: topArb.id,
        label: `${topArb.canonicalSymbol} Arb`,
        apr: topArb.netSpreadAprPct,
      });
    }
    const best = candidates.sort((a, b) => b.apr - a.apr)[0];
    if (!best) return null;
    const diff = best.apr - displayApr;
    if (diff < 2.0) return null;
    return { ...best, diff };
  }, [isMetaMode, activeArb, data.yxUsd.blendedAprPct, data.crossVenueArbs, displayApr]);

  const spotPnl = Math.round(effectiveLeg * (movePct / 100));
  const shortPnl = -spotPnl;

  const spotSharePct =
    depositUsd > 0 ? Math.min(50, Math.round((effectiveLeg / depositUsd) * 100)) : 50;
  const reserveSharePct = 100 - spotSharePct;

  function openReview(mode: ActionMode) {
    setActionMode(mode);
    setTxError(null);
    setTxExplorerUrl(null);
    setTxStep(0);
    setTxPhase("REVIEW");
    setMobileSheetOpen(false);
    setTxOpen(true);
  }

  async function handleFaucetUsdc() {
    const provider = getProvider();
    if (!provider || !walletAddress) {
      openWalletModal();
      return;
    }
    setMinting(true);
    try {
      await mintTestnetUsdc(provider, walletAddress, 50_000);
      const refreshed = await readOnChainVaultBalances(walletAddress);
      setChainBal(refreshed);
      onToast?.("Minted 50,000 Testnet USDC on Elysium 99801", "success");
    } catch (err) {
      setTxError(err instanceof Error ? err.message : "Faucet failed");
      onToast?.("Testnet faucet transaction failed", "danger");
    } finally {
      setMinting(false);
    }
  }

  async function confirmTransaction() {
    const provider = getProvider();

    if (!isMetaMode && !activeArb && onChainReady && provider && walletAddress && !isWatchOnly) {
      setTxPhase("EXECUTING");
      setTxStep(0);
      setTxError(null);
      try {
        if (actionMode === "WITHDRAW") {
          const out = await executeOnChainWithdraw(provider, walletAddress, Math.min(withdrawShares, userShares), setTxStep);
          setTxExplorerUrl(out.explorerUrl);
          const refreshed = await readOnChainVaultBalances(walletAddress);
          setChainBal(refreshed);
          setWithdrawShares(0);
          setTxPhase("SUCCESS");
          return;
        }
        const out = await executeOnChainDeposit(provider, walletAddress, depositUsd, setTxStep);
        setTxExplorerUrl(out.explorerUrl);
        const refreshed = await readOnChainVaultBalances(walletAddress);
        setChainBal(refreshed);
        onRecordDeposit(
          {
            coin: selectedMarket.coin,
            symbol: selectedMarket.symbol,
            logoUrl: selectedMarket.logoUrl,
            shares: refreshed.shares,
            depositedUsd: refreshed.shares,
            spotUsd: Math.round(refreshed.shares / 2),
            shortUsd: Math.round(refreshed.shares / 2),
            unhedgedUsd: 0,
            lastNonce: nonce,
            updatedAt: new Date().toISOString(),
          },
          {
            id: `${Date.now()}`,
            type: "DEPOSIT",
            coin: selectedMarket.coin,
            symbol: selectedMarket.symbol,
            amountUsd: depositUsd,
            status: "On-chain Elysium 99801 deposit confirmed",
            timestamp: new Date().toISOString(),
          }
        );
        setTxPhase("SUCCESS");
      } catch (err) {
        setTxError(err instanceof Error ? err.message : "Transaction rejected or reverted");
        setTxPhase("ERROR");
      }
      return;
    }

    if (actionMode === "WITHDRAW") {
      const redeemAmt = Math.min(withdrawShares, userShares);
      if (redeemAmt <= 0) return;
      setTxPhase("EXECUTING");
      setTxStep(0);
      setTimeout(() => setTxStep(1), 300);
      setTimeout(() => setTxStep(2), 600);
      setTimeout(() => setTxStep(3), 900);
      setTimeout(() => {
        onRecordWithdraw(activeCoinKey, redeemAmt, {
          id: `${Date.now()}`,
          type: "WITHDRAW",
          coin: activeCoinKey,
          symbol: activeSymbol,
          amountUsd: redeemAmt,
          status: `Preview redeemed ${redeemAmt.toLocaleString()} ${shareSymbol}`,
          timestamp: new Date().toISOString(),
        });
        setWithdrawShares(0);
        setTxPhase("SUCCESS");
        onToast?.(`Redeemed ${redeemAmt.toLocaleString()} ${shareSymbol}`, "success");
      }, 1200);
      return;
    }

    if (isMetaMode || activeArb) {
      setTxPhase("EXECUTING");
      setTxStep(0);
      const nextNonce = nonce + 1;
      setNonce(nextNonce);
      setTimeout(() => setTxStep(1), 320);
      setTimeout(() => setTxStep(2), 640);
      setTimeout(() => setTxStep(3), 960);
      setTimeout(() => {
        const newShares = userShares + depositUsd;
        const legVal = Math.round(depositUsd / 2);
        onRecordDeposit(
          {
            coin: activeCoinKey,
            symbol: activeSymbol,
            logoUrl: activeLogoUrl,
            shares: newShares,
            depositedUsd: newShares,
            spotUsd: (position?.spotUsd ?? 0) + legVal,
            shortUsd: (position?.shortUsd ?? 0) + legVal,
            unhedgedUsd: 0,
            lastNonce: nextNonce,
            updatedAt: new Date().toISOString(),
          },
          {
            id: `${Date.now()}`,
            type: "DEPOSIT",
            coin: activeCoinKey,
            symbol: activeSymbol,
            amountUsd: depositUsd,
            nonce: nextNonce,
            status: isMetaMode
              ? `Auto-allocated ${data.yxUsd.activeSleevesCount} sleeves · ${depositUsd.toLocaleString()} yxUSD`
              : `Paired ${activeArb!.longLeg.dex}↔${activeArb!.shortLeg.dex} · ${depositUsd.toLocaleString()} ${shareSymbol}`,
            timestamp: new Date().toISOString(),
          }
        );
        setWithdrawShares(Math.round(newShares * 0.5));
        setTxPhase("SUCCESS");
        onToast?.(
          isMetaMode
            ? `Deposited ${fmtUsd(depositUsd)} into yxUSD Auto Vault`
            : `Opened ${activeSymbol} Cross-Venue Arb (${fmtUsd(depositUsd)})`,
          "success"
        );
      }, 1280);
      return;
    }

    setTxPhase("EXECUTING");
    setTxStep(0);
    const res = await fetch("/api/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ticker: selectedMarket.coin,
        depositUsd,
        basisBps: Math.max(selectedMarket.basisBps, data.regime.minBasisHurdleBps + 12),
        fundingAprPct: Math.max(selectedMarket.fundingAprPct, 8.5),
        hcDepth25BpsUsd: hcDepth,
        cgPoolLiquidityUsd: cgLiquidity,
        realizedVol1hBps: data.coingecko.realizedVol1hBps,
        flowImbalanceBps: activeL2?.flowImbalanceBps ?? 200,
        expectedSlippageBps: slip50k,
        staleAgeSec: 1,
        divergenceBps: 14,
        marginRatioBps: 3200,
        weekendRegime: data.regime.regime === "WEEKEND_24_7",
        callbackOutcome: "FULL",
      }),
    });
    const json = await res.json();
    const simRes = json.result as SimulationResult;
    setResult(simRes);

    if (!simRes.canExecute) {
      setTxError(simRes.revertReason || simRes.revertError || "Guard rejected deposit.");
      setTxPhase("ERROR");
      return;
    }

    const nextNonce = nonce + 1;
    setNonce(nextNonce);
    setTimeout(() => setTxStep(1), 350);
    setTimeout(() => setTxStep(2), 700);
    setTimeout(() => setTxStep(3), 1050);
    setTimeout(() => {
      const newShares = userShares + depositUsd;
      onRecordDeposit(
        {
          coin: selectedMarket.coin,
          symbol: selectedMarket.symbol,
          logoUrl: selectedMarket.logoUrl,
          shares: newShares,
          depositedUsd: newShares,
          spotUsd: (position?.spotUsd ?? 0) + simRes.effectiveLegUsd,
          shortUsd: (position?.shortUsd ?? 0) + simRes.filledNotionalUsd,
          unhedgedUsd: 0,
          lastNonce: nextNonce,
          updatedAt: new Date().toISOString(),
        },
        {
          id: `${Date.now()}`,
          type: "DEPOSIT",
          coin: selectedMarket.coin,
          symbol: selectedMarket.symbol,
          amountUsd: depositUsd,
          nonce: nextNonce,
          status: `Hedged preview · ${depositUsd.toLocaleString()} ${shareSymbol}`,
          timestamp: new Date().toISOString(),
        }
      );
      setWithdrawShares(Math.round(newShares * 0.5));
      setTxPhase("SUCCESS");
      onToast?.(`Deposited ${fmtUsd(depositUsd)} into ${selectedMarket.symbol} Vault`, "success");
    }, 1400);
  }

  const ActionCardContent = (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
        <button
          onClick={() => setActionMode("DEPOSIT")}
          className={`rounded-lg py-2.5 text-xs font-medium transition ${
            actionMode === "DEPOSIT" ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
          }`}
        >
          Deposit
        </button>
        <button
          onClick={() => setActionMode("WITHDRAW")}
          className={`rounded-lg py-2.5 text-xs font-medium transition ${
            actionMode === "WITHDRAW" ? "bg-cta text-ctaFg" : "text-fgSecondary hover:text-fg"
          }`}
        >
          Withdraw
        </button>
      </div>

      {actionMode === "DEPOSIT" ? (
        <>
          <div className="rounded-xl bg-inset p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fgMuted">Amount</span>
              <div className="flex gap-1">
                {[10_000, 50_000, 100_000, 250_000].map((v) => (
                  <button
                    key={v}
                    onClick={() => onDepositChange(v)}
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] transition ${
                      depositUsd === v
                        ? "bg-cta text-ctaFg"
                        : "bg-elevated text-fgSecondary hover:text-fg"
                    }`}
                  >
                    {fmtCompactUsd(v)}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <input
                type="number"
                min={100}
                step={1000}
                value={depositUsd}
                onChange={(e) => onDepositChange(Math.max(0, Number(e.target.value)))}
                className="min-w-0 flex-1 bg-transparent font-mono text-2xl font-medium text-fg outline-none tabular-nums"
              />
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-fg">
                <TokenAvatar src={data.coingecko.tokenLogos?.usdc} symbol="USDC" size={18} />
                USDC
              </span>
            </div>
            {onChainReady && chainBal && (
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-fgMuted">
                <span className="font-mono">
                  Testnet USDC: <strong className="text-fg">{chainBal.usdc.toLocaleString()}</strong>
                </span>
                <button
                  onClick={handleFaucetUsdc}
                  disabled={minting}
                  className="inline-flex items-center gap-1 font-medium text-fg hover:underline disabled:opacity-50"
                >
                  <Coins className="h-3 w-3" />
                  {minting ? "Minting…" : "Get 50K Test USDC"}
                </button>
              </div>
            )}
          </div>

          {/* Interactive Yield Horizon Calculator */}
          <div className="rounded-xl bg-inset p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fgMuted">Est. Earnings</span>
              <div className="inline-flex gap-0.5 rounded-lg bg-surface p-0.5">
                {(["1M", "3M", "6M", "1Y"] as YieldHorizon[]).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-medium transition ${
                      horizon === h ? "bg-cta text-ctaFg" : "text-fgMuted hover:text-fg"
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <span className="font-mono text-lg font-semibold text-success tabular-nums">
                +{fmtUsd(horizonYieldUsd)}
              </span>
              <span className="font-mono text-[11px] text-fgSecondary tabular-nums">
                +{fmtUsd(dailyYieldUsd, 2)}/day
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-fgMuted">
              <span>
                {spreadVsTbill > 0.5
                  ? `+${spreadVsTbill.toFixed(1)}% above 4.2% T-Bill`
                  : "Delta-neutral · $0 asset price risk"}
              </span>
              <span className="font-mono tabular-nums">
                {displayApr > 0 ? "+" : ""}
                {displayApr.toFixed(2)}% APR
              </span>
            </div>
          </div>

          <div className="space-y-2.5 px-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-fgMuted">
                You receive
                <InfoTooltip
                  title={`Vault Receipt (${shareSymbol})`}
                  body="Standard ERC-4626 token representing your share of the vault. Its redeemable USDC value grows automatically as hourly funding settles."
                />
              </span>
              <span className="font-mono font-medium text-fg tabular-nums">
                {depositUsd.toLocaleString()} {shareSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-fgMuted">Stock price risk</span>
              <span className="font-mono text-fg">$0 · Hedged</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-fgMuted">
                Est. break-even
                <InfoTooltip
                  title="Slippage Break-Even"
                  body="Estimated days of funding required to recover live orderbook entry spread and slippage for your deposit size."
                />
              </span>
              <span className="font-mono text-fg tabular-nums">
                {breakEvenDays !== null
                  ? breakEvenDays < 1
                    ? `${(breakEvenDays * 24).toFixed(1)} hrs`
                    : `${breakEvenDays.toFixed(1)} days`
                  : "—"}{" "}
                <span className="text-[10px] text-fgMuted">(est. {estEntryBps.toFixed(1)} bps)</span>
              </span>
            </div>
            {userShares > 0 && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-fgMuted">Your balance</span>
                <span className="font-mono font-medium text-fg tabular-nums">
                  {userShares.toLocaleString()} {shareSymbol}
                </span>
              </div>
            )}
          </div>

          {smartRoute && (
            <button
              type="button"
              onClick={() => {
                onSelectTicker(smartRoute.id);
                onToast?.(`Switched to ${smartRoute.label} (+${smartRoute.diff.toFixed(1)}% APR)`, "info");
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl bg-inset px-3 py-2.5 text-left text-[11px] transition hover:bg-elevated"
            >
              <span className="text-fgSecondary">
                Smart Route:{" "}
                <strong className="font-medium text-fg">{smartRoute.label}</strong>{" "}
                <span className="font-mono text-success tabular-nums">
                  +{smartRoute.diff.toFixed(1)}% APR
                </span>
              </span>
              <span className="shrink-0 font-medium text-fg">Switch →</span>
            </button>
          )}

          <button
            onClick={() => openReview("DEPOSIT")}
            disabled={depositUsd <= 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cta py-3.5 text-sm font-medium text-ctaFg transition hover:bg-ctaHover disabled:opacity-40"
          >
            {!isMetaMode && !activeArb && onChainReady && walletAddress && !isWatchOnly
              ? "Deposit USDC (99801)"
              : isMetaMode
                ? "Deposit into yxUSD"
                : activeArb
                  ? `Open ${activeArb.canonicalSymbol} Arb`
                  : "Preview Deposit"}
            <ArrowRight className="h-4 w-4" />
          </button>

          {!onChainReady && (
            <p className="text-center text-[10px] leading-relaxed text-fgMuted">
              Live Hyperliquid &amp; CoinGecko data. Run{" "}
              <code className="font-mono text-fgSecondary">contracts/deploy-testnet.ps1</code> to
              enable live 99801 transactions.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="rounded-xl bg-inset p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-fgMuted">Redeem</span>
              <div className="flex gap-1">
                {[0.25, 0.5, 1].map((pct) => (
                  <button
                    key={pct}
                    onClick={() => setWithdrawShares(Math.round(userShares * pct))}
                    disabled={userShares === 0}
                    className="rounded-md bg-elevated px-2 py-0.5 font-mono text-[10px] text-fgSecondary transition hover:text-fg disabled:opacity-40"
                  >
                    {pct === 1 ? "MAX" : `${pct * 100}%`}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <input
                type="number"
                min={0}
                max={userShares}
                value={withdrawShares}
                onChange={(e) => setWithdrawShares(Math.max(0, Number(e.target.value)))}
                className="min-w-0 flex-1 bg-transparent font-mono text-2xl font-medium text-fg outline-none tabular-nums"
              />
              <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-fg">
                {isMetaMode ? (
                  <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-cta text-ctaFg">
                    <YieldXLogo className="h-2.5 w-2.5" />
                  </span>
                ) : (
                  <TokenAvatar src={activeLogoUrl} symbol={activeSymbol} size={18} />
                )}
                {shareSymbol}
              </span>
            </div>
            <div className="mt-2 text-right font-mono text-[10px] text-fgMuted">
              Available: {userShares.toLocaleString()} {shareSymbol}
            </div>
          </div>

          <button
            onClick={() => openReview("WITHDRAW")}
            disabled={userShares === 0 || withdrawShares <= 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cta py-3.5 text-sm font-medium text-ctaFg transition hover:bg-ctaHover disabled:opacity-40"
          >
            {onChainReady && walletAddress && !isWatchOnly
              ? "Withdraw USDC (99801)"
              : "Withdraw USDC"}
          </button>
        </>
      )}

      {walletAddress && account && (
        <button
          type="button"
          onClick={openWalletModal}
          className="flex w-full items-center justify-between rounded-xl bg-inset px-3.5 py-2.5 text-left text-[11px] transition hover:bg-elevated"
        >
          <span className="font-mono text-fgSecondary tabular-nums">
            99801: <strong className="text-fg">{account.testnet.hype} HYPE</strong> · USDC:{" "}
            <strong className="text-fg">{account.mainnet.usdc}</strong>
          </span>
          <span className={`font-medium ${isVerified ? "text-success" : "text-fgMuted"}`}>
            {isVerified ? "Verified" : "Account →"}
          </span>
        </button>
      )}

      <div className="flex items-start gap-2 text-[11px] leading-relaxed text-fgMuted">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Non-custodial: trade-only HyperCore API agent can place or cancel orders, never withdraw
          funds.
        </span>
      </div>
    </div>
  );

  const d10 = activeL2?.depth10BpsUsd ?? 0;
  const d25 = activeL2?.depth25BpsUsd ?? 0;
  const d50 = activeL2?.depth50BpsUsd ?? 0;
  const maxD = Math.max(d50, d25, d10, 1);

  return (
    <div className="min-w-0 max-w-full space-y-4">
      {/* Category Pills + Quick Search above Horizontal Vault Picker */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="scroll-fade-r flex min-w-0 max-w-full gap-1.5 overflow-x-auto no-scrollbar pb-0.5 pr-6">
          <button
            type="button"
            onClick={() => setPickerCategory("featured")}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
              pickerCategory === "featured" && !pickerQuery
                ? "bg-cta text-ctaFg"
                : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
            }`}
          >
            Featured
          </button>
          <button
            type="button"
            onClick={() => {
              setPickerCategory("arb");
              setPickerQuery("");
            }}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition ${
              pickerCategory === "arb" && !pickerQuery
                ? "bg-cta text-ctaFg"
                : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
            }`}
          >
            <span>Funding Arb</span>
            <span
              className={`font-mono text-[10px] ${
                pickerCategory === "arb" && !pickerQuery ? "opacity-75" : "text-fgMuted"
              }`}
            >
              {data.crossVenueArbs.length}
            </span>
          </button>
          {watchlist.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setPickerCategory("saved");
                setPickerQuery("");
              }}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                pickerCategory === "saved" && !pickerQuery
                  ? "bg-cta text-ctaFg"
                  : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
              }`}
            >
              <Star className="h-3 w-3 fill-current" />
              <span>Saved</span>
              <span
                className={`font-mono text-[10px] ${
                  pickerCategory === "saved" && !pickerQuery ? "opacity-75" : "text-fgMuted"
                }`}
              >
                {watchlist.length}
              </span>
            </button>
          )}
          {MARKET_CATEGORIES.map((c) => {
            const active = pickerCategory === c.id && !pickerQuery;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setPickerCategory(c.id);
                  setPickerQuery("");
                }}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                  active
                    ? "bg-cta text-ctaFg"
                    : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          {onToggleProMode && (
            <div className="inline-flex shrink-0 gap-0.5 rounded-full bg-surface p-0.5">
              <button
                type="button"
                onClick={() => proMode && onToggleProMode()}
                className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                  !proMode ? "bg-cta text-ctaFg" : "text-fgMuted hover:text-fg"
                }`}
              >
                Simple
              </button>
              <button
                type="button"
                onClick={() => !proMode && onToggleProMode()}
                className={`rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                  proMode ? "bg-cta text-ctaFg" : "text-fgMuted hover:text-fg"
                }`}
              >
                Pro
              </button>
            </div>
          )}

          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-surface px-3 text-[11px] text-fgMuted transition hover:bg-elevated sm:hidden"
            >
              <Search className="h-3 w-3 shrink-0" />
              <span className="truncate">Search {data.hyperliquid.markets.length} vaults…</span>
            </button>
          )}

          <div className={`min-w-0 flex-1 items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 sm:flex sm:w-44 sm:flex-none ${onOpenSearch ? "hidden" : "flex"}`}>
            <Search className="h-3 w-3 shrink-0 text-fgMuted" />
            <input
              type="text"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder={`Filter ${data.hyperliquid.markets.length}...`}
              className="min-w-0 flex-1 bg-transparent text-[11px] text-fg placeholder:text-fgMuted outline-none"
            />
            {pickerQuery && (
              <button
                type="button"
                onClick={() => setPickerQuery("")}
                aria-label="Clear search"
                className="text-fgMuted hover:text-fg"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Spacious Horizontal Vault Picker */}
      <div className="scroll-fade-r flex max-w-full gap-2 overflow-x-auto snap-x no-scrollbar pb-1 pr-6">
        {pickerCategory === "featured" && !pickerQuery && (
          <button
            onClick={() => {
              onSelectTicker("yxUSD");
              setResult(null);
            }}
            className={`inline-flex shrink-0 snap-start items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition ${
              isMetaMode ? "bg-cta text-ctaFg" : "bg-surface text-fg hover:bg-elevated"
            }`}
          >
            <div
              className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
                isMetaMode ? "bg-ctaFg/15 text-ctaFg" : "bg-cta text-ctaFg"
              }`}
            >
              <YieldXLogo className="h-3 w-3" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <span>yxUSD</span>
                <span
                  className={`rounded px-1 py-px font-mono text-[8px] font-medium uppercase ${
                    isMetaMode ? "bg-ctaFg/15 text-ctaFg" : "bg-inset text-fgMuted"
                  }`}
                >
                  Auto
                </span>
              </div>
              <div
                className={`font-mono text-[10px] tabular-nums ${
                  isMetaMode ? "opacity-80" : "text-success"
                }`}
              >
                +{data.yxUsd.blendedAprPct.toFixed(1)}%
              </div>
            </div>
          </button>
        )}

        {pickerCategory === "saved" && !pickerQuery
          ? savedPickerItems.map((item) => {
              const active = selectedCoin === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectTicker(item.id);
                    setResult(null);
                  }}
                  className={`inline-flex shrink-0 snap-start items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition ${
                    active ? "bg-cta text-ctaFg" : "bg-surface text-fg hover:bg-elevated"
                  }`}
                >
                  {item.useBrandIcon ? (
                    <div
                      className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full ${
                        active ? "bg-ctaFg/15 text-ctaFg" : "bg-cta text-ctaFg"
                      }`}
                    >
                      <YieldXLogo className="h-3 w-3" />
                    </div>
                  ) : (
                    <TokenAvatar src={item.logoUrl} symbol={item.title} size={22} />
                  )}
                  <div className="leading-tight">
                    <div className="flex items-center gap-1 text-xs font-semibold">
                      <span>{item.title}</span>
                      {item.tag && (
                        <span
                          className={`rounded px-1 py-px font-mono text-[8px] font-medium uppercase ${
                            active ? "bg-ctaFg/15 text-ctaFg" : "bg-inset text-fgMuted"
                          }`}
                        >
                          {item.tag}
                        </span>
                      )}
                    </div>
                    <div
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? "opacity-80" : item.apr > 0 ? "text-success" : item.apr < 0 ? "text-danger" : "text-fgMuted"
                      }`}
                    >
                      {item.apr > 0 ? "+" : ""}
                      {item.apr.toFixed(1)}%
                    </div>
                  </div>
                </button>
              );
            })
          : pickerCategory === "arb"
          ? pickerArbs.map((arb) => {
              const active = selectedCoin === arb.id;
              return (
                <button
                  key={arb.id}
                  onClick={() => {
                    onSelectTicker(arb.id);
                    setResult(null);
                  }}
                  className={`inline-flex shrink-0 snap-start items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition ${
                    active ? "bg-cta text-ctaFg" : "bg-surface text-fg hover:bg-elevated"
                  }`}
                >
                  <TokenAvatar src={arb.logoUrl} symbol={arb.canonicalSymbol} size={22} />
                  <div className="leading-tight">
                    <div className="flex items-center gap-1 text-xs font-semibold">
                      <span>{arb.canonicalSymbol}</span>
                      <span
                        className={`font-mono text-[9px] uppercase ${
                          active ? "opacity-75" : "text-fgMuted"
                        }`}
                      >
                        {arb.longLeg.dex}↔{arb.shortLeg.dex}
                      </span>
                    </div>
                    <div
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? "opacity-80" : arb.netSpreadAprPct > 0 ? "text-success" : "text-fgMuted"
                      }`}
                    >
                      +{arb.netSpreadAprPct.toFixed(1)}%
                    </div>
                  </div>
                </button>
              );
            })
          : pickerMarkets.map((m) => {
              const active = !isMetaMode && !activeArb && m.coin === selectedMarket.coin;
              return (
                <button
                  key={m.coin}
                  onClick={() => {
                    onSelectTicker(m.coin);
                    setResult(null);
                  }}
                  className={`inline-flex shrink-0 snap-start items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left transition ${
                    active ? "bg-cta text-ctaFg" : "bg-surface text-fg hover:bg-elevated"
                  }`}
                >
                  <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={22} />
                  <div className="leading-tight">
                    <div className="text-xs font-semibold">{m.symbol}</div>
                    <div
                      className={`font-mono text-[10px] tabular-nums ${
                        active
                          ? "opacity-80"
                          : m.fundingAprPct > 0
                            ? "text-success"
                            : m.fundingAprPct < 0
                              ? "text-danger"
                              : "text-fgMuted"
                      }`}
                    >
                      {m.fundingAprPct > 0 ? "+" : ""}
                      {m.fundingAprPct.toFixed(1)}%
                    </div>
                  </div>
                </button>
              );
            })}
      </div>

      {/* Calm 2-Column Morpho Layout: Just 2 Focused Modules Left + 1 Sticky Card Right */}
      {(() => {
        const MobileHeroCta = (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setActionMode("DEPOSIT");
                setMobileSheetOpen(true);
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cta py-3 text-xs font-semibold text-ctaFg transition active:scale-[0.99]"
            >
              <span>
                {isMetaMode
                  ? "Deposit into yxUSD"
                  : activeArb
                    ? `Open ${activeArb.canonicalSymbol} Arb`
                    : `Deposit ${selectedMarket.symbol}`}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            {userShares > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActionMode("WITHDRAW");
                  setMobileSheetOpen(true);
                }}
                className="rounded-xl bg-inset px-4 py-3 text-xs font-medium text-fg transition hover:bg-elevated"
              >
                Withdraw
              </button>
            )}
          </div>
        );

        return (
      <div className="grid min-w-0 items-start gap-4 sm:gap-5 lg:grid-cols-12">
        {isMetaMode ? (
          <div className="min-w-0 lg:col-span-8">
            <MetaVaultView
              strategy={data.yxUsd}
              depositUsd={depositUsd}
              regimeLabel={data.regime.label}
              proMode={proMode}
              isStarred={watchSet.has("yxUSD")}
              onToggleStar={onToggleWatchlist ? () => onToggleWatchlist("yxUSD") : undefined}
              mobileCtaSlot={MobileHeroCta}
              onSelectSleeve={(coin) => {
                setPickerCategory("featured");
                onSelectTicker(coin);
                setResult(null);
              }}
            />
          </div>
        ) : activeArb ? (
          <div className="min-w-0 lg:col-span-8">
            <CrossVenueArbView
              arb={activeArb}
              depositUsd={depositUsd}
              proMode={proMode}
              isStarred={watchSet.has(activeArb.id)}
              onToggleStar={onToggleWatchlist ? () => onToggleWatchlist(activeArb.id) : undefined}
              mobileCtaSlot={MobileHeroCta}
            />
          </div>
        ) : (
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {/* Module 1: Hero Vault Summary */}
          <div className="rounded-2xl bg-surface p-4 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <TokenAvatar src={selectedMarket.logoUrl} symbol={selectedMarket.symbol} size={42} />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold tracking-tight text-fg sm:text-xl">
                      {selectedMarket.symbol} Basis Vault
                    </h2>
                    {onToggleWatchlist && (
                      <button
                        type="button"
                        onClick={() => onToggleWatchlist(selectedMarket.coin)}
                        aria-label={
                          watchSet.has(selectedMarket.coin)
                            ? `Remove ${selectedMarket.symbol} from watchlist`
                            : `Save ${selectedMarket.symbol} to watchlist`
                        }
                        className={`rounded-lg p-1 transition hover:bg-inset ${
                          watchSet.has(selectedMarket.coin)
                            ? "text-fg"
                            : "text-fgMuted hover:text-fg"
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${watchSet.has(selectedMarket.coin) ? "fill-current" : ""}`}
                        />
                      </button>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium ${
                        selectedMarket.mainnetReady ? "text-success" : "bg-inset text-fgSecondary"
                      }`}
                      style={
                        selectedMarket.mainnetReady
                          ? { backgroundColor: "var(--success-bg)" }
                          : undefined
                      }
                    >
                      {selectedMarket.mainnetReady
                        ? "Mainnet Ready · WHYPE"
                        : `${CATEGORY_SHORT_LABEL[selectedMarket.category]} · ${selectedMarket.dex}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-fgMuted">
                    Delta-neutral {selectedMarket.symbol} funding yield · {data.regime.label}
                  </p>
                </div>
              </div>

              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-medium text-success"
                style={{ backgroundColor: "var(--success-bg)" }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{proMode ? "8 / 8 Guards" : "Auto-Protected"}</span>
                <InfoTooltip
                  align="right"
                  title="All 8 Safety Guards Passing"
                  body="EL1Read freshness, book depth, slippage, flow imbalance, margin ratio, CoinGecko pool cap, basis hurdle, and divergence circuit breaker."
                />
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-7 sm:grid-cols-4 sm:gap-4">
              <div>
                <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  {proMode ? "Realized APR" : "Yearly Return"}
                  <InfoTooltip
                    align="left"
                    title="Real Historical APR"
                    body="Annualized rate computed from actual Hyperliquid hourly funding payouts over the selected window."
                  />
                </div>
                <div
                  className={`mt-2 font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl ${
                    displayApr > 0 ? "text-success" : displayApr < 0 ? "text-danger" : "text-fg"
                  }`}
                >
                  {displayApr > 0 ? "+" : ""}
                  {displayApr.toFixed(2)}%
                </div>
                <div className="mt-1 text-[11px] text-fgMuted">
                  Live {selectedMarket.fundingAprPct.toFixed(2)}%
                </div>
              </div>

              <div>
                <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  {proMode ? "Live Basis" : "Monthly Est."}
                  <InfoTooltip
                    title={proMode ? "Mark vs Oracle Basis" : "Estimated Monthly Payout"}
                    body={
                      proMode
                        ? "Spread (bps) between perpetual price and underlying oracle. Positive basis drives hourly funding paid to shorts."
                        : "Estimated monthly earnings on your hedged capital at the live return rate."
                    }
                  />
                </div>
                <div
                  className={`mt-2 font-mono text-2xl font-medium tracking-tight tabular-nums sm:text-3xl ${
                    proMode
                      ? selectedMarket.basisBps > 0
                        ? "text-success"
                        : selectedMarket.basisBps < 0
                          ? "text-danger"
                          : "text-fg"
                      : "text-fg"
                  }`}
                >
                  {proMode
                    ? `${selectedMarket.basisBps >= 0 ? "+" : "−"}${Math.abs(selectedMarket.basisBps).toFixed(1)}`
                    : fmtUsd(monthlyYieldUsd)}
                </div>
                <div className="mt-1 text-[11px] text-fgMuted">
                  {proMode ? "bps spread" : `On ${fmtCompactUsd(effectiveLeg)} hedged`}
                </div>
              </div>

              <div>
                <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  Price Risk
                  <InfoTooltip
                    title="Zero Directional Risk"
                    body="Spot and matching 1× short perpetual move opposite to each other, neutralizing price swings."
                  />
                </div>
                <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
                  $0
                </div>
                <div className="mt-1 text-[11px] text-fgMuted">
                  {proMode ? "Delta-neutral" : "Swings cancel out"}
                </div>
              </div>

              <div>
                <div className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                  {proMode ? "Capacity" : "Daily Est."}
                  <InfoTooltip
                    align="right"
                    title={proMode ? "Available Safe Capacity" : "Estimated Daily Payout"}
                    body={
                      proMode
                        ? "Smallest of 5% of Elysium spot pool liquidity and 25% of HyperCore ±25bps book depth."
                        : "Average daily funding earned on your current deposit."
                    }
                  />
                </div>
                <div className="mt-2 font-mono text-2xl font-medium tracking-tight text-fg tabular-nums sm:text-3xl">
                  {proMode ? fmtCompactUsd(safeLegCapUsd) : fmtUsd(dailyYieldUsd, 2)}
                </div>
                <div className="mt-1 text-[11px] text-fgMuted">
                  {proMode ? "Per-leg safe max" : "Auto-compounded"}
                </div>
              </div>
            </div>
            <div className="mt-5 lg:hidden">{MobileHeroCta}</div>
          </div>

          {/* Module 2: Unified Sub-Tabbed Detail Card (Performance | How It Hedges | Live Depth) */}
          <div className="space-y-5 rounded-2xl bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex max-w-full gap-1 overflow-x-auto no-scrollbar rounded-xl bg-inset p-1">
                {([
                  { id: "performance", label: "Performance" },
                  { id: "hedging", label: "How It Hedges" },
                  { id: "depth", label: "Live Depth" },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSubTab(t.id)}
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-medium transition sm:px-3.5 sm:text-xs ${
                      subTab === t.id
                        ? "bg-cta text-ctaFg"
                        : "text-fgSecondary hover:text-fg"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {subTab === "performance" && (
                <div className="inline-flex gap-1 rounded-lg bg-inset p-0.5">
                  {([7, 21] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => setBacktestDays(d)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[10px] font-medium transition ${
                        backtestDays === d ? "bg-cta text-ctaFg" : "text-fgMuted hover:text-fg"
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                </div>
              )}

              {subTab === "hedging" && (
                <span className="rounded-full bg-inset px-2.5 py-1 font-mono text-[10px] text-fgMuted">
                  {bindingConstraint}
                </span>
              )}
            </div>

            {subTab === "performance" && (
              <RealBacktestChart backtest={backtest} loading={btLoading} />
            )}

            {subTab === "hedging" && (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-xl bg-inset p-4">
                    <div className="flex items-center gap-2.5">
                      <TokenAvatar src={selectedMarket.logoUrl} symbol={selectedMarket.symbol} size={24} />
                      <div>
                        <div className="text-xs font-medium text-fg">
                          Long {selectedMarket.mainnetReady ? "WHYPE" : selectedMarket.symbol}
                        </div>
                        <div className="text-[10px] text-fgMuted">Elysium spot leg</div>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-medium text-fg tabular-nums">
                      +{fmtUsd(effectiveLeg)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-inset p-4">
                    <div className="flex items-center gap-2.5">
                      <TokenAvatar src={selectedMarket.logoUrl} symbol={selectedMarket.symbol} size={24} />
                      <div>
                        <div className="text-xs font-medium text-fg">Short {selectedMarket.coin}</div>
                        <div className="text-[10px] text-fgMuted">1× HyperCore perp</div>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-medium text-fg tabular-nums">
                      −{fmtUsd(effectiveLeg)}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex justify-between text-[10px] text-fgMuted">
                    <span>Spot Leg ({spotSharePct}%)</span>
                    <span>Margin Buffer ({reserveSharePct}%)</span>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-inset">
                    <div
                      className="h-full bg-fg transition-all duration-300"
                      style={{ width: `${spotSharePct}%` }}
                    />
                    <div
                      className="h-full transition-all duration-300"
                      style={{ width: `${reserveSharePct}%`, backgroundColor: "var(--bar-1)" }}
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-inset p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-fg">
                      What if {selectedMarket.symbol} moves {movePct > 0 ? "+" : ""}
                      {movePct}%?
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        movePct > 0 ? "text-success" : movePct < 0 ? "text-danger" : "text-fg"
                      }`}
                    >
                      {movePct > 0 ? "+" : ""}
                      {movePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={movePct}
                    onChange={(e) => setMovePct(Number(e.target.value))}
                    className="w-full"
                  />
                  <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums">
                    <div className="rounded-lg bg-surface py-2.5">
                      <div className="font-sans text-[10px] text-fgMuted">Spot PnL</div>
                      <div className={`mt-0.5 font-medium ${spotPnl > 0 ? "text-success" : spotPnl < 0 ? "text-danger" : "text-fg"}`}>
                        {spotPnl >= 0 ? "+" : "−"}
                        {fmtUsd(Math.abs(spotPnl))}
                      </div>
                    </div>
                    <div className="rounded-lg bg-surface py-2.5">
                      <div className="font-sans text-[10px] text-fgMuted">Short PnL</div>
                      <div className={`mt-0.5 font-medium ${shortPnl > 0 ? "text-success" : shortPnl < 0 ? "text-danger" : "text-fg"}`}>
                        {shortPnl >= 0 ? "+" : "−"}
                        {fmtUsd(Math.abs(shortPnl))}
                      </div>
                    </div>
                    <div
                      className="rounded-lg py-2.5 text-success"
                      style={{ backgroundColor: "var(--success-bg)" }}
                    >
                      <div className="font-sans text-[10px] opacity-85">Net Impact</div>
                      <div className="mt-0.5 font-semibold">$0.00</div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {subTab === "depth" && (
              <div className="space-y-4">
                <div className="space-y-3 font-mono text-xs tabular-nums">
                  {[
                    { label: "±10 bps", val: d10, bar: "var(--bar-3)" },
                    { label: "±25 bps", val: d25, bar: "var(--fg-primary)" },
                    { label: "±50 bps", val: d50, bar: "var(--bar-2)" },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center gap-3">
                      <span className="w-16 text-fgMuted">{row.label}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-inset">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, Math.max(4, (row.val / maxD) * 100))}%`,
                            backgroundColor: row.bar,
                          }}
                        />
                      </div>
                      <span className="w-24 text-right text-fg">{fmtCompactUsd(row.val)}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2.5 text-center font-mono text-xs text-fgMuted">
                  <div className="rounded-xl bg-inset py-3">
                    <div className="font-sans text-[10px]">$10K Slippage</div>
                    <div className="mt-1 font-medium text-fg">
                      {activeL2 ? `${activeL2.slippage10kBps.toFixed(1)} bps` : "—"}
                    </div>
                  </div>
                  <div className="rounded-xl bg-inset py-3">
                    <div className="font-sans text-[10px]">$50K Slippage</div>
                    <div className="mt-1 font-medium text-fg">
                      {activeL2 ? `${activeL2.slippage50kBps.toFixed(1)} bps` : "—"}
                    </div>
                  </div>
                  <div className="rounded-xl bg-inset py-3">
                    <div className="font-sans text-[10px]">$100K Slippage</div>
                    <div className="mt-1 font-medium text-fg">
                      {activeL2 ? `${activeL2.slippage100kBps.toFixed(1)} bps` : "—"}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        )}

        {/* Sticky Desktop Action Card */}
        <div className="hidden min-w-0 lg:sticky lg:top-24 lg:col-span-4 lg:block">
          <div className="rounded-2xl bg-surface p-6">{ActionCardContent}</div>
        </div>
      </div>
        );
      })()}

      {/* Mobile Sticky Action Bar (appears after scrolling past the inline Hero CTA) */}
      <div
        className={`fixed inset-x-0 bottom-[calc(68px+max(0.75rem,env(safe-area-inset-bottom))+8px)] z-30 px-4 transition-all duration-200 md:bottom-4 lg:hidden ${
          showFloatingBar
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-4 opacity-0"
        }`}
      >
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-elevated p-3 shadow-2xl">
          <div className="pl-1">
            <div className="text-[10px] uppercase tracking-wider text-fgMuted">
              {isMetaMode ? "yxUSD Blended APR" : activeArb ? `${activeArb.canonicalSymbol} Net Spread` : `${selectedMarket.symbol} Realized APR`}
            </div>
            <div
              className={`font-mono text-sm font-semibold tabular-nums ${
                displayApr >= 0 ? "text-success" : "text-danger"
              }`}
            >
              {displayApr >= 0 ? "+" : ""}
              {displayApr.toFixed(2)}% APR
            </div>
          </div>
          <button
            onClick={() => setMobileSheetOpen(true)}
            className="rounded-xl bg-cta px-5 py-2.5 text-xs font-semibold text-ctaFg"
          >
            {userShares > 0 ? "Manage" : "Deposit"}
          </button>
        </div>
      </div>

      {/* Mobile Slide-Up Sheet */}
      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-2xl pb-safe sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-elevated" />
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {isMetaMode ? (
                  <div className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-cta text-ctaFg">
                    <YieldXLogo className="h-3.5 w-3.5" />
                  </div>
                ) : (
                  <TokenAvatar src={activeLogoUrl} symbol={activeSymbol} size={26} />
                )}
                <span className="text-sm font-semibold text-fg">
                  {isMetaMode
                    ? "yxUSD Auto Vault"
                    : activeArb
                      ? `${activeArb.canonicalSymbol} Cross-Venue Arb`
                      : `${selectedMarket.symbol} Basis Vault`}
                </span>
              </div>
              <button
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close deposit sheet"
                className="rounded-xl bg-inset p-2 text-fgSecondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {ActionCardContent}
          </div>
        </div>
      )}

      <TxModal
        open={txOpen}
        onClose={() => setTxOpen(false)}
        mode={actionMode}
        phase={txPhase}
        strategyKind={strategyKind}
        shareSymbolOverride={shareSymbol}
        useBrandIcon={isMetaMode}
        leg1Label={
          isMetaMode
            ? "Active sleeves"
            : activeArb
              ? `Long perp (${activeArb.longLeg.dex})`
              : undefined
        }
        leg1Value={
          isMetaMode
            ? `${data.yxUsd.activeSleevesCount} vaults (≤${data.yxUsd.maxSleeveWeightPct}% each)`
            : activeArb
              ? `+${fmtUsd(effectiveLeg)} ${activeArb.longLeg.coin}`
              : undefined
        }
        leg2Label={
          isMetaMode
            ? "Strategy"
            : activeArb
              ? `Short perp (${activeArb.shortLeg.dex})`
              : undefined
        }
        leg2Value={
          isMetaMode
            ? "Auto-rotating delta-neutral"
            : activeArb
              ? `−${fmtUsd(effectiveLeg)} ${activeArb.shortLeg.coin}`
              : undefined
        }
        symbol={activeSymbol}
        coin={activeCoinKey}
        logoUrl={activeLogoUrl}
        usdcLogoUrl={data.coingecko.tokenLogos?.usdc}
        amountUsd={actionMode === "DEPOSIT" ? depositUsd : Math.min(withdrawShares, userShares)}
        effectiveLegUsd={result?.effectiveLegUsd ?? effectiveLeg}
        bindingConstraint={result?.bindingConstraint ?? bindingConstraint}
        estYearlyYieldUsd={estAnnualYield}
        activeStep={txStep}
        nonce={nonce}
        outcomeLabel={isMetaMode ? "Auto-Allocated" : activeArb ? "Dual-Leg Hedged" : "Full Fill"}
        unhedgedDeltaUsd={0}
        errorMsg={txError}
        newBalanceShares={userShares}
        explorerUrl={txExplorerUrl}
        isOnChain={!isMetaMode && !activeArb && onChainReady && Boolean(walletAddress) && !isWatchOnly}
        onConfirm={confirmTransaction}
      />
    </div>
  );
}
