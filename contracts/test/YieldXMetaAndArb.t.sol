// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "./TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {YieldXMetaVault} from "../src/YieldXMetaVault.sol";
import {YieldXCrossVenueVault} from "../src/YieldXCrossVenueVault.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

contract YieldXMetaAndArbTest is TestBase {
    MockERC20 internal usdc;
    MockERC20 internal tNvda;
    MockERC20 internal tHype;
    StockSpotAMM internal nvdaAmm;
    StockSpotAMM internal hypeAmm;
    MockEL1Read internal el1Read;
    MockElysiumCoreWriter internal coreWriter;

    YieldXVault internal nvdaVault;
    YieldXVault internal hypeVault;
    YieldXMetaVault internal metaVault;
    YieldXCrossVenueVault internal arbVault;

    address internal alice = address(0xA11CE);
    address internal attacker = address(0xBAD);
    address internal hcAccount = address(0xBEEF);
    address internal registrar = address(0xCAFE);

    uint32 internal constant ASSET_NVDA = 1001;
    uint32 internal constant ASSET_HYPE = 1002;
    uint32 internal constant ASSET_EWY_XYZ = 2001;
    uint32 internal constant ASSET_EWY_IO = 2002;

    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant ONE_STOCK = 1e18;
    uint256 internal constant NVDA_PRICE = 140e8;
    uint256 internal constant HYPE_PRICE = 40e8;
    uint256 internal constant EWY_PRICE = 123_50000000; // $123.50
    string internal constant V4_POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

    function setUp() public {
        vm.warp(1_766_275_200);

        usdc = new MockERC20("USD Coin", "USDC", 6);
        tNvda = new MockERC20("Tokenized NVDA", "tNVDA", 18);
        tHype = new MockERC20("Wrapped HYPE", "WHYPE", 18);
        nvdaAmm = new StockSpotAMM(address(usdc), address(tNvda));
        hypeAmm = new StockSpotAMM(address(usdc), address(tHype));
        el1Read = new MockEL1Read();
        coreWriter = new MockElysiumCoreWriter();

        // Seed deep spot pools
        usdc.mint(address(this), 10_000_000 * ONE_USDC);
        tNvda.mint(address(this), 50_000 * ONE_STOCK);
        tHype.mint(address(this), 150_000 * ONE_STOCK);
        usdc.approve(address(nvdaAmm), type(uint256).max);
        tNvda.approve(address(nvdaAmm), type(uint256).max);
        usdc.approve(address(hypeAmm), type(uint256).max);
        tHype.approve(address(hypeAmm), type(uint256).max);
        nvdaAmm.addLiquidity(2_000_000 * ONE_USDC, 14_285 * ONE_STOCK);
        hypeAmm.addLiquidity(2_000_000 * ONE_USDC, 50_000 * ONE_STOCK);

        // Deploy two underlying single-asset vaults
        nvdaVault = new YieldXVault(
            address(usdc),
            address(tNvda),
            address(nvdaAmm),
            address(el1Read),
            address(coreWriter),
            ASSET_NVDA,
            "YieldX NVDA",
            "yxNVDA"
        );
        hypeVault = new YieldXVault(
            address(usdc),
            address(tHype),
            address(hypeAmm),
            address(el1Read),
            address(coreWriter),
            ASSET_HYPE,
            "YieldX HYPE",
            "yxHYPE"
        );

        nvdaVault.bindHyperCoreAccount(hcAccount, registrar);
        hypeVault.bindHyperCoreAccount(hcAccount, registrar);
        vm.deal(address(this), 10 ether);
        nvdaVault.fundCallbackEscrow{value: 0.1 ether}();
        hypeVault.fundCallbackEscrow{value: 0.1 ether}();

        // Baseline snapshots: NVDA +40 bps basis, HYPE +25 bps basis
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_56000000, // +40 bps
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 600_000 * ONE_USDC,
                flowImbalanceBps: 400,
                expectedSlippageBps: 8,
                hcBlockHeight: 88_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_HYPE,
            IEL1Read.MarketSnapshot({
                markPx: 40_10000000, // +25 bps
                oraclePx: HYPE_PRICE,
                spotPx: HYPE_PRICE,
                depthWithin25BpsUsd: 600_000 * ONE_USDC,
                flowImbalanceBps: 400,
                expectedSlippageBps: 8,
                hcBlockHeight: 88_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        nvdaVault.updateCoinGeckoRiskFeed(NVDA_PRICE, 2_000_000 * ONE_USDC, 40, false, V4_POOL_ID);
        hypeVault.updateCoinGeckoRiskFeed(HYPE_PRICE, 2_000_000 * ONE_USDC, 40, false, V4_POOL_ID);

        // Deploy yxUSD Meta-Vault with 60% cap on NVDA and 50% cap on HYPE
        metaVault = new YieldXMetaVault(address(usdc));
        metaVault.addVault(address(nvdaVault), 6000);
        metaVault.addVault(address(hypeVault), 5000);

        // Deploy Cross-HIP-3 Perp-to-Perp Arb Vault (Long xyz:EWY, Short io:EWY)
        arbVault = new YieldXCrossVenueVault(
            address(usdc),
            address(el1Read),
            address(coreWriter),
            ASSET_EWY_XYZ,
            ASSET_EWY_IO,
            "YieldX EWY Arb",
            "yxARB-EWY"
        );
        arbVault.bindHyperCoreAccount(hcAccount, registrar);
        arbVault.fundCallbackEscrow{value: 0.1 ether}();

        // Baseline EWY dual-venue snapshots: xyz -10 bps, io +25 bps -> net 35 bps spread, mark diff ~35 bps
        el1Read.setMarketSnapshot(
            ASSET_EWY_XYZ,
            IEL1Read.MarketSnapshot({
                markPx: 123_37650000, // -10 bps vs oracle
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 400_000 * ONE_USDC,
                flowImbalanceBps: 200,
                expectedSlippageBps: 10,
                hcBlockHeight: 88_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_EWY_IO,
            IEL1Read.MarketSnapshot({
                markPx: 123_80875000, // +25 bps vs oracle
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 200_000 * ONE_USDC, // binding: 25% = $50k
                flowImbalanceBps: 300,
                expectedSlippageBps: 12,
                hcBlockHeight: 88_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        usdc.mint(alice, 500_000 * ONE_USDC);
        usdc.mint(attacker, 500_000 * ONE_USDC);
    }

    // ───────────────────────── Meta-Vault (yxUSD) Tests ─────────────────────────

    function test_MetaVaultDepositAndAutoRotateRespectsCaps() public {
        vm.startPrank(alice);
        usdc.approve(address(metaVault), 100_000 * ONE_USDC);
        uint256 shares = metaVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        assertEq(shares, 100_000 * ONE_USDC, "yxUSD minted 1:1");
        assertEq(metaVault.totalAssets(), 100_000 * ONE_USDC, "meta NAV is $100k");

        (address[] memory targets, uint256[] memory allocs, uint256 totalPlanned) = metaVault.previewAutoAllocation();
        // NVDA has higher basis (+40 bps), capped at 60% = $60k; HYPE (+25 bps) gets remaining $40k
        assertEq(targets[0], address(nvdaVault), "highest basis ranked first");
        assertEq(allocs[0], 60_000 * ONE_USDC, "NVDA capped at 60% weight");
        assertEq(targets[1], address(hypeVault), "second basis ranked second");
        assertEq(allocs[1], 40_000 * ONE_USDC, "HYPE fills remaining $40k");
        assertEq(totalPlanned, 100_000 * ONE_USDC, "full idle deployed");

        (uint256 pulled, uint256 deployed) = metaVault.autoRotate();
        assertEq(pulled, 0, "no pull needed initially");
        assertEq(deployed, 100_000 * ONE_USDC, "deployed across both vaults");
        assertEq(nvdaVault.balanceOf(address(metaVault)), 60_000 * ONE_USDC, "meta holds $60k yxNVDA");
        assertEq(hypeVault.balanceOf(address(metaVault)), 40_000 * ONE_USDC, "meta holds $40k yxHYPE");
        assertEq(metaVault.totalAssets(), 100_000 * ONE_USDC, "NAV conserved after rotation");
    }

    function test_MetaVaultRotatesOutOfPausedOrNegativeBasisVault() public {
        vm.startPrank(alice);
        usdc.approve(address(metaVault), 100_000 * ONE_USDC);
        metaVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        metaVault.autoRotate();

        // Pause NVDA vault -> autoRotate should pull $60k idle back out of NVDA and allocate up to HYPE cap ($50k total -> +$10k)
        nvdaVault.pause();
        (uint256 pulled, uint256 deployed) = metaVault.autoRotate();
        assertEq(pulled, 60_000 * ONE_USDC, "pulled $60k from paused NVDA vault");
        assertEq(deployed, 10_000 * ONE_USDC, "topped HYPE up to its 50% ($50k) cap");
        assertEq(metaVault.idleUsdc(), 50_000 * ONE_USDC, "remaining $50k safely parked idle");
        assertEq(metaVault.totalAssets(), 100_000 * ONE_USDC, "total NAV unchanged");

        // Now flip HYPE basis to negative/zero and unpause nothing -> pulls $50k out of HYPE too
        el1Read.setMarketSnapshot(
            ASSET_HYPE,
            IEL1Read.MarketSnapshot({
                markPx: 39_80000000, // negative basis
                oraclePx: HYPE_PRICE,
                spotPx: HYPE_PRICE,
                depthWithin25BpsUsd: 600_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 88_000_099,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        (uint256 pulled2, uint256 deployed2) = metaVault.autoRotate();
        assertEq(pulled2, 50_000 * ONE_USDC, "pulled $50k from negative-basis HYPE vault");
        assertEq(deployed2, 0, "no redeployment into ineligible vaults");
        assertEq(metaVault.idleUsdc(), 100_000 * ONE_USDC, "100% safely idle");
    }

    function test_MetaVaultInflationAttackResistance() public {
        // Attacker deposits 1 wei and donates $100,000 USDC directly
        vm.startPrank(attacker);
        usdc.approve(address(metaVault), 1);
        metaVault.deposit(1, attacker);
        usdc.transfer(address(metaVault), 100_000 * ONE_USDC);
        vm.stopPrank();

        // Victim deposits $50,000 USDC and must still receive substantial shares (no 0-share rounding theft)
        vm.startPrank(alice);
        usdc.approve(address(metaVault), 50_000 * ONE_USDC);
        uint256 aliceShares = metaVault.deposit(50_000 * ONE_USDC, alice);
        vm.stopPrank();

        assertGt(aliceShares, 400_000, "virtual offset blocks inflation rounding to zero");
        uint256 aliceAssets = metaVault.previewRedeem(aliceShares);
        assertGt(aliceAssets, 49_999 * ONE_USDC, "victim retains >99.99% of deposit");
    }

    function test_MetaVaultSeamlessWithdrawPullsFromUnderlying() public {
        vm.startPrank(alice);
        usdc.approve(address(metaVault), 100_000 * ONE_USDC);
        metaVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        metaVault.autoRotate();
        assertEq(metaVault.idleUsdc(), 0, "all capital allocated to underlying vaults");

        uint256 balBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        metaVault.withdraw(75_000 * ONE_USDC, alice, alice);
        assertEq(usdc.balanceOf(alice) - balBefore, 75_000 * ONE_USDC, "pulled $75k seamlessly across vaults");
        assertEq(metaVault.totalAssets(), 25_000 * ONE_USDC, "remaining NAV is $25k");
    }

    // ───────────────────────── Cross-Venue Arb Tests ─────────────────────────

    function test_CrossVenueArbPairedOpenAndDualCallback() public {
        vm.startPrank(alice);
        usdc.approve(address(arbVault), 100_000 * ONE_USDC);
        arbVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        YieldXCrossVenueVault.ArbPlan memory plan = arbVault.previewArbRebalance();
        assertTrue(plan.canExecute, "arb pair should be executable");
        assertEq(plan.effectiveLegUsd, 50_000 * ONE_USDC, "capped by min(50k idle/2, 25% of 200k io depth)");
        assertEq(plan.netBasisSpreadBps, 35, "net spread = +25 - (-10) = 35 bps");

        (uint256 longNonce, uint256 shortNonce) = arbVault.rebalancePair();
        assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.PENDING_PAIR), "pending pair");
        assertEq(arbVault.activePendingIntents(), 2, "two intents tracked");

        coreWriter.deliverCallback(address(arbVault), longNonce, true, 50_000 * ONE_USDC, 123_38000000, 0);
        assertEq(
            uint256(arbVault.arbState()),
            uint256(YieldXCrossVenueVault.ArbState.PENDING_PAIR),
            "still waiting for second leg"
        );

        coreWriter.deliverCallback(address(arbVault), shortNonce, true, 50_000 * ONE_USDC, 123_80000000, 0);
        assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "pair fully hedged");
        assertEq(arbVault.longNotionalUsd(), 50_000 * ONE_USDC, "long leg reconciled");
        assertEq(arbVault.shortNotionalUsd(), 50_000 * ONE_USDC, "short leg reconciled");
    }

    function test_CrossVenueArbOneLegPartialFillAndRetry() public {
        vm.startPrank(alice);
        usdc.approve(address(arbVault), 100_000 * ONE_USDC);
        arbVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        (uint256 longNonce, uint256 shortNonce) = arbVault.rebalancePair();
        // Long fills $50k, short only fills $30k
        coreWriter.deliverCallback(address(arbVault), longNonce, true, 50_000 * ONE_USDC, 123_38000000, 0);
        coreWriter.deliverCallback(address(arbVault), shortNonce, true, 30_000 * ONE_USDC, 123_80000000, 1);

        assertEq(
            uint256(arbVault.arbState()),
            uint256(YieldXCrossVenueVault.ArbState.ONE_LEG_EXPOSED),
            "flagged one leg exposed"
        );

        uint256 retryNonce = arbVault.retryExposedLeg();
        coreWriter.deliverCallback(address(arbVault), retryNonce, true, 20_000 * ONE_USDC, 123_79000000, 0);

        assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "back to hedged");
        assertEq(arbVault.longNotionalUsd(), 50_000 * ONE_USDC, "long $50k");
        assertEq(arbVault.shortNotionalUsd(), 50_000 * ONE_USDC, "short caught up to $50k");
    }

    function test_CrossVenueArbRevertsOnWideVenueSpreadOrStaleEL1() public {
        vm.startPrank(alice);
        usdc.approve(address(arbVault), 100_000 * ONE_USDC);
        arbVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        // Wide mark divergence (io mark jumps +5% above xyz mark)
        el1Read.setMarketSnapshot(
            ASSET_EWY_IO,
            IEL1Read.MarketSnapshot({
                markPx: 129_50000000,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 200_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 88_000_020,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        vm.expectRevert();
        arbVault.rebalancePair();

        // Stale timestamp on long venue
        el1Read.setMarketSnapshot(
            ASSET_EWY_IO,
            IEL1Read.MarketSnapshot({
                markPx: 123_80875000,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 200_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 88_000_021,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_EWY_XYZ,
            IEL1Read.MarketSnapshot({
                markPx: 123_37650000,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 400_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 88_000_001,
                hcTimestamp: uint64(block.timestamp - 30)
            })
        );

        vm.expectRevert(YieldXCrossVenueVault.StalePrecompileData.selector);
        arbVault.rebalancePair();
    }

    function test_CrossVenueArbDualLegAutoDeleverage() public {
        vm.startPrank(alice);
        usdc.approve(address(arbVault), 100_000 * ONE_USDC);
        arbVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        (uint256 lNonce, uint256 sNonce) = arbVault.rebalancePair();
        coreWriter.deliverCallback(address(arbVault), lNonce, true, 50_000 * ONE_USDC, 123_38000000, 0);
        coreWriter.deliverCallback(address(arbVault), sNonce, true, 50_000 * ONE_USDC, 123_80000000, 0);

        // Long leg healthy (35%), short leg margin squeezed (11% < 15%)
        el1Read.setAccountPosition(
            ASSET_EWY_XYZ,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: 405 * 1e8,
                entryPx: 123_38000000,
                marginRatioBps: 3500,
                unrealizedPnlUsd: 4_000 * int256(ONE_USDC),
                hcBlockHeight: 88_000_050,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setAccountPosition(
            ASSET_EWY_IO,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: -405 * 1e8,
                entryPx: 123_80000000,
                marginRatioBps: 1100,
                unrealizedPnlUsd: -4_000 * int256(ONE_USDC),
                hcBlockHeight: 88_000_050,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        (uint256 dLong, uint256 dShort) = arbVault.checkAndDeleverage();
        assertEq(
            uint256(arbVault.arbState()),
            uint256(YieldXCrossVenueVault.ArbState.DELEVERAGING),
            "dual deleverage active"
        );

        coreWriter.deliverCallback(address(arbVault), dLong, true, 25_000 * ONE_USDC, 125_00000000, 0);
        coreWriter.deliverCallback(address(arbVault), dShort, true, 25_000 * ONE_USDC, 125_00000000, 0);

        assertEq(arbVault.longNotionalUsd(), 25_000 * ONE_USDC, "long halved symmetrically");
        assertEq(arbVault.shortNotionalUsd(), 25_000 * ONE_USDC, "short halved symmetrically");
        assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "back to hedged");
    }

    function test_CrossVenueArbCallbackReplayBlocked() public {
        vm.startPrank(alice);
        usdc.approve(address(arbVault), 100_000 * ONE_USDC);
        arbVault.deposit(100_000 * ONE_USDC, alice);
        vm.stopPrank();

        (uint256 lNonce,) = arbVault.rebalancePair();
        coreWriter.deliverCallback(address(arbVault), lNonce, true, 50_000 * ONE_USDC, 123_38000000, 0);

        vm.expectRevert(abi.encodeWithSelector(YieldXCrossVenueVault.DuplicateCallbackNonce.selector, lNonce));
        coreWriter.deliverCallback(address(arbVault), lNonce, true, 50_000 * ONE_USDC, 123_38000000, 0);
    }
}
