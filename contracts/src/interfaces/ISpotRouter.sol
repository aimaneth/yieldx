// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISpotRouter
/// @notice Swappable spot execution router interface for Elysium DEX pools (e.g., Uniswap v4, StockSpotAMM).
interface ISpotRouter {
    function quoteUsdcToStock(uint256 usdcIn) external view returns (uint256 stockOut);
    function quoteStockToUsdc(uint256 stockIn) external view returns (uint256 usdcOut);
    function swapUsdcForStock(uint256 usdcIn, uint256 minStockOut) external returns (uint256 stockOut);
    function swapStockForUsdc(uint256 stockIn, uint256 minUsdcOut) external returns (uint256 usdcOut);
}
