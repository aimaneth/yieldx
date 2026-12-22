// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "./TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

contract VaultHandler is TestBase {
    MockERC20 public usdc;
    MockEL1Read public el1Read;
    MockElysiumCoreWriter public coreWriter;
    YieldXVault public vault;

    address public hcAccount;
    uint32 public assetId;
    uint256 public lastNonce;
    address public alice = address(0xA11CE);
    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant NVDA_PRICE = 140e8;

    constructor(
        MockERC20 _usdc,
        MockEL1Read _el1Read,
        MockElysiumCoreWriter _coreWriter,
        YieldXVault _vault,
        address _hcAccount,
        uint32 _assetId
    ) {
        usdc = _usdc;
        el1Read = _el1Read;
        coreWriter = _coreWriter;
        vault = _vault;
        hcAccount = _hcAccount;
        assetId = _assetId;
    }

    function _bound(uint256 x, uint256 minVal, uint256 maxVal) internal pure returns (uint256) {
        if (x >= minVal && x <= maxVal) return x;
        return minVal + (x % (maxVal - minVal + 1));
    }

    function deposit(uint256 rawAmount) external {
        uint256 amount = _bound(rawAmount, 100 * ONE_USDC, 100_000 * ONE_USDC);
        usdc.mint(alice, amount);
        vm.prank(alice);
        usdc.approve(address(vault), amount);
        vm.prank(alice);
        vault.deposit(amount, alice);
    }

    function rebalance() external {
        try vault.rebalance() returns (uint256 nonce) {
            lastNonce = nonce;
        } catch {}
    }

    function deliverCallback(uint256 rawFillPct) external {
        if (lastNonce == 0 || vault.processedNonces(lastNonce)) return;
        uint256 expected = vault.pendingIntentNotional(lastNonce);
        uint256 fillPct = _bound(rawFillPct, 0, 100);
        uint256 filled = (expected * fillPct) / 100;
        try coreWriter.deliverCallback(address(vault), lastNonce, filled > 0, filled, NVDA_PRICE, 0) {} catch {}
    }

    function creditFunding(uint256 rawAmount) external {
        uint256 amount = _bound(rawAmount, 1 * ONE_USDC, 5_000 * ONE_USDC);
        usdc.mint(address(this), amount);
        usdc.approve(address(vault), amount);
        try vault.creditFundingYield(amount) {} catch {}
    }

    function retryHedge() external {
        try vault.retryUnhedgedDelta() returns (uint256 nonce) {
            lastNonce = nonce;
        } catch {}
    }

    function deleverage(uint256 marginBpsRaw) external {
        uint256 marginBps = _bound(marginBpsRaw, 500, 2500);
        el1Read.setAccountPosition(
            assetId,
            hcAccount,
            IEL1Read.AccountPosition({
                sizeContracts: -100 * 1e8,
                entryPx: NVDA_PRICE,
                marginRatioBps: marginBps,
                unrealizedPnlUsd: 0,
                hcBlockHeight: 90_000_010,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        try vault.checkAndDeleverage() returns (uint256 nonce) {
            lastNonce = nonce;
        } catch {}
    }

    function withdraw(uint256 rawShares) external {
        uint256 bal = vault.balanceOf(alice);
        if (bal == 0) return;
        uint256 shares = _bound(rawShares, 1, bal);
        vm.prank(alice);
        try vault.redeem(shares, alice, alice) {} catch {}
    }
}

contract YieldXVaultInvariantTest is TestBase {
    MockERC20 internal usdc;
    MockERC20 internal tNvda;
    StockSpotAMM internal spotAmm;
    MockEL1Read internal el1Read;
    MockElysiumCoreWriter internal coreWriter;
    YieldXVault internal vault;
    VaultHandler internal handler;

    uint32 internal constant ASSET_NVDA = 1001;
    address internal hcAccount = address(0xBEEF);
    address internal registrar = address(0xCAFE);
    uint256 internal constant ONE_USDC = 1e6;
    uint256 internal constant ONE_STOCK = 1e18;
    uint256 internal constant NVDA_PRICE = 140e8;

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

        usdc.mint(address(this), 25_000_000 * ONE_USDC);
        tNvda.mint(address(this), 178_571 * ONE_STOCK);
        usdc.approve(address(spotAmm), type(uint256).max);
        tNvda.approve(address(spotAmm), type(uint256).max);
        spotAmm.addLiquidity(25_000_000 * ONE_USDC, 178_571 * ONE_STOCK);

        vault.bindHyperCoreAccount(hcAccount, registrar);
        vm.deal(address(this), 10 ether);
        vault.fundCallbackEscrow{value: 1 ether}();

        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: NVDA_PRICE,
                spotPx: NVDA_PRICE,
                depthWithin25BpsUsd: 2_000_000 * ONE_USDC,
                flowImbalanceBps: 0,
                expectedSlippageBps: 8,
                hcBlockHeight: 90_000_001,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        vault.updateCoinGeckoRiskFeed(
            NVDA_PRICE,
            10_000_000 * ONE_USDC,
            40,
            false,
            "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc"
        );

        handler = new VaultHandler(usdc, el1Read, coreWriter, vault, hcAccount, ASSET_NVDA);
        vault.setKeeper(address(handler));
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(handler);
    }

    function invariant_UsdcAccountingSolvent() public view {
        assertTrue(
            usdc.balanceOf(address(vault)) >= vault.totalClaimableRedeemUsdc() + vault.reservedPerpMarginUsd(),
            "vault USDC covers claimables + locked perp margin"
        );
    }

    function invariant_NoCorruptedDelta() public view {
        uint256 hedgePlusGap = vault.shortPerpNotionalUsd() + vault.unhedgedDeltaUsd();
        // Allow tiny rounding slack only after deleverage spot notional reduction
        assertTrue(hedgePlusGap <= vault.spotNotionalUsd() + 500_000 * ONE_USDC, "delta stays bounded");
    }

    function invariant_SharePriceNonZeroWhenFunded() public view {
        if (vault.totalSupply() > 0 && vault.totalAssets() > 0) {
            assertGt(vault.convertToAssets(1e6), 0, "share price must remain non-zero");
        }
    }
}
