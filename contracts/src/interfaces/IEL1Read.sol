// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IEL1Read
/// @notice Adapter interface mirroring Elysium's upcoming native HyperCore market-data precompile (EL1Read).
/// @dev Prices are scaled to 1e8 (USD). Depths and PnL are scaled to 1e6 (USDC).
///      Swap the deployed adapter address to the official EL1Read precompile once /docs/el1read publishes.
interface IEL1Read {
    struct MarketSnapshot {
        uint256 markPx; // 1e8 USD
        uint256 oraclePx; // 1e8 USD
        uint256 spotPx; // 1e8 USD
        uint256 depthWithin25BpsUsd; // 1e6 USDC
        int256 flowImbalanceBps; // -10_000 (all ask/sell pressure) to +10_000 (all bid/buy pressure)
        uint256 expectedSlippageBps; // expected slippage for reference notional
        uint64 hcBlockHeight; // HyperCore block height attesting this read
        uint64 hcTimestamp; // HyperCore block unix timestamp (seconds)
    }

    struct AccountPosition {
        int256 sizeContracts; // negative = short, positive = long (1e8 contracts)
        uint256 entryPx; // 1e8 USD
        uint256 marginRatioBps; // equity / notional in bps (10_000 = 100%)
        int256 unrealizedPnlUsd; // 1e6 USDC
        uint64 hcBlockHeight;
        uint64 hcTimestamp;
    }

    function getMarketSnapshot(uint32 assetId) external view returns (MarketSnapshot memory);
    function getAccountPosition(uint32 assetId, address account) external view returns (AccountPosition memory);
}
