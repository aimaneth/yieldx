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

contract SystemHandler is TestBase {
    MockERC20 public usdc;
    MockEL1Read public el1Read;
    MockElysiumCoreWriter public coreWriter;
    YieldXVault public nvdaVault;
    YieldXVault public hypeVault;
    YieldXMetaVault public metaVault;
    YieldXCrossVenueVault public arbVault;

    address public alice = address(0xA11CE);
    address public bob = address(0xB0B);
    address public hcAccount;

    uint32 public constant ASSET_NVDA = 1001;
    uint32 public constant ASSET_EWY_XYZ = 2001;
    uint32 public constant ASSET_EWY_IO = 2002;
    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant NVDA_PRICE = 140e8;
    uint256 internal constant EWY_PRICE = 123_50000000;

    uint256[] public arbNonces;

    constructor(
        MockERC20 _usdc,
        MockEL1Read _el1Read,
        MockElysiumCoreWriter _coreWriter,
        YieldXVault _nvdaVault,
        YieldXVault _hypeVault,
        YieldXMetaVault _metaVault,
        YieldXCrossVenueVault _arbVault,
        address _hcAccount
    ) {
        usdc = _usdc;
        el1Read = _el1Read;
        coreWriter = _coreWriter;
        nvdaVault = _nvdaVault;
        hypeVault = _hypeVault;
        metaVault = _metaVault;
        arbVault = _arbVault;
        hcAccount = _hcAccount;
    }

    function _bound(uint256 x, uint256 lo, uint256 hi) internal pure returns (uint256) {
        if (x >= lo && x <= hi) return x;
        return lo + (x % (hi - lo + 1));
    }

    function _actor(uint256 seed) internal view returns (address) {
        return seed % 2 == 0 ? alice : bob;
    }

    // ─── MetaVault actions ───
    function metaDeposit(uint256 actorSeed, uint256 rawAmt) external {
        address u = _actor(actorSeed);
        uint256 amt = _bound(rawAmt, 100 * ONE_USDC, 200_000 * ONE_USDC);
        usdc.mint(u, amt);
        vm.startPrank(u);
        usdc.approve(address(metaVault), amt);
        try metaVault.deposit(amt, u) {} catch {}
        vm.stopPrank();
    }

    function metaAutoRotate() external {
        try metaVault.autoRotate() {} catch {}
    }

    function metaToggleNvdaPause(bool doPause) external {
        if (doPause) {
            try nvdaVault.pause() {} catch {}
        } else {
            try nvdaVault.unpause() {} catch {}
        }
    }

    function metaFlipNvdaBasis(bool healthy) external {
        uint256 markPx = healthy ? 140_56000000 : 139_50000000;
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: markPx,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 2_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );
    }

    function metaRedeem(uint256 actorSeed, uint256 rawShares) external {
        address u = _actor(actorSeed);
        uint256 bal = metaVault.balanceOf(u);
        if (bal == 0) return;
        uint256 shares = _bound(rawShares, 1, bal);
        vm.prank(u);
        try metaVault.redeem(shares, u, u) {} catch {}
    }

    function metaCreditUnderlyingYield(uint256 rawAmt) external {
        uint256 amt = _bound(rawAmt, 1 * ONE_USDC, 2_000 * ONE_USDC);
        usdc.mint(address(this), amt);
        usdc.approve(address(nvdaVault), amt);
        try nvdaVault.creditFundingYield(amt) {} catch {}
    }

    // ─── CrossVenueArb actions ───
    function arbDeposit(uint256 actorSeed, uint256 rawAmt) external {
        address u = _actor(actorSeed);
        uint256 amt = _bound(rawAmt, 1_000 * ONE_USDC, 200_000 * ONE_USDC);
        usdc.mint(u, amt);
        vm.startPrank(u);
        usdc.approve(address(arbVault), amt);
        try arbVault.deposit(amt, u) {} catch {}
        vm.stopPrank();
    }

    function arbRebalance() external {
        try arbVault.rebalancePair() returns (uint256 lN, uint256 sN) {
            arbNonces.push(lN);
            arbNonces.push(sN);
        } catch {}
    }

    function arbDeliverCallback(uint256 idxSeed, uint256 rawFillPct) external {
        if (arbNonces.length == 0) return;
        uint256 n = arbNonces[idxSeed % arbNonces.length];
        if (arbVault.processedNonces(n)) return;
        uint256 expected = arbVault.pendingIntentNotional(n);
        uint256 pct = _bound(rawFillPct, 0, 120); // even fuzz over-fills >100%
        uint256 filled = (expected * pct) / 100;
        try coreWriter.deliverCallback(address(arbVault), n, filled > 0, filled, EWY_PRICE, 0) {} catch {}
    }

    function arbRetryExposed() external {
        try arbVault.retryExposedLeg() returns (uint256 n) {
            arbNonces.push(n);
        } catch {}
    }

    function arbDeleverage(uint256 rawMarginBps) external {
        uint256 mbps = _bound(rawMarginBps, 600, 2200);
        IEL1Read.AccountPosition memory p = IEL1Read.AccountPosition({
            sizeContracts: 100 * 1e8,
            entryPx: EWY_PRICE,
            marginRatioBps: mbps,
            unrealizedPnlUsd: 0,
            hcBlockHeight: 90_000_020,
            hcTimestamp: uint64(block.timestamp)
        });
        el1Read.setAccountPosition(ASSET_EWY_XYZ, hcAccount, p);
        el1Read.setAccountPosition(ASSET_EWY_IO, hcAccount, p);
        try arbVault.checkAndDeleverage() returns (uint256 lN, uint256 sN) {
            if (lN > 0) arbNonces.push(lN);
            if (sN > 0) arbNonces.push(sN);
        } catch {}
    }

    function arbWithdraw(uint256 actorSeed, uint256 rawShares) external {
        address u = _actor(actorSeed);
        uint256 bal = arbVault.balanceOf(u);
        if (bal == 0) return;
        uint256 shares = _bound(rawShares, 1, bal);
        vm.prank(u);
        try arbVault.redeem(shares, u, u) {} catch {}
    }
}

contract YieldXFullSystemInvariantTest is TestBase {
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
    SystemHandler internal handler;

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
        tNvda = new MockERC20("tNVDA", "tNVDA", 18);
        tHype = new MockERC20("WHYPE", "WHYPE", 18);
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
        nvdaVault.fundCallbackEscrow{value: 1 ether}();
        hypeVault.fundCallbackEscrow{value: 1 ether}();
        arbVault.fundCallbackEscrow{value: 1 ether}();

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_56000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 2_000_000 * ONE_USDC,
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
                depthWithin25BpsUsd: 2_000_000 * ONE_USDC,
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
        nvdaVault.updateCoinGeckoRiskFeed(NVDA_PRICE, 10_000_000 * ONE_USDC, 40, false, POOL_ID);
        hypeVault.updateCoinGeckoRiskFeed(HYPE_PRICE, 10_000_000 * ONE_USDC, 40, false, POOL_ID);

        handler = new SystemHandler(usdc, el1Read, coreWriter, nvdaVault, hypeVault, metaVault, arbVault, hcAccount);
        metaVault.setKeeper(address(handler));
        nvdaVault.setKeeper(address(handler));
        hypeVault.setKeeper(address(handler));
        arbVault.setKeeper(address(handler));

        // Transfer ownership of nvdaVault so handler can toggle pause/unpause
        nvdaVault.transferOwnership(address(handler));
        vm.prank(address(handler));
        nvdaVault.acceptOwnership();
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
    }

    function invariant_MetaVaultSolventAndExactNav() public view {
        uint256 directUsdc = usdc.balanceOf(address(metaVault));
        assertTrue(directUsdc >= metaVault.totalClaimableRedeemUsdc(), "meta covers claimables");

        uint256 sumVaults = nvdaVault.convertToAssets(nvdaVault.balanceOf(address(metaVault)))
            + hypeVault.convertToAssets(hypeVault.balanceOf(address(metaVault)));
        assertEq(metaVault.totalAssets(), metaVault.idleUsdc() + sumVaults, "meta NAV matches exact sum");
    }

    function invariant_CrossVenueArbMarginLockedAndStateMachineSound() public view {
        assertTrue(
            usdc.balanceOf(address(arbVault)) >= arbVault.totalClaimableRedeemUsdc() + arbVault.reservedMarginUsd(),
            "arb USDC strictly covers claimables + locked perp margin"
        );
        if (arbVault.activePendingIntents() == 0) {
            YieldXCrossVenueVault.ArbState st = arbVault.arbState();
            if (arbVault.longNotionalUsd() == 0 && arbVault.shortNotionalUsd() == 0) {
                assertEq(uint256(st), uint256(YieldXCrossVenueVault.ArbState.IDLE), "empty legs must be IDLE");
            } else if (arbVault.longNotionalUsd() == arbVault.shortNotionalUsd()) {
                assertEq(uint256(st), uint256(YieldXCrossVenueVault.ArbState.HEDGED), "matched legs must be HEDGED");
            } else {
                assertEq(
                    uint256(st), uint256(YieldXCrossVenueVault.ArbState.ONE_LEG_EXPOSED), "unmatched legs exposed"
                );
            }
        }
    }

    function invariant_NoDustTrapOrShareOvervaluation() public view {
        if (metaVault.totalSupply() > 0) {
            assertTrue(
                metaVault.convertToAssets(metaVault.totalSupply()) <= metaVault.totalAssets(),
                "meta redeem never exceeds NAV"
            );
        }
        if (arbVault.totalSupply() > 0) {
            assertTrue(
                arbVault.convertToAssets(arbVault.totalSupply()) <= arbVault.totalAssets(),
                "arb redeem never exceeds NAV"
            );
        }
    }
}
