// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "./TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

contract YieldXVaultFuzzTest is TestBase {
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
    uint256 internal constant REF_PRICE = 140e8;
    string internal constant POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

    function setUp() public {
        vm.warp(1_766_275_200);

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

        usdc.mint(address(this), 5_000_000 * ONE_USDC);
        tNvda.mint(address(this), 35_714 * ONE_STOCK);
        usdc.approve(address(spotAmm), type(uint256).max);
        tNvda.approve(address(spotAmm), type(uint256).max);
        spotAmm.addLiquidity(5_000_000 * ONE_USDC, 35_714 * ONE_STOCK);

        vault.bindHyperCoreAccount(hcAccount, registrar);
        vm.deal(address(this), 10 ether);
        vault.fundCallbackEscrow{value: 0.1 ether}();

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: REF_PRICE,
                spotPx: REF_PRICE,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        vault.updateCoinGeckoRiskFeed(REF_PRICE, 2_000_000 * ONE_USDC, 40, false, POOL_ID);
    }

    function _bound(uint256 x, uint256 minVal, uint256 maxVal) internal pure returns (uint256) {
        if (x >= minVal && x <= maxVal) return x;
        return minVal + (x % (maxVal - minVal + 1));
    }

    function _depositAlice(uint256 amount) internal {
        usdc.mint(alice, amount);
        vm.prank(alice);
        usdc.approve(address(vault), amount);
        vm.prank(alice);
        vault.deposit(amount, alice);
    }

    function testFuzz_DualLiquidityCapNeverExceedsLimits(
        uint256 rawDeposit,
        uint256 rawPoolLiq,
        uint256 rawHcDepth
    ) public {
        uint256 depositUsd = _bound(rawDeposit, 100 * ONE_USDC, 5_000_000 * ONE_USDC);
        uint256 poolLiqUsd = _bound(rawPoolLiq, 10_000 * ONE_USDC, 10_000_000 * ONE_USDC);
        uint256 hcDepthUsd = _bound(rawHcDepth, 10_000 * ONE_USDC, 5_000_000 * ONE_USDC);

        _depositAlice(depositUsd);
        vault.updateCoinGeckoRiskFeed(REF_PRICE, poolLiqUsd, 40, false, POOL_ID);
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: REF_PRICE,
                spotPx: REF_PRICE,
                depthWithin25BpsUsd: hcDepthUsd,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_002,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        YieldXVault.RebalancePlan memory plan = vault.previewRebalance();
        assertTrue(plan.effectiveLegUsd <= depositUsd / 2, "exceeds 50% idle split");
        assertTrue(plan.effectiveLegUsd <= (poolLiqUsd * 500) / 10_000, "exceeds CG 5% cap");
        assertTrue(plan.effectiveLegUsd <= (hcDepthUsd * 2500) / 10_000, "exceeds EL1Read 25% cap");
    }

    function testFuzz_DepositAndRedeemExactAccounting(uint256 rawAmount) public {
        uint256 amount = _bound(rawAmount, 1 * ONE_USDC, 2_000_000 * ONE_USDC);
        _depositAlice(amount);

        assertEq(vault.balanceOf(alice), amount, "1:1 share mint");
        assertEq(vault.totalAssets(), amount, "totalAssets matches deposit");

        vm.prank(alice);
        uint256 redeemed = vault.redeem(amount, alice, alice);
        assertEq(redeemed, amount, "exact redeem returned");
        assertEq(usdc.balanceOf(alice), amount, "alice USDC restored exactly");
        assertEq(vault.totalSupply(), 0, "all shares burned");
    }

    function testFuzz_DivergenceCircuitBreakerBoundary(uint256 rawDriftBps) public {
        uint256 driftBps = _bound(rawDriftBps, 0, 400);
        uint256 oraclePx = (REF_PRICE * (10_000 + driftBps)) / 10_000;
        uint256 markPx = (oraclePx * 10_030) / 10_000; // +30 bps basis over oracle

        _depositAlice(100_000 * ONE_USDC);
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: markPx,
                oraclePx: oraclePx,
                spotPx: oraclePx,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        uint256 actualDiv = ((oraclePx - REF_PRICE) * 10_000) / REF_PRICE;
        if (actualDiv > 150) {
            vm.expectRevert(abi.encodeWithSelector(YieldXVault.SequencerPriceDivergence.selector, actualDiv, 150));
            vault.rebalance();
        } else {
            uint256 nonce = vault.rebalance();
            assertGt(nonce, 0, "within bound executes");
        }
    }

    function testFuzz_FreshnessBoundary(uint256 rawAgeSec) public {
        uint64 ageSec = uint64(_bound(rawAgeSec, 0, 60));
        _depositAlice(50_000 * ONE_USDC);

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: REF_PRICE,
                spotPx: REF_PRICE,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_020,
                hcTimestamp: uint64(block.timestamp - ageSec)
            })
        );

        if (ageSec > 5) {
            vm.expectRevert(YieldXVault.StalePrecompileData.selector);
            vault.rebalance();
        } else {
            uint256 nonce = vault.rebalance();
            assertGt(nonce, 0, "fresh snapshot executes");
        }
    }

    function testFuzz_PartialCallbackReconcilesExactDelta(uint256 rawFillPct) public {
        uint256 fillPct = _bound(rawFillPct, 1, 100);
        _depositAlice(100_000 * ONE_USDC);

        uint256 nonce = vault.rebalance();
        uint256 expected = vault.pendingIntentNotional(nonce);
        uint256 filled = (expected * fillPct) / 100;

        coreWriter.deliverCallback(address(vault), nonce, filled > 0, filled, 140_40000000, 0);

        assertEq(vault.shortPerpNotionalUsd() + vault.unhedgedDeltaUsd(), expected, "delta conservation invariant");
        if (filled >= expected) {
            assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.HEDGED), "full fill is HEDGED");
        } else {
            assertEq(
                uint256(vault.hedgeState()),
                uint256(YieldXVault.HedgeState.PARTIAL_UNHEDGED),
                "partial fill is PARTIAL_UNHEDGED"
            );
        }
    }
}
