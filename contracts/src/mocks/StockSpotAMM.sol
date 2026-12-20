// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MinimalERC20} from "../base/MinimalERC20.sol";
import {ReentrancyGuard} from "../base/ReentrancyGuard.sol";
import {ISpotRouter} from "../interfaces/ISpotRouter.sol";

/// @title StockSpotAMM
/// @notice Simple constant-product spot AMM on Elysium implementing ISpotRouter for tokenized stock <-> USDC execution.
contract StockSpotAMM is ReentrancyGuard, ISpotRouter {
    MinimalERC20 public immutable usdc;
    MinimalERC20 public immutable stock;
    uint256 public constant FEE_BPS = 30; // 0.30%
    uint256 private constant BPS = 10_000;

    uint256 public reserveUsdc;
    uint256 public reserveStock;

    event LiquidityAdded(address indexed provider, uint256 usdcAmount, uint256 stockAmount);
    event SwapUsdcForStock(address indexed trader, uint256 usdcIn, uint256 stockOut);
    event SwapStockForUsdc(address indexed trader, uint256 stockIn, uint256 usdcOut);

    error ZeroAmount();
    error InsufficientLiquidity();
    error SlippageExceeded();

    constructor(address _usdc, address _stock) {
        usdc = MinimalERC20(_usdc);
        stock = MinimalERC20(_stock);
    }

    function getReserves() external view returns (uint256 _reserveUsdc, uint256 _reserveStock) {
        return (reserveUsdc, reserveStock);
    }

    function addLiquidity(uint256 usdcAmount, uint256 stockAmount) external nonReentrant {
        if (usdcAmount == 0 || stockAmount == 0) revert ZeroAmount();
        usdc.transferFrom(msg.sender, address(this), usdcAmount);
        stock.transferFrom(msg.sender, address(this), stockAmount);
        reserveUsdc += usdcAmount;
        reserveStock += stockAmount;
        emit LiquidityAdded(msg.sender, usdcAmount, stockAmount);
    }

    function quoteUsdcToStock(uint256 usdcIn) public view override returns (uint256 stockOut) {
        if (usdcIn == 0) return 0;
        if (reserveUsdc == 0 || reserveStock == 0) revert InsufficientLiquidity();
        uint256 amountInWithFee = usdcIn * (BPS - FEE_BPS);
        uint256 numerator = amountInWithFee * reserveStock;
        uint256 denominator = (reserveUsdc * BPS) + amountInWithFee;
        stockOut = numerator / denominator;
    }

    function quoteStockToUsdc(uint256 stockIn) public view override returns (uint256 usdcOut) {
        if (stockIn == 0) return 0;
        if (reserveUsdc == 0 || reserveStock == 0) revert InsufficientLiquidity();
        uint256 amountInWithFee = stockIn * (BPS - FEE_BPS);
        uint256 numerator = amountInWithFee * reserveUsdc;
        uint256 denominator = (reserveStock * BPS) + amountInWithFee;
        usdcOut = numerator / denominator;
    }

    function swapUsdcForStock(uint256 usdcIn, uint256 minStockOut) external override nonReentrant returns (uint256 stockOut) {
        if (usdcIn == 0) revert ZeroAmount();
        stockOut = quoteUsdcToStock(usdcIn);
        if (stockOut < minStockOut) revert SlippageExceeded();

        usdc.transferFrom(msg.sender, address(this), usdcIn);
        stock.transfer(msg.sender, stockOut);
        reserveUsdc += usdcIn;
        reserveStock -= stockOut;
        emit SwapUsdcForStock(msg.sender, usdcIn, stockOut);
    }

    function swapStockForUsdc(uint256 stockIn, uint256 minUsdcOut) external override nonReentrant returns (uint256 usdcOut) {
        if (stockIn == 0) revert ZeroAmount();
        usdcOut = quoteStockToUsdc(stockIn);
        if (usdcOut < minUsdcOut) revert SlippageExceeded();

        stock.transferFrom(msg.sender, address(this), stockIn);
        usdc.transfer(msg.sender, usdcOut);
        reserveStock += stockIn;
        reserveUsdc -= usdcOut;
        emit SwapStockForUsdc(msg.sender, stockIn, usdcOut);
    }
}
