// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "./TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

contract YieldXVaultTest is TestBase {
    MockERC20 internal usdc;
    MockERC20 internal tNvda;
    StockSpotAMM internal spotAmm;
    MockEL1Read internal el1Read;
    MockElysiumCoreWriter internal coreWriter;
    YieldXVault internal vault;

    address internal alice = address(0xA11CE);
    address internal hcAccount = address(0xBEEF);
    address internal registrar = address(0xCAFE);

    uint32 internal constant ASSET_NVDA = 1001;
    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant ONE_STOCK = 1e18;
    uint256 internal constant NVDA_PRICE = 140e8; // $140.00
    string internal constant V4_POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

    function setUp() public {
        vm.warp(1_766_275_200); // Dec 2026 baseline

        usdc = new MockERC20("USD Coin", "USDC", 6);
        tNvda = new MockERC20("Tokenized NVDA", "tNVDA", 18);
        spotAmm = new StockSpotAMM(address(usdc), address(tNvda));
        el1Read = new MockEL1Read();
        coreWriter = new MockElysiumCoreWriter();

        vault = new YieldXVault(
            address(usdc),
            address(tNvda),
            address(spotAmm),
            address(el1Read),
            address(coreWriter),
            ASSET_NVDA,
            "YieldX NVDA Vault",
            "yxUSDC"
        );

        // Seed deep spot pool: $2,000,000 USDC + equivalent tNVDA at $140
        usdc.mint(address(this), 2_000_000 * ONE_USDC);
        tNvda.mint(address(this), 14_285 * ONE_STOCK);
        usdc.approve(address(spotAmm), type(uint256).max);
        tNvda.approve(address(spotAmm), type(uint256).max);
        spotAmm.addLiquidity(2_000_000 * ONE_USDC, 14_285 * ONE_STOCK);

        // Bind HyperCore account & prefund HYPE callback gas escrow
        vault.bindHyperCoreAccount(hcAccount, registrar);
        vm.deal(address(this), 10 ether);
        vault.fundCallbackEscrow{value: 0.1 ether}();

        // Mint Alice $100,000 USDC
        usdc.mint(alice, 100_000 * ONE_USDC);

        // Baseline healthy EL1Read snapshot (30 bps positive basis, deep book)
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000, // +30 bps over oracle
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 500,
                expectedSlippageBps: 8,
                hcBlockHeight: 88_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        // Baseline healthy CoinGecko risk feed (Uniswap v4 66-char opaque pool ID)
        vault.updateCoinGeckoRiskFeed(NVDA_PRICE, 2_000_000 * ONE_USDC, 60, false, V4_POOL_ID);
    }

    function _depositAlice(uint256 amount) internal {
        vm.prank(alice);
        usdc.approve(address(vault), amount);
        vm.prank(alice);
        vault.deposit(amount, alice);
    }

    function test_NormalMarketFullRebalanceAndCallback() public {
        _depositAlice(100_000 * ONE_USDC);
        assertEq(vault.balanceOf(alice), 100_000 * ONE_USDC, "shares minted 1:1");

        YieldXVault.RebalancePlan memory plan = vault.previewRebalance();
        assertTrue(plan.canExecute, "normal market should execute");
        assertEq(plan.effectiveLegUsd, 50_000 * ONE_USDC, "deploy half idle capital");
        assertEq(plan.bindingConstraint, "AVAILABLE_CAPITAL", "binding constraint should be capital");

        uint256 nonce = vault.rebalance();
        assertEq(nonce, 1, "first nonce is 1");
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.PENDING_HEDGE), "state pending");
        assertEq(vault.unhedgedDeltaUsd(), 50_000 * ONE_USDC, "delta pending until callback");

        coreWriter.deliverCallback(address(vault), nonce, true, 50_000 * ONE_USDC, 140_40000000, 0);
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.HEDGED), "state hedged");
        assertEq(vault.shortPerpNotionalUsd(), 50_000 * ONE_USDC, "short notional reconciled");
        assertEq(vault.unhedgedDeltaUsd(), 0, "net delta zeroed");
    }

    function test_ThinHyperCoreBookShrinksHedgeSize() public {
        _depositAlice(100_000 * ONE_USDC);

        // HyperCore ±25bps depth collapses to $60,000 -> 25% cap = $15,000
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 60_000 * ONE_USDC,
                flowImbalanceBps: 200,
                expectedSlippageBps: 22,
                hcBlockHeight: 88_000_002,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        YieldXVault.RebalancePlan memory plan = vault.previewRebalance();
        assertEq(plan.hcDepthCapUsd, 15_000 * ONE_USDC, "HC cap = 25% of $60k");
        assertEq(plan.effectiveLegUsd, 15_000 * ONE_USDC, "effective leg shrunk by EL1Read");
        assertEq(plan.bindingConstraint, "EL1READ_HYPERCORE_DEPTH", "EL1Read is binding");

        vault.rebalance();
        assertEq(vault.spotNotionalUsd(), 15_000 * ONE_USDC, "spot leg shrunk to match HC depth");
    }

    function test_ThinElysiumSpotPoolCapsSpotLeg() public {
        _depositAlice(100_000 * ONE_USDC);

        // CoinGecko reports Elysium spot pool liquidity dropped to $200,000 -> 5% cap = $10,000
        vault.updateCoinGeckoRiskFeed(NVDA_PRICE, 200_000 * ONE_USDC, 80, false, V4_POOL_ID);

        YieldXVault.RebalancePlan memory plan = vault.previewRebalance();
        assertEq(plan.cgSpotCapUsd, 10_000 * ONE_USDC, "CG cap = 5% of $200k");
        assertEq(plan.effectiveLegUsd, 10_000 * ONE_USDC, "effective leg capped by CoinGecko");
        assertEq(plan.bindingConstraint, "COINGECKO_SPOT_LIQUIDITY", "CoinGecko is binding");

        vault.rebalance();
        assertEq(vault.spotNotionalUsd(), 10_000 * ONE_USDC, "spot leg capped at $10k");
    }

    function test_StaleEL1ReadRevertsSafely() public {
        _depositAlice(50_000 * ONE_USDC);

        // HyperCore timestamp lags 20s (> 5s maxFreshnessAgeSec)
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 5,
                hcBlockHeight: 87_999_900,
                hcTimestamp: uint64(block.timestamp - 20)
            })
        );

        vm.expectRevert(YieldXVault.StalePrecompileData.selector);
        vault.rebalance();
    }

    function test_CoinGeckoDivergenceCircuitBreakerHaltsRebalance() public {
        _depositAlice(50_000 * ONE_USDC);

        // Sequencer-attested EL1Read reports $145.00 (+3.57% away from CoinGecko $140.00 refPrice)
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 145_50000000,
                oraclePx: 145_00000000,
                spotPx: 145_00000000,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 5,
                hcBlockHeight: 88_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        vm.expectRevert(abi.encodeWithSelector(YieldXVault.SequencerPriceDivergence.selector, 357, 150));
        vault.rebalance();
    }

    function test_AsyncCallbackIdempotencyAndPartialFill() public {
        _depositAlice(100_000 * ONE_USDC);
        uint256 nonce = vault.rebalance();

        // Only $30k of $50k filled on HyperCore
        coreWriter.deliverCallback(address(vault), nonce, true, 30_000 * ONE_USDC, 140_38000000, 1);
        assertEq(
            uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.PARTIAL_UNHEDGED), "partial unhedged state"
        );
        assertEq(vault.shortPerpNotionalUsd(), 30_000 * ONE_USDC, "partial short recorded");
        assertEq(vault.unhedgedDeltaUsd(), 20_000 * ONE_USDC, "remaining delta tracked");

        // Replaying the exact same nonce must revert DuplicateCallbackNonce
        vm.expectRevert(abi.encodeWithSelector(YieldXVault.DuplicateCallbackNonce.selector, nonce));
        coreWriter.deliverCallback(address(vault), nonce, true, 20_000 * ONE_USDC, 140_38000000, 0);
    }

    function test_WeekendRallyAutoDeleverageGuard() public {
        _depositAlice(100_000 * ONE_USDC);
        uint256 nonce = vault.rebalance();
        coreWriter.deliverCallback(address(vault), nonce, true, 50_000 * ONE_USDC, 140_40000000, 0);
        assertEq(vault.shortPerpNotionalUsd(), 50_000 * ONE_USDC, "initial short open");

        // Weekend equity rally squeezes margin ratio down to 10% (below 15% guard threshold)
        el1Read.setAccountPosition(
            ASSET_NVDA,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: -357 * 1e8,
                entryPx: 140_40000000,
                marginRatioBps: 1000, // 10% < 15%
                unrealizedPnlUsd: -12_000 * int256(ONE_USDC),
                hcBlockHeight: 88_000_050,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        uint256 delevNonce = vault.checkAndDeleverage();
        assertGt(delevNonce, nonce, "deleverage emitted new nonce");
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.DELEVERAGING), "state deleveraging");

        coreWriter.deliverCallback(address(vault), delevNonce, true, 25_000 * ONE_USDC, 142_00000000, 0);
        assertEq(vault.shortPerpNotionalUsd(), 25_000 * ONE_USDC, "short halved after deleverage");
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.HEDGED), "back to hedged");
    }
}
