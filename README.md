# YieldX — 24/7 Market-Hours-Aware Tokenized-Stock Basis Vault

**YieldX** is an ERC-4626 style delta-neutral basis-trading vault built for the **Elysium Precompiles Hackathon** (Main Track + **CoinGecko Bounty**). It pairs tokenized spot equities on **Elysium** with 1× short **Hyperliquid HIP-3** stock/index perpetual futures (`xyz:NVDA`, `xyz:TSLA`, `xyz:PLTR`, `xyz:COIN`, `xyz:HOOD`, `xyz:XYZ100`, `mkts:USTECH`, `mkts:US500`).

> **Data by CoinGecko API** — Server-side Pro API integration powers spot-leg liquidity capping, realized volatility hurdles, trade tape diagnostics, DEX discovery, and an independent sequencer-divergence circuit breaker.

---

## Architecture

```mermaid
flowchart LR
    U[Depositor / Trader] -->|USDC -> yxUSDC| V[YieldXVault.sol<br/>ERC-4626 on Elysium]
    V -->|Leg 1: Spot Stock| AMM[StockSpotAMM<br/>Elysium DEX]
    V -->|Sync read ~70ms| EL1[IEL1Read Adapter<br/>EL1Read Precompile]
    V -->|Leg 2: Async Short Intent| CW[IElysiumCoreWriter Adapter<br/>Trade-Only API Agent]
    CW -->|~100ms order + callback| HC[HyperCore HIP-3<br/>xyz & mkts Perps]
    CG[CoinGecko Pro API<br/>Server-Only Keeper] -->|Liquidity, Vol, Ref Price| V
    HL[Hyperliquid Public Info API] -->|Live Scanner & L2 Book| WEB[Next.js Quantitative Terminal]
    CG --> WEB
```

### Core On-Chain Guarantees (`contracts/src/YieldXVault.sol`)
1. **Freshness Bound (`EL1Read`)** — Enforces HyperCore block height > 0 and `block.timestamp - hcTimestamp <= 5s`; reverts `StalePrecompileData()`.
2. **Sequencer-Divergence Circuit Breaker (`CoinGecko API`)** — Cross-checks sequencer-attested `EL1Read.oraclePx` against CoinGecko `/simple/price` reference price; reverts `SequencerPriceDivergence` if drift exceeds `150 bps`.
3. **Dual Liquidity Caps** — Effective leg size is `min(idleUsdc / 2, 5% × CoinGecko Elysium pool liquidity, 25% × EL1Read HyperCore ±25bps depth)`, further scaled down `25%` on adverse toxic flow imbalance (`< -4000 bps`).
4. **Market-Hours & Volatility Hurdle** — Raises the minimum required basis hurdle during after-hours/weekend 24/7 sessions and high 1h realized volatility from CoinGecko `/ohlcv/hour`.
5. **Async-Safe Hedging & Idempotent Callbacks (`ElysiumCoreWriter`)** — Tracks `IDLE → PENDING_HEDGE → HEDGED / PARTIAL_UNHEDGED / DELEVERAGING`, requires prefunded `HYPE` callback gas escrow, and rejects replayed nonces with `DuplicateCallbackNonce`.
6. **100ms Margin Guard (`checkAndDeleverage`)** — Reads live HyperCore `AccountPosition.marginRatioBps` and auto-deleverages a depth-capped slice if margin drops below `15%`.

---

## CoinGecko Pro API → Vault Decision Audit Table

| Endpoint | Feature / Decision Powered |
| --- | --- |
| `GET /onchain/networks/elysium/pools?page=1&include=dex,base_token,quote_token` | Computes the **5% Spot-Leg Liquidity Cap** across live Elysium pools (treats 66-char Uniswap v4 Pool IDs as opaque strings). |
| `GET /onchain/networks/elysium/dexes` | Discovers all indexed Elysium DEX venues (Uniswap v2/v3/v4, Aero, Ramses, Montra) without dropping Montra pools (`is_honeypot: "unknown"`). |
| `GET /onchain/networks/elysium/pools/{poolId}/ohlcv/hour?aggregate=1&limit=24` | Computes 1h/24h realized volatility to dynamically adjust the vault's minimum basis entry hurdle. |
| `GET /onchain/networks/elysium/pools/{poolId}/trades` | Feeds live buy/sell ratio & Elysium trade tape diagnostics. |
| `GET /simple/price?ids=hyperliquid,kinetiq-wrapped-hype,usd-coin&vs_currencies=usd` | Independent reference price powering the **Sequencer-Divergence Circuit Breaker**. |

> **Key Hygiene:** `COINGECKO_API_KEY` is read strictly server-side from `web/.env.local`. Never prefix with `NEXT_PUBLIC_` or commit `.env.local`.

---

## Adapter Swap Checklist (When `/docs/el1read` Ships)

`YieldXVault` talks exclusively to `IEL1Read` and `IElysiumCoreWriter` and exposes `setAdapters(address _el1Read, address _coreWriter)`:
1. Implement thin wrapper contracts matching `contracts/src/interfaces/IEL1Read.sol` and `contracts/src/interfaces/IElysiumCoreWriter.sol` pointing at the official precompile/predeploy addresses published in `/docs/el1read`.
2. Call `vault.setAdapters(newEl1ReadAdapter, newCoreWriterAdapter)` (owner-only).
3. Bind your production HyperCore account & authorize a trade-only API agent via `bindHyperCoreAccount`.

---

## Quick Start

### 1. Smart Contracts & Foundry Tests
```powershell
cd contracts
forge build
forge test -vvv
```
Expected result: **59/59 tests passing** across 8 suites (including exploit tests, stateless fuzzing, and multi-actor stateful invariants).

To deploy to Elysium Testnet (Chain ID `99801`):
```powershell
$env:PRIVATE_KEY="0x..."
forge script script/DeployYieldX.s.sol:DeployYieldX --rpc-url elysium_testnet --broadcast
```

### 2. Web App (Live Scanner, 1-Click Vault & Proof Lab)
```powershell
cd web
cp .env.example .env.local   # add your COINGECKO_API_KEY (Pro API)
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

- **Tab 1 — 24/7 Basis Scanner:** Live Hyperliquid HIP-3 equity perps + 20-level L2 book metrics + live CoinGecko Elysium pool liquidity, 24h OHLCV volatility sparkline, and recent trade tape.
- **Tab 2 — 1-Click Basis Vault:** Interactive ERC-4626 `USDC → yxUSDC` deposit & rebalance simulator with live dual-cap breakdown, async hedge state machine (`IDLE → INTENT_EMITTED → HYPERCORE_FILL → CALLBACK_RECONCILED`), and duplicate-nonce replay test.
- **Tab 3 — Precompile & CG Proof Lab:** 5 one-click presets matching the Foundry tests, manual sliders, dual-cap waterfall chart, safety matrix, and live CoinGecko endpoint telemetry audit table.

---

## Deploy to Cloudflare Workers

Configured with `@opennextjs/cloudflare` (`web/open-next.config.ts` and `web/wrangler.jsonc`):

### Via Cloudflare Dashboard (Git Integration)
1. Go to **Workers & Pages → Create → Import a repository** and select `aimaneth/yieldx` (`main`).
2. Configure:
   - **Root directory:** `web`
   - **Build command:** `npm run cf:build`
   - **Deploy command:** `npx wrangler deploy`
3. Under **Variables and Secrets**, add an **encrypted Secret**:
   - `COINGECKO_API_KEY` = your CoinGecko Pro API key

### Via CLI
```powershell
cd web
npx wrangler login
npx wrangler secret put COINGECKO_API_KEY
npm run cf:deploy
```

---

## Networks & Links
- **Elysium Testnet:** Chain ID `99801` (`0x185d9`) · RPC `https://testnet-rpc.elysium.kinetiq.xyz` · Explorer `https://elysium.kinetiq.xyz/testnet-explorer` · Faucet `https://elysium.kinetiq.xyz/testnet-faucet`
- **Elysium Mainnet:** Chain ID `99901` · RPC `https://rpc.elysium.kinetiq.xyz` · Explorer `https://elysium.kinetiq.xyz/explorer`

### Deployed Contracts (Elysium Testnet `99801`)

| Contract | Address | Role |
| --- | --- | --- |
| **`YieldXMetaVault` (`yxUSD`)** | [`0x978f7250159d5bd02338ade6103a64dfd0cc6fe0`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x978f7250159d5bd02338ade6103a64dfd0cc6fe0) | Auto-rotating meta-vault dollar (ERC-4626) |
| **`YieldXCrossVenueVault` (`yxARB`)** | [`0x034699b9f2154f9938677c7c20afb570672c043a`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x034699b9f2154f9938677c7c20afb570672c043a) | Cross-HIP-3 perp-to-perp arb vault |
| **`YieldXVault` (`yxUSDC`)** | [`0x6fb196b9824c12009029e5a7437891188208bbb1`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x6fb196b9824c12009029e5a7437891188208bbb1) | ERC-4626 NVDA delta-neutral basis vault |
| **`YieldXVaultFactory`** | [`0xea1d4f3c2efaf4ee2c84904b20040d9a37acd645`](https://elysium.kinetiq.xyz/testnet-explorer/address/0xea1d4f3c2efaf4ee2c84904b20040d9a37acd645) | Vault registry & factory |
| **`MockERC20` (`USDC`)** | [`0x011ed327f1b089f7b97f6bcbaacede627b05618c`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x011ed327f1b089f7b97f6bcbaacede627b05618c) | Testnet USDC (6 decimals, faucet enabled) |
| **`MockERC20` (`tNVDA`)** | [`0x0819103867dd0c037694c0ad8f19195e76b2463c`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x0819103867dd0c037694c0ad8f19195e76b2463c) | Tokenized NVDA spot asset (18 decimals) |
| **`StockSpotAMM`** | [`0x3a95ba0626d4a7df9ed304c8bdb925142ae29c1e`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x3a95ba0626d4a7df9ed304c8bdb925142ae29c1e) | Seeded $1M USDC / tNVDA spot pool |
| **`MockEL1Read`** | [`0xfbed09e5e84670646e86821cec1bff320aa55792`](https://elysium.kinetiq.xyz/testnet-explorer/address/0xfbed09e5e84670646e86821cec1bff320aa55792) | `IEL1Read` precompile adapter |
| **`MockElysiumCoreWriter`** | [`0x244f37de0e7f352a26b3614b7830dc50714d9f8b`](https://elysium.kinetiq.xyz/testnet-explorer/address/0x244f37de0e7f352a26b3614b7830dc50714d9f8b) | `IElysiumCoreWriter` async intent adapter |
