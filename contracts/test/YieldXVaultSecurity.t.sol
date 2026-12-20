// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "./TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {YieldXVaultFactory} from "../src/YieldXVaultFactory.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

contract YieldXVaultSecurityTest is TestBase {
    MockERC20 internal usdc;
    MockERC20 internal tNvda;
    StockSpotAMM internal spotAmm;
    MockEL1Read internal el1Read;
    MockElysiumCoreWriter internal coreWriter;
    YieldXVault internal vault;
    YieldXVaultFactory internal factory;

    address internal alice = address(0xA11CE);
    address internal attacker = address(0xBAD);
    address internal feeTreasury = address(0xFEE);
    address internal newOwner = address(0x0FF1CE);
    address internal hcAccount = address(0xBEEF);
    address internal registrar = address(0xCAFE);

    uint32 internal constant ASSET_NVDA = 1001;
    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant ONE_STOCK = 1e18;
    uint256 internal constant NVDA_PRICE = 140e8;
    string internal constant V4_POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";

    function setUp() public {
        vm.warp(1_766_275_200);

        usdc = new MockERC20("USD Coin", "USDC", 6);
        tNvda = new MockERC20("Tokenized NVDA", "tNVDA", 18);
        spotAmm = new StockSpotAMM(address(usdc), address(tNvda));
        el1Read = new MockEL1Read();
        coreWriter = new MockElysiumCoreWriter();
        factory = new YieldXVaultFactory();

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

        // Seed deep $10M spot pool so baseline swaps have minimal price impact
        usdc.mint(address(this), 10_000_000 * ONE_USDC);
        tNvda.mint(address(this), 71_428 * ONE_STOCK);
        usdc.approve(address(spotAmm), type(uint256).max);
        tNvda.approve(address(spotAmm), type(uint256).max);
        spotAmm.addLiquidity(10_000_000 * ONE_USDC, 71_428 * ONE_STOCK);

        vault.bindHyperCoreAccount(hcAccount, registrar);
        vault.setFeeRecipient(feeTreasury);
        vm.deal(address(this), 10 ether);
        vault.fundCallbackEscrow{value: 0.1 ether}();

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 500_000 * ONE_USDC,
                flowImbalanceBps: 200,
                expectedSlippageBps: 8,
                hcBlockHeight: 88_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        vault.updateCoinGeckoRiskFeed(NVDA_PRICE, 10_000_000 * ONE_USDC, 40, false, V4_POOL_ID);
    }

    function _deposit(address user, uint256 amount) internal {
        usdc.mint(user, amount);
        vm.prank(user);
        usdc.approve(address(vault), amount);
        vm.prank(user);
        vault.deposit(amount, user);
    }

    // 1. First-depositor donation / inflation attack cannot steal victim funds
    function test_FirstDepositorInflationAttackBlocked() public {
        _deposit(attacker, 1);

        // Attacker donates $100,000 directly to vault to try inflating share price
        usdc.mint(attacker, 100_000 * ONE_USDC);
        vm.prank(attacker);
        usdc.transfer(address(vault), 100_000 * ONE_USDC);

        // Victim deposits $50,000
        _deposit(alice, 50_000 * ONE_USDC);
        uint256 aliceShares = vault.balanceOf(alice);
        assertGt(aliceShares, 0, "victim must receive non-zero shares");

        // Victim immediately redeems; must recover >= 99.9% of deposit
        uint256 aliceAssets = vault.convertToAssets(aliceShares);
        assertTrue(aliceAssets >= 49_950 * ONE_USDC, "victim protected from inflation attack");

        // Attacker's 1 wei share cannot claim victim funds
        uint256 attackerAssets = vault.convertToAssets(vault.balanceOf(attacker));
        assertTrue(attackerAssets < 1 * ONE_USDC, "attacker donation captured by virtual offset");
    }

    // 2. Sandwich attack manipulating AMM before rebalance() reverts SlippageExceeded
    function test_SandwichAttackOnRebalanceReverts() public {
        _deposit(alice, 100_000 * ONE_USDC);

        // Attacker dumps $1.5M USDC into AMM to inflate tNVDA spot price ~32% above oracle
        usdc.mint(attacker, 1_500_000 * ONE_USDC);
        vm.prank(attacker);
        usdc.approve(address(spotAmm), type(uint256).max);
        vm.prank(attacker);
        spotAmm.swapUsdcForStock(1_500_000 * ONE_USDC, 0);

        vm.expectRevert(StockSpotAMM.SlippageExceeded.selector);
        vault.rebalance();
    }

    // 3. Sandwich attack before checkAndDeleverage() reverts SlippageExceeded
    function test_SandwichAttackOnDeleverageReverts() public {
        _deposit(alice, 100_000 * ONE_USDC);
        uint256 nonce = vault.rebalance();
        coreWriter.deliverCallback(address(vault), nonce, true, 50_000 * ONE_USDC, 140_40000000, 0);

        el1Read.setAccountPosition(
            ASSET_NVDA,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: -357 * 1e8,
                entryPx: 140_40000000,
                marginRatioBps: 1000,
                unrealizedPnlUsd: -5_000 * int256(ONE_USDC),
                hcBlockHeight: 88_000_020,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        // Attacker crashes AMM price by dumping 10,000 tNVDA before deleverage sells spot
        tNvda.mint(attacker, 10_000 * ONE_STOCK);
        vm.prank(attacker);
        tNvda.approve(address(spotAmm), type(uint256).max);
        vm.prank(attacker);
        spotAmm.swapStockForUsdc(10_000 * ONE_STOCK, 0);

        vm.expectRevert(StockSpotAMM.SlippageExceeded.selector);
        vault.checkAndDeleverage();
    }

    // 4. Double checkAndDeleverage() before callback reverts DeleveragingActive
    function test_DoubleDeleverageReverts() public {
        _deposit(alice, 100_000 * ONE_USDC);
        uint256 nonce = vault.rebalance();
        coreWriter.deliverCallback(address(vault), nonce, true, 50_000 * ONE_USDC, 140_40000000, 0);

        el1Read.setAccountPosition(
            ASSET_NVDA,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: -357 * 1e8,
                entryPx: 140_40000000,
                marginRatioBps: 1000,
                unrealizedPnlUsd: -2_000 * int256(ONE_USDC),
                hcBlockHeight: 88_000_025,
                hcTimestamp: uint64(block.timestamp)
            })
        );

        uint256 delevNonce = vault.checkAndDeleverage();
        vm.expectRevert(abi.encodeWithSelector(YieldXVault.DeleveragingActive.selector, delevNonce));
        vault.checkAndDeleverage();
    }

    // 5. Unknown callback nonce reverts UnknownCallbackNonce
    function test_UnknownCallbackNonceReverts() public {
        vm.prank(address(coreWriter));
        vm.expectRevert(abi.encodeWithSelector(YieldXVault.UnknownCallbackNonce.selector, 999));
        vault.onHyperCoreOrderResult(999, true, 10_000 * ONE_USDC, NVDA_PRICE, 0);
    }

    // 6. retryUnhedgedDelta() reconciles PARTIAL_UNHEDGED back to HEDGED
    function test_RetryUnhedgedDeltaReconcilesToHedged() public {
        _deposit(alice, 100_000 * ONE_USDC);
        uint256 nonce1 = vault.rebalance();

        // Only $30k of $50k filled
        coreWriter.deliverCallback(address(vault), nonce1, true, 30_000 * ONE_USDC, 140_40000000, 1);
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.PARTIAL_UNHEDGED), "partial");
        assertEq(vault.unhedgedDeltaUsd(), 20_000 * ONE_USDC, "gap is 20k");

        uint256 nonce2 = vault.retryUnhedgedDelta();
        assertGt(nonce2, nonce1, "retry nonce created");
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.PENDING_HEDGE), "pending retry");

        coreWriter.deliverCallback(address(vault), nonce2, true, 20_000 * ONE_USDC, 140_41000000, 0);
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.HEDGED), "fully hedged");
        assertEq(vault.unhedgedDeltaUsd(), 0, "delta zeroed");
        assertEq(vault.shortPerpNotionalUsd(), 50_000 * ONE_USDC, "total short is 50k");
    }

    // 7. Full ERC-7540 async redemption lifecycle
    function test_AsyncRedemptionLifecycle() public {
        _deposit(alice, 100_000 * ONE_USDC);
        uint256 nonce = vault.rebalance();
        coreWriter.deliverCallback(address(vault), nonce, true, 50_000 * ONE_USDC, 140_40000000, 0);

        // Alice queues all shares for async redemption
        uint256 aliceShares = vault.balanceOf(alice);
        vm.prank(alice);
        vault.requestRedeem(aliceShares);
        assertEq(vault.pendingRedeemShares(alice), aliceShares, "shares escrowed in queue");

        // Unwind hedged position to free liquidity for redemption queue
        uint256 unwindNonce = vault.unwindPosition(50_000 * ONE_USDC);
        coreWriter.deliverCallback(address(vault), unwindNonce, true, 50_000 * ONE_USDC, 140_10000000, 0);
        assertEq(uint256(vault.hedgeState()), uint256(YieldXVault.HedgeState.IDLE), "unwound to IDLE");

        // Fulfill & claim
        address[] memory users = new address[](1);
        users[0] = alice;
        vault.fulfillRedemptions(users);
        uint256 claimable = vault.claimableRedeemUsdc(alice);
        assertTrue(claimable > 98_000 * ONE_USDC, "claimable reflects live NAV after small AMM fees");
        assertEq(vault.totalClaimableRedeemUsdc(), claimable, "claimable liability tracked");

        // Claim works even while paused
        vault.pause();
        vm.prank(alice);
        uint256 claimed = vault.claimRedeem(alice);
        assertEq(claimed, claimable, "claimed exact reserved USDC");
        assertEq(vault.totalClaimableRedeemUsdc(), 0, "liability cleared");
    }

    // 8. Governance bounds, pause guard, 2-step ownership, and 10% performance fee
    function test_GovernanceBoundsPauseOwnershipAndFee() public {
        // Out-of-bounds risk config reverts
        YieldXVault.RiskConfig memory badCfg = YieldXVault.RiskConfig({
            maxFreshnessAgeSec: 999,
            maxPriceDivergenceBps: 150,
            minBasisNormalBps: 10,
            minBasisWeekendBps: 25,
            maxSlippageBps: 50,
            maxSpotSlippageBps: 350,
            cgSpotPoolCapBps: 500,
            hcDepthCapBps: 2500,
            minMarginRatioBps: 1500,
            minCallbackEscrowWei: 0.001 ether,
            maxCoinGeckoAgeSec: 120
        });
        vm.expectRevert(YieldXVault.InvalidRiskConfig.selector);
        vault.setRiskConfig(badCfg);

        // Pause blocks deposit & rebalance
        vault.pause();
        usdc.mint(alice, 10_000 * ONE_USDC);
        vm.prank(alice);
        usdc.approve(address(vault), 10_000 * ONE_USDC);
        vm.prank(alice);
        vm.expectRevert(YieldXVault.VaultPaused.selector);
        vault.deposit(10_000 * ONE_USDC, alice);

        vm.expectRevert(YieldXVault.VaultPaused.selector);
        vault.rebalance();
        vault.unpause();

        // Performance fee: 10% of $1,000 funding yield goes to feeTreasury
        _deposit(alice, 50_000 * ONE_USDC);
        usdc.mint(address(this), 1_000 * ONE_USDC);
        usdc.approve(address(vault), 1_000 * ONE_USDC);
        vault.creditFundingYield(1_000 * ONE_USDC);
        assertEq(usdc.balanceOf(feeTreasury), 100 * ONE_USDC, "10% fee sent to treasury");
        assertEq(vault.realizedFundingYieldUsd(), 900 * ONE_USDC, "90% net yield credited to vault");

        // 2-step ownership transfer
        vault.transferOwnership(newOwner);
        assertEq(vault.pendingOwner(), newOwner, "pending owner set");
        vm.prank(attacker);
        vm.expectRevert(YieldXVault.NotPendingOwner.selector);
        vault.acceptOwnership();
        vm.prank(newOwner);
        vault.acceptOwnership();
        assertEq(vault.owner(), newOwner, "ownership transferred");
    }

    // 9. YieldXVaultFactory deploys and indexes multiple vaults
    function test_FactoryDeploysAndIndexesVaults() public {
        MockERC20 tTsla = new MockERC20("Tokenized TSLA", "tTSLA", 18);
        StockSpotAMM tslaAmm = new StockSpotAMM(address(usdc), address(tTsla));

        address v1 = factory.deployVault(
            address(usdc),
            address(tNvda),
            address(spotAmm),
            address(el1Read),
            address(coreWriter),
            1001,
            "YieldX NVDA",
            "yxNVDA"
        );
        address v2 = factory.deployVault(
            address(usdc),
            address(tTsla),
            address(tslaAmm),
            address(el1Read),
            address(coreWriter),
            1002,
            "YieldX TSLA",
            "yxTSLA"
        );

        assertEq(factory.vaultCount(), 2, "two vaults deployed");
        assertEq(factory.vaultByAsset(1001), v1, "NVDA indexed");
        assertEq(factory.vaultByAsset(1002), v2, "TSLA indexed");

        // Duplicate asset ID reverts
        vm.expectRevert(abi.encodeWithSelector(YieldXVaultFactory.VaultAlreadyExists.selector, 1001));
        factory.deployVault(
            address(usdc),
            address(tNvda),
            address(spotAmm),
            address(el1Read),
            address(coreWriter),
            1001,
            "Dup",
            "yxDUP"
        );
    }
}
