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

contract YieldXMetaAndArbFuzzTest is TestBase {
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
    address internal bob = address(0xB0B);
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
    uint256 internal constant EWY_PRICE = 123_50000000;
    string internal constant POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

    function setUp() public {
        vm.warp(1_766_275_200);

        usdc = new MockERC20("USD Coin", "USDC", 6);
        tNvda = new MockERC20("Tokenized NVDA", "tNVDA", 18);
        tHype = new MockERC20("Wrapped HYPE", "WHYPE", 18);
        nvdaAmm = new StockSpotAMM(address(usdc), address(tNvda));
        hypeAmm = new StockSpotAMM(address(usdc), address(tHype));
        el1Read = new MockEL1Read();
        coreWriter = new MockElysiumCoreWriter();

        nvdaVault = new YieldXVault(
            address(usdc), address(tNvda), address(nvdaAmm), address(el1Read), address(coreWriter), ASSET_NVDA, "NVDA", "yxNVDA"
        );
        hypeVault = new YieldXVault(
            address(usdc), address(tHype), address(hypeAmm), address(el1Read), address(coreWriter), ASSET_HYPE, "HYPE", "yxHYPE"
        );
        arbVault = new YieldXCrossVenueVault(
            address(usdc), address(el1Read), address(coreWriter), ASSET_EWY_XYZ, ASSET_EWY_IO, "EWY Arb", "yxARB-EWY"
        );
        metaVault = new YieldXMetaVault(address(usdc));
        metaVault.addVault(address(nvdaVault), 6000);
        metaVault.addVault(address(hypeVault), 5000);

        nvdaVault.bindHyperCoreAccount(hcAccount, registrar);
        hypeVault.bindHyperCoreAccount(hcAccount, registrar);
        arbVault.bindHyperCoreAccount(hcAccount, registrar);
        vm.deal(address(this), 10 ether);
        nvdaVault.fundCallbackEscrow{value: 0.5 ether}();
        hypeVault.fundCallbackEscrow{value: 0.5 ether}();
        arbVault.fundCallbackEscrow{value: 0.5 ether}();

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_56000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 5_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_HYPE,
            IEL1Read.MarketSnapshot({
                markPx: 40_12000000,
                oraclePx: HYPE_PRICE,
                spotPx: HYPE_PRICE,
                depthWithin25BpsUsd: 5_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_EWY_XYZ,
            IEL1Read.MarketSnapshot({
                markPx: 123_37650000,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 1_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_EWY_IO,
            IEL1Read.MarketSnapshot({
                markPx: 123_80875000,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: 1_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        nvdaVault.updateCoinGeckoRiskFeed(NVDA_PRICE, 20_000_000 * ONE_USDC, 40, false, POOL_ID);
        hypeVault.updateCoinGeckoRiskFeed(HYPE_PRICE, 20_000_000 * ONE_USDC, 40, false, POOL_ID);
    }

    function _bound(uint256 x, uint256 lo, uint256 hi) internal pure returns (uint256) {
        if (x >= lo && x <= hi) return x;
        return lo + (x % (hi - lo + 1));
    }

    // 1. MetaVault multi-user deposit + autoRotate + full exit always conserves solvency across random caps
    function testFuzz_MetaVault_DepositAutoRotateWithdrawSolvency(
        uint256 rawDepA,
        uint256 rawDepB,
        uint256 rawCap1,
        uint256 rawCap2
    ) public {
        uint256 depA = _bound(rawDepA, 1_000 * ONE_USDC, 500_000 * ONE_USDC);
        uint256 depB = _bound(rawDepB, 1_000 * ONE_USDC, 500_000 * ONE_USDC);
        uint256 cap1 = _bound(rawCap1, 500, 10_000);
        uint256 cap2 = _bound(rawCap2, 500, 10_000);

        metaVault.setVaultWeightCap(address(nvdaVault), cap1);
        metaVault.setVaultWeightCap(address(hypeVault), cap2);

        usdc.mint(alice, depA);
        vm.startPrank(alice);
        usdc.approve(address(metaVault), depA);
        metaVault.deposit(depA, alice);
        vm.stopPrank();

        usdc.mint(bob, depB);
        vm.startPrank(bob);
        usdc.approve(address(metaVault), depB);
        metaVault.deposit(depB, bob);
        vm.stopPrank();

        metaVault.autoRotate();

        uint256 nav = metaVault.totalAssets();
        assertEq(nav, depA + depB, "NAV conserved exactly after autoRotate");
        uint256 nvdaVal = nvdaVault.convertToAssets(nvdaVault.balanceOf(address(metaVault)));
        uint256 hypeVal = hypeVault.convertToAssets(hypeVault.balanceOf(address(metaVault)));
        assertTrue(nvdaVal <= (nav * cap1) / 10_000 + 1, "NVDA respects fuzzed cap");
        assertTrue(hypeVal <= (nav * cap2) / 10_000 + 1, "HYPE respects fuzzed cap");

        uint256 balA = metaVault.balanceOf(alice);
        vm.prank(alice);
        uint256 gotA = metaVault.redeem(balA, alice, alice);
        uint256 balB = metaVault.balanceOf(bob);
        vm.prank(bob);
        uint256 gotB = metaVault.redeem(balB, bob, bob);
        assertEq(gotA + gotB, depA + depB, "exact full redemption solvency");
    }

    // 2. MetaVault virtual offset blocks donation attacks for ANY donation & deposit size
    function testFuzz_MetaVault_DonationCannotStealVictim(uint256 rawDonation, uint256 rawVictim) public {
        uint256 donation = _bound(rawDonation, 1 * ONE_USDC, 2_000_000 * ONE_USDC);
        uint256 victimDep = _bound(rawVictim, 1_000 * ONE_USDC, 2_000_000 * ONE_USDC);

        usdc.mint(attacker, 1 + donation);
        vm.startPrank(attacker);
        usdc.approve(address(metaVault), 1);
        metaVault.deposit(1, attacker);
        usdc.transfer(address(metaVault), donation);
        vm.stopPrank();

        usdc.mint(alice, victimDep);
        vm.startPrank(alice);
        usdc.approve(address(metaVault), victimDep);
        uint256 shares = metaVault.deposit(victimDep, alice);
        vm.stopPrank();

        assertGt(shares, 0, "victim always receives shares");
        uint256 recoverable = metaVault.previewRedeem(shares);
        // Victim must never lose more than tiny rounding dust (< 10 USDC even at extreme $2M donations)
        assertTrue(recoverable + 10 * ONE_USDC >= victimDep, "victim protected against donation attack");
    }

    // 3. CrossVenueArb enforces dual depth cap AND mark-price parity boundary
    function testFuzz_CrossVenueArb_DualDepthCapAndSpreadBoundary(
        uint256 rawDep,
        uint256 rawLongDepth,
        uint256 rawShortDepth,
        uint256 rawMarkDiffBps
    ) public {
        uint256 dep = _bound(rawDep, 10_000 * ONE_USDC, 2_000_000 * ONE_USDC);
        uint256 lDepth = _bound(rawLongDepth, 20_000 * ONE_USDC, 2_000_000 * ONE_USDC);
        uint256 sDepth = _bound(rawShortDepth, 20_000 * ONE_USDC, 2_000_000 * ONE_USDC);
        uint256 markDiffBps = _bound(rawMarkDiffBps, 0, 300);

        uint256 shortMark = (EWY_PRICE * (10_000 + markDiffBps)) / 10_000;
        el1Read.setMarketSnapshot(
            ASSET_EWY_XYZ,
            IEL1Read.MarketSnapshot({
                markPx: EWY_PRICE,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: lDepth,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 90_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        el1Read.setMarketSnapshot(
            ASSET_EWY_IO,
            IEL1Read.MarketSnapshot({
                markPx: shortMark,
                oraclePx: EWY_PRICE,
                spotPx: EWY_PRICE,
                depthWithin25BpsUsd: sDepth,
                flowImbalanceBps: 0,
                expectedSlippageBps: 10,
                hcBlockHeight: 90_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        usdc.mint(alice, dep);
        vm.startPrank(alice);
        usdc.approve(address(arbVault), dep);
        arbVault.deposit(dep, alice);
        vm.stopPrank();

        YieldXCrossVenueVault.ArbPlan memory plan = arbVault.previewArbRebalance();
        uint256 minDepth = lDepth < sDepth ? lDepth : sDepth;
        assertTrue(plan.effectiveLegUsd <= dep / 2, "never exceeds 50% idle split");
        assertTrue(plan.effectiveLegUsd <= (minDepth * 2500) / 10_000, "never exceeds 25% min depth cap");

        if (plan.venueMarkSpreadBps > 150) {
            vm.expectRevert();
            arbVault.rebalancePair();
        } else if (plan.netBasisSpreadBps < 15) {
            vm.expectRevert();
            arbVault.rebalancePair();
        } else {
            (uint256 lN, uint256 sN) = arbVault.rebalancePair();
            assertGt(lN, 0, "long emitted");
            assertGt(sN, 0, "short emitted");
        }
    }

    // 4. CrossVenueArb partial fill on either/both legs always reconciles to HEDGED on retry
    function testFuzz_CrossVenueArb_PartialFillAndRetryReconcilesExactDelta(
        uint256 rawDep,
        uint256 rawLPct,
        uint256 rawSPct
    ) public {
        uint256 dep = _bound(rawDep, 20_000 * ONE_USDC, 500_000 * ONE_USDC);
        uint256 lPct = _bound(rawLPct, 0, 100);
        uint256 sPct = _bound(rawSPct, 0, 100);

        usdc.mint(alice, dep);
        vm.startPrank(alice);
        usdc.approve(address(arbVault), dep);
        arbVault.deposit(dep, alice);
        vm.stopPrank();

        (uint256 lNonce, uint256 sNonce) = arbVault.rebalancePair();
        uint256 expected = arbVault.pendingIntentNotional(lNonce);
        uint256 lFill = (expected * lPct) / 100;
        uint256 sFill = (expected * sPct) / 100;

        coreWriter.deliverCallback(address(arbVault), lNonce, lFill > 0, lFill, EWY_PRICE, 0);
        coreWriter.deliverCallback(address(arbVault), sNonce, sFill > 0, sFill, EWY_PRICE, 0);

        assertEq(arbVault.pendingOpenNotionalUsd(), 0, "pending open cleared");

        if (lFill == 0 && sFill == 0) {
            assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.IDLE), "both failed -> IDLE");
        } else if (lFill == sFill) {
            assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "equal -> HEDGED");
        } else {
            assertEq(
                uint256(arbVault.arbState()),
                uint256(YieldXCrossVenueVault.ArbState.ONE_LEG_EXPOSED),
                "unequal -> ONE_LEG_EXPOSED"
            );
            uint256 retryNonce = arbVault.retryExposedLeg();
            uint256 gap = arbVault.pendingIntentNotional(retryNonce);
            coreWriter.deliverCallback(address(arbVault), retryNonce, true, gap, EWY_PRICE, 0);
            assertEq(uint256(arbVault.arbState()), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "retry -> HEDGED");
            assertEq(arbVault.longNotionalUsd(), arbVault.shortNotionalUsd(), "legs matched symmetrically");
        }
    }

    // 5. YieldXVault multi-user yield distribution strictly preserves proportional share value
    function testFuzz_YieldXVault_MultiUserDepositYieldRedeemFairness(
        uint256 rawDepA,
        uint256 rawDepB,
        uint256 rawYield
    ) public {
        uint256 depA = _bound(rawDepA, 1_000 * ONE_USDC, 500_000 * ONE_USDC);
        uint256 depB = _bound(rawDepB, 1_000 * ONE_USDC, 500_000 * ONE_USDC);
        uint256 yieldUsd = _bound(rawYield, 10 * ONE_USDC, 100_000 * ONE_USDC);

        usdc.mint(alice, depA);
        vm.startPrank(alice);
        usdc.approve(address(nvdaVault), depA);
        nvdaVault.deposit(depA, alice);
        vm.stopPrank();

        usdc.mint(bob, depB);
        vm.startPrank(bob);
        usdc.approve(address(nvdaVault), depB);
        nvdaVault.deposit(depB, bob);
        vm.stopPrank();

        usdc.mint(address(this), yieldUsd);
        usdc.approve(address(nvdaVault), yieldUsd);
        nvdaVault.creditFundingYield(yieldUsd);

        uint256 netYield = yieldUsd - ((yieldUsd * 1000) / 10_000);
        uint256 total = depA + depB + netYield;

        uint256 balA = nvdaVault.balanceOf(alice);
        vm.prank(alice);
        uint256 gotA = nvdaVault.redeem(balA, alice, alice);
        uint256 balB = nvdaVault.balanceOf(bob);
        vm.prank(bob);
        uint256 gotB = nvdaVault.redeem(balB, bob, bob);

        assertTrue(gotA + gotB <= total, "vault never pays out more than assets");
        assertTrue(gotA >= depA && gotB >= depB, "neither user ever loses principal");
        // Verify exact virtual-offset retention bound (at most VIRTUAL_SHARES / (depB + VIRTUAL_SHARES) of yield + 2 wei)
        uint256 maxVirtualRetained = ((total * 1e6) / (depB + 1e6)) + 2;
        assertTrue(gotA + gotB + maxVirtualRetained >= total, "dust strictly bounded by virtual offset");
    }
}
