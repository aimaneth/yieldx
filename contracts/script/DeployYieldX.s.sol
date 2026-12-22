// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TestBase} from "../test/TestBase.sol";
import {YieldXVault} from "../src/YieldXVault.sol";
import {YieldXVaultFactory} from "../src/YieldXVaultFactory.sol";
import {IEL1Read} from "../src/interfaces/IEL1Read.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {StockSpotAMM} from "../src/mocks/StockSpotAMM.sol";
import {MockEL1Read} from "../src/mocks/MockEL1Read.sol";
import {MockElysiumCoreWriter} from "../src/mocks/MockElysiumCoreWriter.sol";

/// @title DeployYieldX
/// @notice Broadcast-ready deployment script for Elysium Testnet (Chain ID 99801).
/// @dev Run with:
///      forge script script/DeployYieldX.s.sol:DeployYieldX --rpc-url elysium_testnet --broadcast
contract DeployYieldX is TestBase {
    uint32 internal constant ASSET_NVDA = 1001;

    function run() external {
        uint256 deployerPk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);

        vm.startBroadcast(deployerPk);

        MockERC20 usdc = new MockERC20("USD Coin", "USDC", 6);
        MockERC20 tNvda = new MockERC20("Tokenized NVDA", "tNVDA", 18);
        StockSpotAMM spotAmm = new StockSpotAMM(address(usdc), address(tNvda));
        MockEL1Read el1Read = new MockEL1Read();
        MockElysiumCoreWriter coreWriter = new MockElysiumCoreWriter();
        new YieldXVaultFactory();

        YieldXVault vault = new YieldXVault(
            address(usdc),
            address(tNvda),
            address(spotAmm),
            address(el1Read),
            address(coreWriter),
            ASSET_NVDA,
            "YieldX NVDA Vault",
            "yxUSDC"
        );

        // Seed initial testnet spot liquidity ($1,000,000 USDC / tNVDA @ $140)
        usdc.mint(deployer, 1_000_000 * 1e6);
        tNvda.mint(deployer, 7_142 * 1e18);
        usdc.approve(address(spotAmm), type(uint256).max);
        tNvda.approve(address(spotAmm), type(uint256).max);
        spotAmm.addLiquidity(1_000_000 * 1e6, 7_142 * 1e18);

        // Bind deployer's HyperCore account & seed callback HYPE gas escrow
        vault.bindHyperCoreAccount(deployer, deployer);
        vault.fundCallbackEscrow{value: 0.002 ether}();

        // Seed initial EL1Read snapshot & CoinGecko risk feed
        el1Read.setMarketSnapshot(
            ASSET_NVDA,
            IEL1Read.MarketSnapshot({
                markPx: 140_42000000,
                oraclePx: 140_00000000,
                spotPx: 140_00000000,
                depthWithin25BpsUsd: 500_000 * 1e6,
                flowImbalanceBps: 250,
                expectedSlippageBps: 8,
                hcBlockHeight: 1,
                hcTimestamp: uint64(block.timestamp)
            })
        );
        vault.updateCoinGeckoRiskFeed(
            140_00000000,
            1_000_000 * 1e6,
            45,
            false,
            "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc"
        );

        vm.stopBroadcast();
    }
}
