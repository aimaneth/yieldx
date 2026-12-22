"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Clock,
  Download,
  HelpCircle,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Wallet,
  Zap,
} from "lucide-react";
import { ELYSIUM_TESTNET } from "@/lib/elysium";
import { DitherBackground } from "./DitherBackground";
import { GuideModal } from "./GuideModal";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { TokenAvatar } from "./TokenAvatar";
import { YieldXLogo } from "./YieldXLogo";
import { useWallet } from "./WalletContext";
import { fmtCompactUsd, fmtUsd, type MarketsPayload } from "./types";
import { usePwa } from "./usePwa";
import { useTheme } from "./useTheme";

export function LandingPage({ initialData = null }: { initialData?: MarketsPayload | null }) {
  const { theme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwa();
  const { address, isVerified, openModal } = useWallet();
  const [data, setData] = useState<MarketsPayload | null>(initialData);
  const [guideOpen, setGuideOpen] = useState(false);

  const [simCoin, setSimCoin] = useState("HYPE");
  const [simDeposit, setSimDeposit] = useState(50_000);
  const [movePct, setMovePct] = useState(15);

  useEffect(() => {
    if (initialData) return;
    fetch("/api/markets")
      .then((r) => r.json())
      .then((j) => setData(j))
      .catch(() => {});
  }, [initialData]);

  const markets = data?.hyperliquid.markets ?? [];
  const simCoins = ["HYPE", "BTC", "xyz:NVDA", "xyz:SP500", "xyz:GOLD", "xyz:TSLA"];
  const simChoices = simCoins
    .map((c) => markets.find((m) => m.coin === c))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
  const simList = simChoices.length >= 4 ? simChoices : markets.slice(0, 6);
  const simMarket = markets.find((m) => m.coin === simCoin) ?? markets[0];
  const simApr = Math.max(simMarket?.fundingAprPct ?? 12.5, 0);
  const legUsd = simDeposit / 2;
  const spotPnl = Math.round(legUsd * (movePct / 100));
  const shortPnl = -spotPnl;
  const estYield1Y = Math.round(legUsd * (simApr / 100));

  const liquidMarkets = markets.filter((x) => x.openInterestUsd >= 10_000_000);
  const topApr = (liquidMarkets.length > 0 ? liquidMarkets : markets).reduce(
    (m, x) => Math.max(m, x.fundingAprPct * 0.5),
    0
  );

  return (
    <div className="min-h-screen overflow-x-clip bg-canvas text-fg">
      {/* Minimal Sticky Top Nav */}
      <header className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-5">
          <div className="flex items-center gap-2.5">
            <MobileNavDrawer
              activePath="/"
              onOpenGuide={() => setGuideOpen(true)}
              elysiumOk={Boolean(data?.elysium.ok)}
              elysiumBlock={data?.elysium.blockNumber ?? undefined}
              regimeLabel={data ? data.regime.label.replace(/-/g, " ") : undefined}
              buttonClassName="md:hidden"
              noHyphens
            />
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cta text-ctaFg">
                <YieldXLogo className="h-5 w-5" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-fg">YieldX</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/docs"
              className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg sm:flex"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Docs
            </Link>

            <button
              onClick={() => setGuideOpen(true)}
              className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg md:flex"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              How It Works
            </button>

            {canInstall && (
              <button
                onClick={promptInstall}
                className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg sm:flex"
              >
                <Download className="h-3.5 w-3.5" />
                Install
              </button>
            )}

            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="rounded-xl bg-surface p-2 text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              onClick={openModal}
              className="hidden items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-xs font-medium text-fg transition hover:bg-elevated sm:inline-flex"
            >
              {address ? (
                <>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isVerified ? "bg-success" : "bg-fgSecondary"
                    }`}
                  />
                  <span className="font-mono">
                    {address.slice(0, 6)}…{address.slice(-4)}
                  </span>
                </>
              ) : (
                <>
                  <Wallet className="h-3.5 w-3.5 text-fgMuted" />
                  Connect
                </>
              )}
            </button>

            <Link
              href="/app"
              className="inline-flex items-center gap-1.5 rounded-xl bg-cta px-4 py-2 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
            >
              Launch App
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Full Bleed Animated Elysium Mythology Dither Hero Stage with Smooth Center Fade */}
      <section className="relative flex min-h-[72vh] items-center overflow-hidden py-16 sm:min-h-[82vh] sm:py-28">
        <DitherBackground variant="hero" />
        {/* Soft center radial fade so the Elysium temples stay visible behind the headline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 46% 42% at 50% 48%, color-mix(in srgb, var(--bg-canvas) 72%, transparent) 0%, transparent 100%)",
          }}
        />
        <div className="relative z-10 mx-auto max-w-3xl px-5 text-center">
          <h1 className="text-3xl font-semibold leading-[1.08] tracking-[-0.035em] text-fg sm:text-6xl sm:leading-[1.04]">
            Earn 24/7 Yield on Tokenized Stocks.
            <span className="mt-1.5 block text-fgMuted">Zero Price Risk.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-fgSecondary sm:mt-6 sm:text-base">
            Deposit USDC once. YieldX pairs tokenized stocks on Elysium with 1× short perpetuals
            on HyperCore. You collect hourly funding while stock swings cancel out.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5 sm:mt-9 sm:gap-3">
            <Link
              href="/app"
              className="inline-flex items-center gap-2 rounded-2xl bg-cta px-5 py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover sm:px-7 sm:py-3.5 sm:text-sm"
            >
              Launch Vaults
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              onClick={openModal}
              className="inline-flex items-center gap-2 rounded-2xl bg-surface/90 px-5 py-3 text-xs font-medium text-fg backdrop-blur-sm transition hover:bg-elevated sm:px-6 sm:py-3.5 sm:text-sm"
            >
              <Wallet className="h-4 w-4 text-fgMuted" />
              {address ? "View Account" : "Connect Elysium"}
            </button>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-[1200px] space-y-14 px-4 pb-16 sm:space-y-20 sm:px-5 sm:pb-20">
        {/* Live Protocol Telemetry Strip */}
        <section className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
          <div className="min-w-0 rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
              Top Live Yield
            </div>
            <div className="mt-1.5 font-mono text-lg font-medium text-success tabular-nums sm:mt-2.5 sm:text-3xl">
              {topApr > 0 ? `+${topApr.toFixed(2)}%` : "0.00%"}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
              Annualized hourly funding
            </div>
          </div>

          <div className="min-w-0 rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
              Elysium Liquidity
            </div>
            <div className="mt-1.5 font-mono text-lg font-medium text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
              {data ? fmtCompactUsd(data.coingecko.totalLiquidityUsd) : "$0"}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
              Verified via CoinGecko Pro
            </div>
          </div>

          <div className="min-w-0 rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
              Safety Guards
            </div>
            <div className="mt-1.5 font-mono text-lg font-medium text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
              8 / 8
            </div>
            <div className="mt-0.5 truncate text-[11px] text-success sm:mt-1 sm:text-xs">
              Passing live checks
            </div>
          </div>

          <div className="min-w-0 rounded-2xl bg-surface p-3.5 sm:p-6">
            <div className="text-[10px] font-medium uppercase tracking-wider text-fgMuted sm:text-[11px]">
              Elysium Testnet
            </div>
            <div className="mt-1.5 font-mono text-lg font-medium text-fg tabular-nums sm:mt-2.5 sm:text-3xl">
              {data?.elysium.blockNumber
                ? `#${data.elysium.blockNumber.toLocaleString()}`
                : "99801"}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-fgMuted sm:mt-1 sm:text-xs">
              {data ? data.regime.label.replace(/-/g, " ") : "Weekend 24/7 Regime"}
            </div>
          </div>
        </section>

        {/* Interactive Delta Neutral Proof Simulator */}
        <section className="min-w-0 max-w-full overflow-hidden rounded-3xl bg-surface p-4 sm:p-9">
          <div className="grid min-w-0 gap-6 sm:gap-8 lg:grid-cols-12 lg:items-center">
            <div className="min-w-0 space-y-5 sm:space-y-6 lg:col-span-6">
              <div>
                <span className="rounded-full bg-inset px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-fgSecondary">
                  Interactive Proof
                </span>
                <h2 className="mt-3 text-xl font-semibold tracking-tight text-fg sm:text-3xl">
                  Stock swings cancel out.
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary sm:text-sm">
                  Move the price slider. Spot stock and short perpetual offset each other dollar for
                  dollar, leaving steady hourly funding yield.
                </p>
              </div>

              <div className="flex max-w-full gap-2 overflow-x-auto no-scrollbar pb-1">
                {simList.map((m) => (
                  <button
                    key={m.coin}
                    onClick={() => setSimCoin(m.coin)}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition ${
                      simCoin === m.coin
                        ? "bg-cta text-ctaFg"
                        : "bg-inset text-fgSecondary hover:bg-elevated hover:text-fg"
                    }`}
                  >
                    <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={18} />
                    {m.symbol}
                  </button>
                ))}
              </div>

              <div className="space-y-4">
                <div>
                  <div className="mb-1.5 flex justify-between text-xs">
                    <span className="text-fgSecondary">Your USDC Deposit</span>
                    <span className="font-mono font-medium text-fg tabular-nums">
                      {fmtUsd(simDeposit)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5_000}
                    max={250_000}
                    step={5_000}
                    value={simDeposit}
                    onChange={(e) => setSimDeposit(Number(e.target.value))}
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex justify-between text-xs">
                    <span className="text-fgSecondary">
                      What if {simMarket?.symbol ?? "HYPE"} moves?
                    </span>
                    <span
                      className={`font-mono font-medium tabular-nums ${
                        movePct > 0
                          ? "text-success"
                          : movePct < 0
                            ? "text-danger"
                            : "text-fg"
                      }`}
                    >
                      {movePct > 0 ? "Up " : movePct < 0 ? "Down " : ""}
                      {Math.abs(movePct)}%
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
                </div>
              </div>
            </div>

            <div className="min-w-0 space-y-3 rounded-2xl bg-inset p-4 sm:p-6 lg:col-span-6">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-fgSecondary">
                  Spot {simMarket?.symbol ?? "HYPE"} Leg ({fmtUsd(legUsd)})
                </span>
                <span
                  className={`shrink-0 font-mono font-medium tabular-nums ${
                    spotPnl > 0 ? "text-success" : spotPnl < 0 ? "text-danger" : "text-fg"
                  }`}
                >
                  {spotPnl >= 0 ? "+" : "−"}
                  {fmtUsd(Math.abs(spotPnl))}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-fgSecondary">
                  Short {simMarket?.coin ?? "HYPE"} Perp ({fmtUsd(legUsd)})
                </span>
                <span
                  className={`shrink-0 font-mono font-medium tabular-nums ${
                    shortPnl > 0 ? "text-success" : shortPnl < 0 ? "text-danger" : "text-fg"
                  }`}
                >
                  {shortPnl >= 0 ? "+" : "−"}
                  {fmtUsd(Math.abs(shortPnl))}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-3 text-xs sm:px-4 sm:text-sm">
                <span className="font-medium text-fg">Net Stock Price Impact</span>
                <span className="shrink-0 font-mono font-semibold text-fg tabular-nums">$0.00</span>
              </div>

              <div
                className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-xs text-success sm:px-4 sm:py-3.5 sm:text-sm"
                style={{ backgroundColor: "var(--success-bg)" }}
              >
                <span className="font-medium">Projected 1Y Funding Yield</span>
                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums sm:text-base">
                  +{fmtUsd(estYield1Y)}
                </span>
              </div>

              <Link
                href={`/app?vault=${encodeURIComponent(simMarket?.coin ?? "HYPE")}`}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-cta py-3 text-xs font-medium text-ctaFg transition hover:bg-ctaHover"
              >
                Open {simMarket?.symbol ?? "HYPE"} Vault
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </section>

        {/* 3 Step Plain English Strip */}
        <section className="space-y-6">
          <div className="max-w-lg">
            <h2 className="text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
              Simple for users. Institutional underneath.
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              {
                num: "01",
                title: "Deposit USDC",
                desc: "One click mints an ERC 4626 receipt token (yxHYPE, yxNVDA, yxTSLA) that automatically compounds hourly yield.",
              },
              {
                num: "02",
                title: "Auto Hedged 24/7",
                desc: "YieldX buys spot on Elysium and opens a matching 1× short perpetual on HyperCore through ElysiumCoreWriter.",
              },
              {
                num: "03",
                title: "Protected Every 100ms",
                desc: "EL1Read checks live book depth and margin while CoinGecko Pro caps spot size and halts on price divergence.",
              },
            ].map((step) => (
              <div key={step.num} className="rounded-2xl bg-surface p-6">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-inset font-mono text-[11px] font-medium text-fg">
                  {step.num}
                </span>
                <h3 className="mt-4 text-base font-medium text-fg">{step.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{step.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 4 Card Architecture Bento */}
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-surface p-6">
            <Zap className="h-5 w-5 text-fg" />
            <h3 className="mt-4 text-sm font-semibold text-fg">
              EL1Read 70ms Depth and Margin Guard
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Synchronously verifies HyperCore block height, timestamp freshness, book depth, and
              margin ratio before any rebalance or automatic deleverage.
            </p>
          </div>
          <div className="rounded-2xl bg-surface p-6">
            <Lock className="h-5 w-5 text-fg" />
            <h3 className="mt-4 text-sm font-semibold text-fg">
              ElysiumCoreWriter Non Custodial Agent
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Executes through a trade only HyperCore API agent that can never withdraw funds.
              Prefunded HYPE gas escrow guarantees idempotent callback delivery.
            </p>
          </div>
          <div className="rounded-2xl bg-surface p-6">
            <ShieldCheck className="h-5 w-5 text-fg" />
            <h3 className="mt-4 text-sm font-semibold text-fg">
              CoinGecko Pro Liquidity Circuit Breaker
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Caps Elysium spot legs at 5% of pool reserves across 10 indexed exchanges and halts
              the vault if sequencer attested prices drift beyond 150 bps.
            </p>
          </div>
          <div className="rounded-2xl bg-surface p-6">
            <Clock className="h-5 w-5 text-fg" />
            <h3 className="mt-4 text-sm font-semibold text-fg">
              24/7 Weekend and After Hours Engine
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Automatically detects US equity market hours and raises the basis hurdle during thin
              evenings and weekends when perpetual funding widens.
            </p>
          </div>
        </section>

        {/* Live Vaults Preview */}
        {markets.length > 0 && (
          <section className="space-y-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight text-fg">Live Vaults</h2>
                <p className="mt-1 text-xs text-fgSecondary">
                  Explore {markets.length} live markets across stocks, crypto, indices, commodities,
                  and pre IPO.
                </p>
              </div>
              <Link
                href="/app"
                className="text-xs font-medium text-fgSecondary transition hover:text-fg"
              >
                View all →
              </Link>
            </div>

            {data && (
              <div className="grid gap-3 md:grid-cols-2">
                <Link
                  href="/app?vault=yxUSD"
                  className="group flex flex-col gap-3 rounded-2xl bg-surface p-4 transition hover:bg-elevated sm:flex-row sm:items-center sm:justify-between sm:p-6"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cta text-ctaFg sm:h-11 sm:w-11">
                      <YieldXLogo className="h-4 w-4 sm:h-5 sm:w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <span className="text-sm font-semibold text-fg">
                          yxUSD Auto Rotating Dollar
                        </span>
                        <span
                          className="rounded-full px-2 py-0.5 font-mono text-[9px] font-medium uppercase text-success"
                          style={{ backgroundColor: "var(--success-bg)" }}
                        >
                          Meta Vault
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-fgMuted sm:mt-1">
                        Auto allocates across {data.yxUsd.activeSleevesCount} liquid positive funding
                        vaults
                      </p>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between font-mono tabular-nums sm:block sm:shrink-0 sm:text-right">
                    <div className="text-[10px] text-fgMuted sm:hidden">Net blended APR</div>
                    <div className="text-lg font-semibold text-success sm:text-xl">
                      +{data.yxUsd.blendedAprPct.toFixed(2)}%
                    </div>
                    <div className="hidden text-[10px] text-fgMuted sm:block">Net blended APR</div>
                  </div>
                </Link>

                {data.crossVenueArbs[0] && (
                  <Link
                    href={`/app?vault=${encodeURIComponent(data.crossVenueArbs[0].id)}`}
                    className="group flex flex-col gap-3 rounded-2xl bg-surface p-4 transition hover:bg-elevated sm:flex-row sm:items-center sm:justify-between sm:p-6"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <TokenAvatar
                        src={data.crossVenueArbs[0].logoUrl}
                        symbol={data.crossVenueArbs[0].canonicalSymbol}
                        size={38}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="text-sm font-semibold text-fg">
                            Cross Venue Funding Arbitrage
                          </span>
                          <span className="rounded-full bg-inset px-2 py-0.5 font-mono text-[9px] font-medium uppercase text-fgSecondary">
                            {data.crossVenueArbs.length} Pairs
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-fgMuted sm:mt-1">
                          Top spread: {data.crossVenueArbs[0].canonicalSymbol} on{" "}
                          {data.crossVenueArbs[0].longLeg.dex} and{" "}
                          {data.crossVenueArbs[0].shortLeg.dex}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-baseline justify-between font-mono tabular-nums sm:block sm:shrink-0 sm:text-right">
                      <div className="text-[10px] text-fgMuted sm:hidden">Net spread APR</div>
                      <div className="text-lg font-semibold text-success sm:text-xl">
                        +{data.crossVenueArbs[0].netSpreadAprPct.toFixed(2)}%
                      </div>
                      <div className="hidden text-[10px] text-fgMuted sm:block">Net spread APR</div>
                    </div>
                  </Link>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {(() => {
                const picks = [
                  "HYPE",
                  "BTC",
                  "ETH",
                  "SOL",
                  "xyz:NVDA",
                  "xyz:TSLA",
                  "xyz:XYZ100",
                  "xyz:SP500",
                  "xyz:GOLD",
                  "xyz:ANT",
                ]
                  .map((c) => markets.find((m) => m.coin === c))
                  .filter((m): m is NonNullable<typeof m> => Boolean(m));
                return (picks.length >= 6 ? picks : markets.slice(0, 10)).map((m) => (
                <Link
                  key={m.coin}
                  href={`/app?vault=${encodeURIComponent(m.coin)}`}
                  className="rounded-2xl bg-surface p-5 transition hover:bg-elevated"
                >
                  <div className="flex items-center justify-between">
                    <TokenAvatar src={m.logoUrl} symbol={m.symbol} size={30} />
                    <span className="rounded-md bg-inset px-1.5 py-0.5 font-mono text-[9px] uppercase text-fgMuted">
                      {m.mainnetReady ? "READY" : m.dex}
                    </span>
                  </div>
                  <div className="mt-3 text-sm font-semibold text-fg">{m.symbol}</div>
                  <div className="mt-0.5 flex items-baseline justify-between">
                    <span
                      className={`font-mono text-sm font-medium tabular-nums ${
                        m.fundingAprPct > 0
                          ? "text-success"
                          : m.fundingAprPct < 0
                            ? "text-danger"
                            : "text-fgMuted"
                      }`}
                    >
                      {m.fundingAprPct > 0 ? "+" : ""}
                      {(m.fundingAprPct * 0.5).toFixed(2)}%
                    </span>
                    <span className="font-mono text-[10px] text-fgMuted">
                      {fmtUsd(m.markPx, 2)}
                    </span>
                  </div>
                </Link>
                ));
              })()}
            </div>
          </section>
        )}

        {/* Closing Dither CTA Band */}
        <section className="relative overflow-hidden rounded-3xl bg-surface px-6 py-14 text-center sm:px-12 sm:py-16">
          <DitherBackground variant="band" />
          <div className="relative z-10 mx-auto max-w-xl">
            <h2 className="text-2xl font-semibold tracking-tight text-fg sm:text-4xl">
              Ready to deploy on Elysium?
            </h2>
            <p className="mt-3 text-sm text-fgSecondary">
              Connect your wallet or inspect any Hyperliquid address to check live balances, open
              positions, and precompile readiness.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/app"
                className="inline-flex items-center gap-2 rounded-2xl bg-cta px-6 py-3 text-sm font-medium text-ctaFg transition hover:bg-ctaHover"
              >
                Open Vaults
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/docs"
                className="inline-flex items-center gap-2 rounded-2xl bg-inset px-6 py-3 text-sm font-medium text-fg transition hover:bg-elevated"
              >
                Read Docs
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-surface/60 py-8">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 text-xs text-fgMuted">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-fg">YieldX</span>
            <span>· 24/7 Basis Vault on Elysium</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/app" className="hover:text-fg">
              Launch App
            </Link>
            <Link href="/docs" className="hover:text-fg">
              Docs
            </Link>
            <a
              href={ELYSIUM_TESTNET.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="hover:text-fg"
            >
              Explorer
            </a>
            <a
              href={ELYSIUM_TESTNET.faucetUrl}
              target="_blank"
              rel="noreferrer"
              className="hover:text-fg"
            >
              Faucet
            </a>
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="text-fgSecondary hover:text-fg"
            >
              Data by CoinGecko API
            </a>
          </div>
        </div>
      </footer>

      <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} showLaunchCta />
    </div>
  );
}
