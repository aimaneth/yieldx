"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Moon,
  Sun,
  Wallet,
} from "lucide-react";
import { ELYSIUM_MAINNET, ELYSIUM_TESTNET } from "@/lib/elysium";
import { MobileNavDrawer } from "./MobileNavDrawer";
import { useWallet } from "./WalletContext";
import { useTheme } from "./useTheme";
import { YieldXLogo } from "./YieldXLogo";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "yxusd", label: "yxUSD & Strategies" },
  { id: "contracts", label: "Smart Contracts" },
  { id: "security", label: "Security & Audits" },
  { id: "precompiles", label: "Precompile Adapters" },
  { id: "coingecko", label: "CoinGecko Risk Engine" },
  { id: "api", label: "API & Live Feeds" },
  { id: "keeper", label: "Keeper & Deployment" },
  { id: "networks", label: "Networks & Addresses" },
] as const;

function CopyAddressButton({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard?.writeText(address).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${address}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface text-fgMuted transition hover:bg-elevated hover:text-fg"
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

const TESTNET_CONTRACTS = [
  [
    "YieldXMetaVault (yxUSD)",
    "0x978f7250159d5bd02338ade6103a64dfd0cc6fe0",
    "Auto-rotating meta-vault dollar (ERC-4626)",
  ],
  [
    "YieldXCrossVenueVault (yxARB)",
    "0x034699b9f2154f9938677c7c20afb570672c043a",
    "Cross-HIP-3 perp-to-perp arb vault",
  ],
  [
    "YieldXVault (yxUSDC)",
    "0x6fb196b9824c12009029e5a7437891188208bbb1",
    "ERC-4626 NVDA delta-neutral basis vault",
  ],
  [
    "YieldXVaultFactory",
    "0xea1d4f3c2efaf4ee2c84904b20040d9a37acd645",
    "Vault registry & factory",
  ],
  [
    "MockERC20 (USDC)",
    "0x011ed327f1b089f7b97f6bcbaacede627b05618c",
    "Testnet USDC (6 decimals, faucet enabled)",
  ],
  [
    "MockERC20 (tNVDA)",
    "0x0819103867dd0c037694c0ad8f19195e76b2463c",
    "Tokenized NVDA spot asset (18 decimals)",
  ],
  [
    "StockSpotAMM",
    "0x3a95ba0626d4a7df9ed304c8bdb925142ae29c1e",
    "Seeded $1M USDC / tNVDA spot pool",
  ],
  [
    "MockEL1Read",
    "0xfbed09e5e84670646e86821cec1bff320aa55792",
    "IEL1Read precompile adapter",
  ],
  [
    "MockElysiumCoreWriter",
    "0x244f37de0e7f352a26b3614b7830dc50714d9f8b",
    "IElysiumCoreWriter async intent adapter",
  ],
] as const;

function CodeBlock({ code, lang = "bash" }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-code">
      <div className="flex items-center justify-between px-4 py-2.5 text-[10px] font-mono uppercase tracking-wider text-fgMuted">
        <span>{lang}</span>
        <button
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-2.5 py-1 text-[10px] font-sans font-medium normal-case tracking-normal text-fgSecondary transition hover:bg-elevated hover:text-fg"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-success" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 pb-4 font-mono text-[11px] leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const EL1READ_CODE = `interface IEL1Read {
    struct MarketSnapshot {
        uint256 markPx;              // 1e8 USD
        uint256 oraclePx;            // 1e8 USD
        uint256 spotPx;              // 1e8 USD
        uint256 depthWithin25BpsUsd; // 1e6 USDC
        int256  flowImbalanceBps;    // -10_000..+10_000
        uint256 expectedSlippageBps;
        uint64  hcBlockHeight;       // attested HyperCore block
        uint64  hcTimestamp;         // unix seconds
    }

    struct AccountPosition {
        int256  sizeContracts;       // negative = short
        uint256 entryPx;             // 1e8 USD
        uint256 marginRatioBps;      // 10_000 = 100%
        int256  unrealizedPnlUsd;    // 1e6 USDC
        uint64  hcBlockHeight;
        uint64  hcTimestamp;
    }

    function getMarketSnapshot(uint32 assetId) external view returns (MarketSnapshot memory);
    function getAccountPosition(uint32 assetId, address account) external view returns (AccountPosition memory);
}`;

const COREWRITER_CODE = `interface IElysiumCoreWriter {
    struct OrderIntent {
        uint32  assetId;
        bool    isBuy;
        bool    reduceOnly;
        uint256 notionalUsd;         // 1e6 USDC
        uint256 limitPx;             // 1e8 USD
        uint256 maxSlippageBps;
    }

    function bindAccount(address hyperCoreAccount, address registrar) external;
    function depositCallbackGasEscrow() external payable;
    function emitOrderIntent(OrderIntent calldata intent) external returns (uint256 nonce);
    function callbackGasEscrow(address dapp) external view returns (uint256);
}

interface IHyperCoreCallback {
    function onHyperCoreOrderResult(
        uint256 nonce,
        bool    filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8   statusCode
    ) external;
}`;

const SWAP_CODE = `// When Elysium publishes /docs/el1read in the ArbOS upgrade:
vault.setAdapters(officialEL1ReadAdapter, officialCoreWriterAdapter);`;

const DEPLOY_CODE = `# 1. Run unit, exploit, fuzz & stateful invariant suite (59/59 passing)
cd contracts
forge test -vv --fuzz-runs 512

# 2. Add PRIVATE_KEY=0x... to contracts/.env (gitignored), then deploy to Elysium Testnet (99801)
.\\deploy-testnet.ps1

# 3. Run the autonomous keeper in dry-run mode (no key needed)
cd ..
node keeper/keeper.mjs --coin HYPE --dry-run

# 4. Run the keeper live against your deployed vault
$env:KEEPER_PRIVATE_KEY="0xYOUR_KEEPER_KEY"
node keeper/keeper.mjs --coin HYPE --live`;

const CURL_CODE = `# Live HIP-3 & HYPE markets + CoinGecko Elysium pools + yxUSD & arb engine
curl http://localhost:3000/api/markets

# Live 20-level HyperCore L2 orderbook depth & slippage for any market
curl "http://localhost:3000/api/l2?coin=HYPE"

# Real Hyperliquid historical funding backtest (500 hrs)
curl "http://localhost:3000/api/backtest?coin=HYPE&deposit=50000&days=21"

# Live Elysium Testnet/Mainnet + HyperCore account state
curl "http://localhost:3000/api/account?address=0x0000000000000000000000000000000000000001"

# Evaluate on-chain vault decision engine
curl -X POST http://localhost:3000/api/simulate \\
  -H "Content-Type: application/json" \\
  -d '{"ticker":"xyz:NVDA","depositUsd":100000,"hcDepth25BpsUsd":60000}'`;

export function DocsPage() {
  const { theme, toggleTheme } = useTheme();
  const { address, isVerified, openModal } = useWallet();
  const [activeId, setActiveId] = useState<string>("overview");

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id);
          }
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0.05 }
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) obs.observe(el);
    }
    return () => obs.disconnect();
  }, []);

  return (
    <div className="min-h-screen overflow-x-clip bg-canvas text-fg">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-3 px-5">
          <div className="flex items-center gap-2.5">
            <MobileNavDrawer activePath="/docs" buttonClassName="sm:hidden" />
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cta text-ctaFg">
                <YieldXLogo className="h-5 w-5" />
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-fg">YieldX</span>
            </Link>
            <span className="rounded-md bg-surface px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fgMuted">
              Docs
            </span>
          </div>

          <div className="flex items-center gap-2">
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
              Vaults
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-5 sm:py-12">
        {/* Mobile Jump Pills */}
        <div className="mb-6 flex gap-2 overflow-x-auto no-scrollbar pb-1 lg:hidden">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                activeId === s.id ? "bg-cta text-ctaFg" : "bg-surface text-fgSecondary"
              }`}
            >
              {s.label}
            </a>
          ))}
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-12">
          {/* Left Sticky Sidebar TOC */}
          <aside className="hidden lg:sticky lg:top-24 lg:col-span-3 lg:block">
            <div className="rounded-2xl bg-surface p-4">
              <div className="mb-3 px-3 text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                Documentation
              </div>
              <nav className="space-y-1">
                {SECTIONS.map((s) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className={`block rounded-xl px-3 py-2 text-xs font-medium transition ${
                      activeId === s.id
                        ? "bg-cta text-ctaFg"
                        : "text-fgSecondary hover:bg-inset hover:text-fg"
                    }`}
                  >
                    {s.label}
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          {/* Right Documentation Content */}
          <article className="min-w-0 space-y-6 lg:col-span-9">
            {/* Title Block */}
            <div className="rounded-2xl bg-surface p-4 sm:p-8">
              <span className="rounded-md bg-inset px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-fgSecondary">
                Developer Reference · v1.0
              </span>
              <h1 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
                YieldX Technical Documentation
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-fgSecondary">
                Complete architecture, smart contract specifications, precompile adapter interfaces,
                CoinGecko Pro risk rules, REST API endpoints, and Elysium deployment instructions.
              </p>
            </div>

            {/* 1. Overview */}
            <section id="overview" className="scroll-mt-24 space-y-4 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">Overview &amp; Architecture</h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                YieldX is a delta neutral ERC 4626 basis vault built on Elysium (100 ms blocks,
                native HYPE gas). Depositors provide <code className="font-mono text-fg">USDC</code>{" "}
                and receive auto compounding receipt shares (e.g.{" "}
                <code className="font-mono text-fg">yxHYPE</code>,{" "}
                <code className="font-mono text-fg">yxNVDA</code>). Capital splits across two
                offsetting legs:
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-inset p-4">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Leg 01 · Spot</div>
                  <div className="mt-1.5 text-sm font-medium text-fg">Elysium DEX</div>
                  <p className="mt-1 text-xs text-fgSecondary">
                    Buys WHYPE or tokenized stock sized by CoinGecko pool reserves.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Leg 02 · Perp</div>
                  <div className="mt-1.5 text-sm font-medium text-fg">HyperCore 1× Short</div>
                  <p className="mt-1 text-xs text-fgSecondary">
                    Emits trade only intent via ElysiumCoreWriter with callback escrow.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Yield · Risk</div>
                  <div className="mt-1.5 text-sm font-medium text-fg">Hourly Funding</div>
                  <p className="mt-1 text-xs text-fgSecondary">
                    Paid by leveraged longs; price swings cancel out to $0 delta.
                  </p>
                </div>
              </div>
            </section>

            {/* 1.5 yxUSD & Vault Strategies */}
            <section id="yxusd" className="scroll-mt-24 space-y-5 rounded-2xl bg-surface p-4 sm:p-8">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-semibold tracking-tight text-fg">
                  yxUSD &amp; Vault Strategies
                </h2>
                <span className="rounded-md bg-inset px-2 py-0.5 font-mono text-[10px] font-medium text-fgSecondary">
                  ERC-4626 · Non-Rebasing
                </span>
              </div>

              <p className="text-sm leading-relaxed text-fgSecondary">
                <code className="font-mono text-fg">yxUSD</code> is YieldX&apos;s flagship
                auto-rotating, yield-bearing dollar powered by{" "}
                <code className="font-mono text-fg">YieldXMetaVault.sol</code>. Depositors supply{" "}
                <code className="font-mono text-fg">USDC</code> once and receive non-rebasing{" "}
                <code className="font-mono text-fg">yxUSD</code> receipt shares whose redeemable
                USDC value grows automatically as hourly perpetual funding settles.
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Flagship Meta-Vault</div>
                  <div className="mt-1 font-semibold text-fg">yxUSD Auto-Vault</div>
                  <p className="mt-1.5 leading-relaxed text-fgSecondary">
                    Splits a single USDC deposit across up to 6 category-diverse positive-funding
                    vaults using a water-fill allocator capped at{" "}
                    <code className="font-mono text-fg">≤30%</code> per sleeve.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Single Asset</div>
                  <div className="mt-1 font-semibold text-fg">Basis Vaults (yx*)</div>
                  <p className="mt-1.5 leading-relaxed text-fgSecondary">
                    Pairs 50% Elysium spot exposure (WHYPE or tokenized equities) with a matching 1×
                    short HyperCore perp so directional price moves cancel out.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Zero Spot Pool</div>
                  <div className="mt-1 font-semibold text-fg">Cross-HIP-3 Arb (yxARB-*)</div>
                  <p className="mt-1.5 leading-relaxed text-fgSecondary">
                    Pairs 1× Long + 1× Short perps across distinct HIP-3 venues on parity-verified
                    assets (<code className="font-mono text-fg">≤150 bps</code> mark parity) to
                    harvest the rate gap.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-inset p-4 text-xs leading-relaxed text-fgSecondary">
                <strong className="text-fg">Health-Gated Auto-Rotation:</strong> Before allocating
                or rebalancing, <code className="font-mono text-fg">YieldXMetaVault</code> queries
                every sleeve&apos;s{" "}
                <code className="font-mono text-fg">isHealthyForAllocation()</code> guard
                (enforcing <code className="font-mono text-fg">EL1Read</code> freshness, CoinGecko{" "}
                <code className="font-mono text-fg">≤150 bps</code> sequencer divergence, ±25bps
                book depth, slippage limits, and callback gas escrow). If a market flips negative
                or fails any check, <code className="font-mono text-fg">autoRotate()</code> pulls
                capital out using full <code className="font-mono text-fg">redeem(shares)</code>{" "}
                exits and redeploys into healthy positive-funding sleeves.
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-medium text-fg">Fee Schedule &amp; Break-Even Math</h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    ["Deposit Fee", "0%"],
                    ["Withdraw Fee", "0%"],
                    ["Management Fee", "0%"],
                    ["Performance Fee", "10% yield only"],
                  ].map(([label, val]) => (
                    <div key={label} className="rounded-xl bg-inset p-3">
                      <div className="text-[10px] uppercase tracking-wider text-fgMuted">
                        {label}
                      </div>
                      <div className="mt-1 font-mono text-sm font-medium text-fg">{val}</div>
                    </div>
                  ))}
                </div>
                <p className="text-xs leading-relaxed text-fgMuted">
                  Zero fee is ever charged on principal. Inside the deposit panel,{" "}
                  <strong className="font-medium text-fgSecondary">Est. break-even</strong> divides
                  estimated entry spread and live L2 orderbook slippage on the hedged leg by
                  projected daily funding accrual so depositors see exact recovery time before
                  signing.
                </p>
              </div>
            </section>

            {/* 2. Smart Contracts */}
            <section id="contracts" className="scroll-mt-24 space-y-5 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">Smart Contracts</h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                Zero dependency Solidity <code className="font-mono text-fg">0.8.24</code> contracts
                located under <code className="font-mono text-fg">contracts/src/</code>. Hardened
                with swappable <code className="font-mono text-fg">ISpotRouter</code>,{" "}
                <code className="font-mono text-fg">YieldXVaultFactory</code>, mark-to-market
                live NAV, ERC-4626 virtual share offset anti-inflation math, oracle-anchored spot
                slippage floors, ERC-7540 async redemption queues (
                <code className="font-mono text-fg">requestRedeem</code> /{" "}
                <code className="font-mono text-fg">fulfillRedemptions</code> /{" "}
                <code className="font-mono text-fg">claimRedeem</code>),{" "}
                <code className="font-mono text-fg">retryUnhedgedDelta()</code>,{" "}
                <code className="font-mono text-fg">unwindPosition()</code>, 2-step ownership,
                pause guards, and a 10% performance fee routed to treasury. Verified by 59 unit,
                stateless fuzz (512 runs), exploit-regression, meta-vault, cross-venue arb, and
                multi-actor stateful Foundry invariant tests.
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Single Asset</div>
                  <div className="mt-1 font-mono font-semibold text-fg">YieldXVault.sol</div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-fgSecondary">
                    Mints <code className="font-mono text-fg">yx*</code> shares pairing tokenized
                    spot equity on Elysium with a 1× short HyperCore perp.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Meta Vault</div>
                  <div className="mt-1 font-mono font-semibold text-fg">YieldXMetaVault.sol</div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-fgSecondary">
                    Mints <code className="font-mono text-fg">yxUSD</code>. Auto-rotates USDC across
                    eligible vaults enforcing per-sleeve <code className="font-mono text-fg">maxWeightBps</code>{" "}
                    and dual liquidity caps.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Cross-HIP-3 Arb</div>
                  <div className="mt-1 font-mono font-semibold text-fg">YieldXCrossVenueVault.sol</div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-fgSecondary">
                    Mints <code className="font-mono text-fg">yxARB-*</code>. Pairs 1× Long + 1×
                    Short perps across distinct HIP-3 venues with zero spot pool required.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                      <th className="px-3 py-1.5">Parameter</th>
                      <th className="px-3 py-1.5">Default</th>
                      <th className="px-3 py-1.5">Enforcement / Revert Error</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-[11px]">
                    {[
                      ["maxFreshnessAgeSec", "5 s", "StalePrecompileData()"],
                      ["maxPriceDivergenceBps", "150 bps (1.5%)", "SequencerPriceDivergence(actual, max)"],
                      ["minBasisNormalBps", "10 bps", "BasisBelowThreshold(actual, req)"],
                      ["minBasisWeekendBps", "25 bps", "BasisBelowThreshold(actual, req)"],
                      ["maxSlippageBps", "50 bps", "SlippageTooHigh(actual, max) (HyperCore limit)"],
                      ["maxSpotSlippageBps", "350 bps", "Oracle-anchored AMM swap slippage floor"],
                      ["cgSpotPoolCapBps", "500 bps (5%)", "Caps Leg 1 to 5% of Elysium pool"],
                      ["hcDepthCapBps", "2500 bps (25%)", "Caps Leg 2 to 25% of ±25bps depth"],
                      ["minMarginRatioBps", "1500 bps (15%)", "Triggers checkAndDeleverage()"],
                      ["minCallbackEscrowWei", "0.001 HYPE", "InsufficientCallbackEscrow(cur, req)"],
                    ].map(([p, d, e]) => (
                      <tr key={p} className="bg-row">
                        <td className="rounded-l-xl px-3 py-2.5 text-fg">{p}</td>
                        <td className="px-3 py-2.5 text-fgSecondary">{d}</td>
                        <td className="rounded-r-xl px-3 py-2.5 font-sans text-fgMuted">{e}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl bg-inset p-4 text-xs leading-relaxed text-fgSecondary">
                <strong className="text-fg">Async Callback Idempotency:</strong>{" "}
                <code className="font-mono text-fg">onHyperCoreOrderResult</code> is callable solely
                by <code className="font-mono text-fg">coreWriter</code> and records every settled{" "}
                <code className="font-mono text-fg">nonce</code> in{" "}
                <code className="font-mono text-fg">processedNonces</code>. Any replay reverts{" "}
                <code className="font-mono text-danger">DuplicateCallbackNonce(nonce)</code>.
              </div>
            </section>

            {/* 2.5 Security & Foundry Verification */}
            <section id="security" className="scroll-mt-24 space-y-5 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                Security Architecture &amp; Foundry Verification
              </h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                Every core contract (<code className="font-mono text-fg">YieldXVault</code>,{" "}
                <code className="font-mono text-fg">YieldXMetaVault</code>,{" "}
                <code className="font-mono text-fg">YieldXCrossVenueVault</code>, and{" "}
                <code className="font-mono text-fg">YieldXVaultFactory</code>) is audited and
                stress-tested against adversarial exploit scenarios, stateless fuzzing, and
                multi-actor stateful invariants.
              </p>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {[
                  ["Foundry Suite", "59 / 59 Passing"],
                  ["Stateful Invariants", "768,000 Calls"],
                  ["Fuzz Runs / Property", "512 Runs"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-inset p-3.5 text-center sm:p-4">
                    <div className="text-[10px] uppercase tracking-wider text-fgMuted">{label}</div>
                    <div className="mt-1 font-mono text-xs font-semibold text-fg sm:text-base tabular-nums">
                      {value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                      <th className="px-3 py-1.5">Hardening Guarantee</th>
                      <th className="px-3 py-1.5">Protection Enforced</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [
                        "Reserved Perp Margin Lock",
                        "Tracks reservedPerpMarginUsd() deducted from idleUsdc() while preserved in totalAssets(), preventing withdrawal margin-drain and rebalance leverage loops.",
                      ],
                      [
                        "One-Leg Exposure Guard",
                        "Extends checkAndDeleverage() in YieldXCrossVenueVault to unwind or protect a lone open leg in ONE_LEG_EXPOSED if the paired venue fails to fill.",
                      ],
                      [
                        "Health-Gated Meta-Vault Rotation",
                        "Enforces YieldXVault.isHealthyForAllocation() in preview and execution, and pulls full exits with redeem(shares) to prevent 1-wei ERC-4626 rounding reverts.",
                      ],
                      [
                        "Callback Over-Fill Clamping",
                        "Caps filledNotionalUsd to expected order notional and rejects replayed nonces with DuplicateCallbackNonce.",
                      ],
                      [
                        "In-Flight Adapter Lock",
                        "Blocks setAdapters() while an async intent is active and requires explicit bindHyperCoreAccount() before order emission.",
                      ],
                      [
                        "Safe ERC-20 & Reentrancy Guards",
                        "Uses low-level safe transfer/approve helpers and nonReentrant guards tested against malicious ReentrantERC20 callbacks.",
                      ],
                      [
                        "Virtual Offset & Slippage Floor",
                        "Uses ERC-4626 virtual share offset (1e6) against first-depositor inflation and oracle-anchored spot AMM slippage floors.",
                      ],
                      [
                        "2-Step Ownership Transfer",
                        "All vaults and YieldXVaultFactory enforce two-step transferOwnership + acceptOwnership to prevent accidental lockouts.",
                      ],
                    ].map(([title, desc]) => (
                      <tr key={title} className="bg-row">
                        <td className="rounded-l-xl px-3 py-2.5 font-medium text-fg whitespace-nowrap">
                          {title}
                        </td>
                        <td className="rounded-r-xl px-3 py-2.5 text-fgSecondary leading-relaxed">
                          {desc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 3. Precompile Adapters */}
            <section id="precompiles" className="scroll-mt-24 space-y-5 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                Precompile Adapters (EL1Read &amp; ElysiumCoreWriter)
              </h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                Because Elysium ships <code className="font-mono text-fg">EL1Read</code> and{" "}
                <code className="font-mono text-fg">ElysiumCoreWriter</code> in its upcoming ArbOS
                upgrade, the vault interacts exclusively through clean adapter interfaces. Upgrade in
                one owner transaction once <code className="font-mono text-fg">/docs/el1read</code>{" "}
                publishes.
              </p>

              <CodeBlock code={EL1READ_CODE} lang="solidity · IEL1Read.sol" />
              <CodeBlock code={COREWRITER_CODE} lang="solidity · IElysiumCoreWriter.sol" />
              <CodeBlock code={SWAP_CODE} lang="solidity · adapter swap" />
            </section>

            {/* 4. CoinGecko Risk Engine */}
            <section id="coingecko" className="scroll-mt-24 space-y-4 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                CoinGecko Pro Risk Engine
              </h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                All CoinGecko Pro calls run strictly server side using{" "}
                <code className="font-mono text-fg">COINGECKO_API_KEY</code> (never exposed to the
                browser). Every endpoint drives a load bearing on chain decision:
              </p>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                      <th className="px-3 py-1.5">Endpoint</th>
                      <th className="px-3 py-1.5">Decision Powered</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-[11px]">
                    {[
                      [
                        "GET /onchain/networks/elysium/pools?page=1&include=dex,base_token,quote_token",
                        "Computes the 5% Spot Leg Liquidity Cap and resolves token logos.",
                      ],
                      [
                        "GET /onchain/networks/elysium/dexes",
                        "Discovers all 10 indexed Elysium DEX venues (incl. Uniswap v4, Aero, Ramses, Montra).",
                      ],
                      [
                        "GET /coins/markets?vs_currency=usd&ids=hyperliquid,kinetiq-wrapped-hype,usd-coin",
                        "Independent reference price for the Sequencer Divergence Circuit Breaker + core logos.",
                      ],
                      [
                        "GET /onchain/networks/elysium/pools/{poolId}/ohlcv/hour?aggregate=1&limit=24",
                        "Calculates 1h and 24h realized volatility to dynamically widen the basis hurdle.",
                      ],
                      [
                        "GET /onchain/networks/elysium/pools/{poolId}/trades",
                        "Feeds live Elysium buy/sell flow ratio and recent trade tape.",
                      ],
                    ].map(([ep, desc]) => (
                      <tr key={ep} className="bg-row">
                        <td className="rounded-l-xl px-3 py-2.5 text-fg break-all">{ep}</td>
                        <td className="rounded-r-xl px-3 py-2.5 font-sans text-fgSecondary">
                          {desc}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl bg-inset p-4 text-xs leading-relaxed text-fgSecondary">
                <strong className="text-fg">Elysium API Notes:</strong> Uniswap v4 pool IDs are
                66 character <code className="font-mono text-fg">bytes32</code> hex strings treated
                as opaque IDs. Montra pools return{" "}
                <code className="font-mono text-fg">is_honeypot: &quot;unknown&quot;</code>, so the
                engine never filters with <code className="font-mono text-fg">no_honeypot</code>.
              </div>
            </section>

            {/* 5. API, Edge Caching & Live Feeds */}
            <section id="api" className="scroll-mt-24 space-y-4 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                API, Edge Caching &amp; Live Feeds
              </h2>
              <p className="text-sm text-fgSecondary">
                Next.js App Router endpoints powering live data, L2 orderbooks, backtests, wallet
                verification, and risk simulation.{" "}
                <code className="font-mono text-fg">GET /api/markets</code> also returns computed{" "}
                <code className="font-mono text-fg">yxUsd</code> meta-vault allocations and
                parity-verified <code className="font-mono text-fg">crossVenueArbs</code> pairs
                with zero extra upstream subrequests.
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">First Paint</div>
                  <div className="mt-1 font-medium text-fg">SSR Hydration</div>
                  <p className="mt-1 leading-relaxed text-fgSecondary">
                    <code className="font-mono text-fg">/</code> and{" "}
                    <code className="font-mono text-fg">/app</code> preload initial snapshots on the
                    server (2500ms budget) for zero-skeleton load.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Global Cache</div>
                  <div className="mt-1 font-medium text-fg">Cloudflare Edge SWR</div>
                  <p className="mt-1 leading-relaxed text-fgSecondary">
                    <code className="font-mono text-fg">caches.default</code> + in-memory SWR (
                    <code className="font-mono text-fg">s-maxage=15, swr=60</code>), strictly under
                    the 50-subrequest limit.
                  </p>
                </div>
                <div className="rounded-xl bg-inset p-4 text-xs">
                  <div className="font-mono text-[10px] uppercase text-fgMuted">Streaming</div>
                  <div className="mt-1 font-medium text-fg">Hyperliquid WebSocket</div>
                  <p className="mt-1 leading-relaxed text-fgSecondary">
                    Subscribes directly to <code className="font-mono text-fg">allMids</code> (1Hz
                    batched flush, auto-paused when tab is hidden).
                  </p>
                </div>
              </div>

              <CodeBlock code={CURL_CODE} lang="bash · curl" />
            </section>

            {/* 6. Keeper & Deployment */}
            <section id="keeper" className="scroll-mt-24 space-y-4 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                Autonomous Keeper &amp; Testnet Deployment
              </h2>
              <p className="text-sm leading-relaxed text-fgSecondary">
                The keeper script (<code className="font-mono text-fg">keeper/keeper.mjs</code>)
                combines CoinGecko Pro and Hyperliquid data into live signed risk feed updates. Run
                with <code className="font-mono text-fg">--dry-run</code> first to inspect live
                guard decisions with zero private keys.
              </p>
              <CodeBlock code={DEPLOY_CODE} lang="powershell" />
            </section>

            {/* 7. Networks & Contract Registry */}
            <section id="networks" className="scroll-mt-24 space-y-4 rounded-2xl bg-surface p-4 sm:p-8">
              <h2 className="text-xl font-semibold tracking-tight text-fg">
                Networks &amp; Canonical Addresses
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl bg-inset p-4 text-xs">
                  <div className="font-semibold text-fg">Elysium Testnet (99801)</div>
                  <div className="font-mono text-[11px] text-fgSecondary break-all">
                    {ELYSIUM_TESTNET.rpcUrl}
                  </div>
                  <div className="flex gap-4 pt-1">
                    <a
                      href={ELYSIUM_TESTNET.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-fg hover:underline"
                    >
                      Explorer <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={ELYSIUM_TESTNET.faucetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-fg hover:underline"
                    >
                      Faucet <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl bg-inset p-4 text-xs">
                  <div className="font-semibold text-fg">Elysium Mainnet (99901)</div>
                  <div className="font-mono text-[11px] text-fgSecondary break-all">
                    {ELYSIUM_MAINNET.rpcUrl}
                  </div>
                  <a
                    href={ELYSIUM_MAINNET.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 pt-1 text-fg hover:underline"
                  >
                    Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                      <th className="px-3 py-1.5">Deployed Contracts (Testnet 99801)</th>
                      <th className="px-3 py-1.5">Contract Address</th>
                      <th className="px-3 py-1.5">Role</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-[11px]">
                    {TESTNET_CONTRACTS.map(([name, addr, role]) => (
                      <tr key={addr} className="bg-row">
                        <td className="rounded-l-xl px-3 py-2.5 font-sans font-medium text-fg whitespace-nowrap">
                          {name}
                        </td>
                        <td className="px-3 py-2.5 text-fgSecondary">
                          <div className="flex items-center gap-2">
                            <a
                              href={`${ELYSIUM_TESTNET.explorerUrl}/address/${addr}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 break-all text-fgSecondary transition hover:text-fg hover:underline"
                            >
                              {addr}
                              <ExternalLink className="h-3 w-3 shrink-0 text-fgMuted" />
                            </a>
                            <CopyAddressButton address={addr} />
                          </div>
                        </td>
                        <td className="rounded-r-xl px-3 py-2.5 font-sans text-fgMuted">
                          {role}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-y-1.5 text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-medium uppercase tracking-wider text-fgMuted">
                      <th className="px-3 py-1.5">Token (Mainnet 99901)</th>
                      <th className="px-3 py-1.5">Contract Address</th>
                      <th className="px-3 py-1.5 text-right">Decimals</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-[11px]">
                    {[
                      ["WHYPE", "0xbA876237B0F021A6c6D852d6c26E107997cC5E81", "18"],
                      ["USDC", "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65", "6"],
                      ["KNTQ", "0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0", "18"],
                    ].map(([sym, addr, dec]) => (
                      <tr key={sym} className="bg-row">
                        <td className="rounded-l-xl px-3 py-2.5 font-sans font-medium text-fg">
                          {sym}
                        </td>
                        <td className="px-3 py-2.5 text-fgSecondary break-all">{addr}</td>
                        <td className="rounded-r-xl px-3 py-2.5 text-right text-fgMuted">{dec}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </article>
        </div>
      </main>

      <footer className="py-8 text-center text-[11px] text-fgMuted">
        YieldX ·{" "}
        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noreferrer"
          className="text-fgSecondary hover:text-fg"
        >
          Data by CoinGecko API
        </a>
      </footer>
    </div>
  );
}
