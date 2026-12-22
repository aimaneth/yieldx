// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MinimalERC20} from "./base/MinimalERC20.sol";
import {ReentrancyGuard} from "./base/ReentrancyGuard.sol";
import {IEL1Read} from "./interfaces/IEL1Read.sol";
import {IElysiumCoreWriter, IHyperCoreCallback} from "./interfaces/IElysiumCoreWriter.sol";
import {ISpotRouter} from "./interfaces/ISpotRouter.sol";

/// @title YieldXVault
/// @notice Hardened 24/7 Market-Hours-Aware Tokenized-Stock Basis-Trading Vault (ERC-4626 + ERC-7540 async queue).
/// @dev Pairs tokenized spot equity on Elysium via swappable ISpotRouter (Leg 1) with a 1x short HIP-3 perp on
///      HyperCore via ElysiumCoreWriter (Leg 2). Enforces EL1Read freshness, CoinGecko sequencer-divergence circuit
///      breaker, dual liquidity caps, virtual-offset anti-inflation ERC-4626 math, oracle-anchored spot slippage
///      floors, 2-step ownership, pause guards, protocol performance fee, and idempotent async callbacks.
contract YieldXVault is MinimalERC20, ReentrancyGuard, IHyperCoreCallback {
    uint256 private constant BPS = 10_000;
    uint256 private constant PRICE_SCALE = 1e8;
    uint256 private constant VIRTUAL_SHARES = 1e6;
    uint256 private constant VIRTUAL_ASSETS = 1e6;
    uint256 public constant MAX_PERFORMANCE_FEE_BPS = 2000; // 20% hard cap

    uint8 private constant INTENT_OPEN = 0;
    uint8 private constant INTENT_DELEVERAGE = 1;
    uint8 private constant INTENT_RETRY_HEDGE = 2;
    uint8 private constant INTENT_UNWIND = 3;

    enum HedgeState {
        IDLE,
        PENDING_HEDGE,
        HEDGED,
        PARTIAL_UNHEDGED,
        DELEVERAGING
    }

    struct RiskConfig {
        uint64 maxFreshnessAgeSec; // default 5s, bounded [1, 60]
        uint256 maxPriceDivergenceBps; // default 150 bps (1.50%), bounded [1, 1000]
        uint256 minBasisNormalBps; // default 10 bps
        uint256 minBasisWeekendBps; // default 25 bps
        uint256 maxSlippageBps; // default 50 bps for HyperCore CLOB limit, bounded [1, 500]
        uint256 maxSpotSlippageBps; // default 350 bps vs oracle for AMM spot swaps, bounded [1, 500]
        uint256 cgSpotPoolCapBps; // default 500 bps (5% of Elysium spot pool), bounded [1, 2000]
        uint256 hcDepthCapBps; // default 2500 bps (25% of HC +-25bps depth), bounded [1, 5000]
        uint256 minMarginRatioBps; // default 1500 bps (15%), bounded [500, 5000]
        uint256 minCallbackEscrowWei; // default 0.001 ether (HYPE)
        uint64 maxCoinGeckoAgeSec; // default 120s, bounded [1, 600]
    }

    struct CoinGeckoRiskFeed {
        uint256 refPrice; // 1e8 USD from /simple/price or pool VWAP
        uint256 elysiumPoolLiquidityUsd; // 1e6 USDC from /onchain/networks/elysium/pools
        uint256 realizedVol1hBps; // realized hourly volatility from /ohlcv/hour
        bool weekendRegime; // US equity market hours flag
        uint64 updatedAt; // unix timestamp of keeper update
        string poolId; // opaque string (supports 66-char Uniswap v4 bytes32 IDs)
    }

    struct RebalancePlan {
        bool canExecute;
        uint256 rawDeployableUsd;
        uint256 cgSpotCapUsd;
        uint256 hcDepthCapUsd;
        uint256 effectiveLegUsd;
        uint256 basisBps;
        uint256 requiredMinBasisBps;
        uint256 divergenceBps;
        uint256 slippageBps;
        string bindingConstraint;
    }

    // Immutables & swappable adapters
    MinimalERC20 public immutable usdc;
    MinimalERC20 public immutable spotStock;
    uint256 private immutable _stockUnit;
    ISpotRouter public spotRouter;
    IEL1Read public el1Read;
    IElysiumCoreWriter public coreWriter;
    uint32 public immutable perpAssetId;

    // Governance & security
    address public owner;
    address public pendingOwner;
    address public keeper;
    address public hyperCoreAccount;
    address public registrar;
    address public feeRecipient;
    uint256 public performanceFeeBps = 1000; // 10% of realized positive funding yield
    bool public paused;

    RiskConfig public riskConfig;
    CoinGeckoRiskFeed public cgFeed;

    // Async hedge state machine
    HedgeState public hedgeState;
    uint256 public spotNotionalUsd; // 1e6 USD cost basis deployed in spot leg
    uint256 public shortPerpNotionalUsd; // 1e6 USD hedged short perp notional on HyperCore
    uint256 public unhedgedDeltaUsd; // 1e6 USD delta gap awaiting fill or retry
    uint256 public activeNonce;
    uint256 public realizedFundingYieldUsd; // 1e6 USD net accrued from HyperCore funding settlements

    mapping(uint256 => bool) public processedNonces;
    mapping(uint256 => bool) public pendingIntentExists;
    mapping(uint256 => uint256) public pendingIntentNotional;
    mapping(uint256 => uint8) public pendingIntentKind;

    // ERC-7540 style async redemption queue
    mapping(address => uint256) public pendingRedeemShares;
    mapping(address => uint256) public claimableRedeemUsdc;
    uint256 public totalPendingRedeemShares;
    uint256 public totalClaimableRedeemUsdc;

    // Events
    event Deposit(address indexed caller, address indexed owner, uint256 assets, uint256 shares);
    event Withdraw(
        address indexed caller, address indexed receiver, address indexed owner, uint256 assets, uint256 shares
    );
    event RedeemRequested(address indexed owner, uint256 shares);
    event RedeemFulfilled(address indexed owner, uint256 shares, uint256 assets);
    event RedeemClaimed(address indexed owner, address indexed receiver, uint256 assets);
    event CoinGeckoRiskFeedUpdated(
        uint256 refPrice, uint256 elysiumPoolLiquidityUsd, uint256 realizedVol1hBps, bool weekendRegime, string poolId
    );
    event RebalanceExecuted(
        uint256 indexed nonce,
        uint256 effectiveLegUsd,
        uint256 spotStockReceived,
        uint256 cgSpotCapUsd,
        uint256 hcDepthCapUsd,
        uint256 basisBps,
        string bindingConstraint
    );
    event HedgeRetryExecuted(uint256 indexed nonce, uint256 notionalUsd);
    event PositionUnwound(uint256 indexed nonce, uint256 unwindNotionalUsd, uint256 usdcRecovered);
    event HedgeCallbackReconciled(
        uint256 indexed nonce,
        bool filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8 statusCode,
        HedgeState newState,
        uint256 unhedgedDeltaUsd
    );
    event AutoDeleverageTriggered(
        uint256 indexed nonce, uint256 marginRatioBps, uint256 deleverageNotionalUsd, uint256 usdcRecovered
    );
    event FundingYieldCredited(uint256 netAmountUsd, uint256 totalAssetsAfter);
    event PerformanceFeeCollected(address indexed recipient, uint256 feeUsd);
    event AdaptersUpdated(address el1Read, address coreWriter);
    event SpotRouterUpdated(address spotRouter);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(address indexed account);
    event Unpaused(address indexed account);

    // Custom errors
    error StalePrecompileData();
    error StaleCoinGeckoFeed();
    error SequencerPriceDivergence(uint256 divergenceBps, uint256 maxAllowedBps);
    error BasisBelowThreshold(uint256 basisBps, uint256 requiredBps);
    error SlippageTooHigh(uint256 slippageBps, uint256 maxAllowedBps);
    error InsufficientCallbackEscrow(uint256 currentWei, uint256 requiredWei);
    error PendingHedgeActive(uint256 activeNonce);
    error DeleveragingActive(uint256 activeNonce);
    error DuplicateCallbackNonce(uint256 nonce);
    error UnknownCallbackNonce(uint256 nonce);
    error UnauthorizedCallback();
    error ZeroAmount();
    error ZeroAddress();
    error NotKeeperOrOwner();
    error NotOwner();
    error NotPendingOwner();
    error VaultPaused();
    error AccountNotBound();
    error InvalidRiskConfig();
    error InvalidFee();
    error InvalidState();
    error UnwindNotPermitted();
    error MarginHealthy(uint256 marginRatioBps, uint256 minMarginRatioBps);
    error InsufficientIdleLiquidity();
    error SafeERC20Failed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyKeeperOrOwner() {
        if (msg.sender != owner && msg.sender != keeper) revert NotKeeperOrOwner();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert VaultPaused();
        _;
    }

    constructor(
        address _usdc,
        address _spotStock,
        address _spotRouter,
        address _el1Read,
        address _coreWriter,
        uint32 _perpAssetId,
        string memory _shareName,
        string memory _shareSymbol
    ) MinimalERC20(_shareName, _shareSymbol, 6) {
        if (
            _usdc == address(0) || _spotStock == address(0) || _spotRouter == address(0) || _el1Read == address(0)
                || _coreWriter == address(0)
        ) {
            revert ZeroAddress();
        }

        usdc = MinimalERC20(_usdc);
        spotStock = MinimalERC20(_spotStock);
        _stockUnit = 10 ** uint256(spotStock.decimals());
        spotRouter = ISpotRouter(_spotRouter);
        el1Read = IEL1Read(_el1Read);
        coreWriter = IElysiumCoreWriter(_coreWriter);
        perpAssetId = _perpAssetId;

        owner = msg.sender;
        keeper = msg.sender;
        feeRecipient = msg.sender;
        hedgeState = HedgeState.IDLE;

        riskConfig = RiskConfig({
            maxFreshnessAgeSec: 5,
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
    }

    // ───────────────────────── Governance & Security ─────────────────────────

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert NotPendingOwner();
        address prev = owner;
        owner = pendingOwner;
        pendingOwner = address(0);
        emit OwnershipTransferred(prev, owner);
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setKeeper(address _keeper) external onlyOwner {
        if (_keeper == address(0)) revert ZeroAddress();
        keeper = _keeper;
    }

    function setFeeRecipient(address _feeRecipient) external onlyOwner {
        if (_feeRecipient == address(0)) revert ZeroAddress();
        feeRecipient = _feeRecipient;
    }

    function setPerformanceFeeBps(uint256 _feeBps) external onlyOwner {
        if (_feeBps > MAX_PERFORMANCE_FEE_BPS) revert InvalidFee();
        performanceFeeBps = _feeBps;
    }

    function setRiskConfig(RiskConfig calldata _cfg) external onlyOwner {
        if (
            _cfg.maxFreshnessAgeSec == 0 || _cfg.maxFreshnessAgeSec > 60 || _cfg.maxCoinGeckoAgeSec == 0
                || _cfg.maxCoinGeckoAgeSec > 600 || _cfg.maxPriceDivergenceBps == 0 || _cfg.maxPriceDivergenceBps > 1000
                || _cfg.maxSlippageBps == 0 || _cfg.maxSlippageBps > 500 || _cfg.maxSpotSlippageBps == 0
                || _cfg.maxSpotSlippageBps > 500 || _cfg.cgSpotPoolCapBps == 0 || _cfg.cgSpotPoolCapBps > 2000
                || _cfg.hcDepthCapBps == 0 || _cfg.hcDepthCapBps > 5000 || _cfg.minMarginRatioBps < 500
                || _cfg.minMarginRatioBps > 5000
        ) {
            revert InvalidRiskConfig();
        }
        riskConfig = _cfg;
    }

    function setAdapters(address _el1Read, address _coreWriter) external onlyOwner {
        if (hedgeState == HedgeState.PENDING_HEDGE) revert PendingHedgeActive(activeNonce);
        if (hedgeState == HedgeState.DELEVERAGING) revert DeleveragingActive(activeNonce);
        if (_el1Read == address(0) || _coreWriter == address(0)) revert ZeroAddress();
        el1Read = IEL1Read(_el1Read);
        coreWriter = IElysiumCoreWriter(_coreWriter);
        emit AdaptersUpdated(_el1Read, _coreWriter);
    }

    function setSpotRouter(address _spotRouter) external onlyOwner {
        if (_spotRouter == address(0)) revert ZeroAddress();
        spotRouter = ISpotRouter(_spotRouter);
        emit SpotRouterUpdated(_spotRouter);
    }

    function bindHyperCoreAccount(address _hyperCoreAccount, address _registrar) external onlyOwner {
        if (_hyperCoreAccount == address(0) || _registrar == address(0)) revert ZeroAddress();
        hyperCoreAccount = _hyperCoreAccount;
        registrar = _registrar;
        coreWriter.bindAccount(_hyperCoreAccount, _registrar);
    }

    function fundCallbackEscrow() external payable {
        coreWriter.depositCallbackGasEscrow{value: msg.value}();
    }

    function updateCoinGeckoRiskFeed(
        uint256 refPrice,
        uint256 elysiumPoolLiquidityUsd,
        uint256 realizedVol1hBps,
        bool weekendRegime,
        string calldata poolId
    ) external onlyKeeperOrOwner {
        if (refPrice == 0) revert ZeroAmount();
        cgFeed = CoinGeckoRiskFeed({
            refPrice: refPrice,
            elysiumPoolLiquidityUsd: elysiumPoolLiquidityUsd,
            realizedVol1hBps: realizedVol1hBps,
            weekendRegime: weekendRegime,
            updatedAt: uint64(block.timestamp),
            poolId: poolId
        });
        emit CoinGeckoRiskFeedUpdated(refPrice, elysiumPoolLiquidityUsd, realizedVol1hBps, weekendRegime, poolId);
    }

    /// @notice Record realized HyperCore hourly funding settled into the vault, routing performanceFeeBps to feeRecipient.
    function creditFundingYield(uint256 amountUsd) external nonReentrant onlyKeeperOrOwner {
        if (amountUsd == 0) revert ZeroAmount();
        _safeTransferFrom(address(usdc), msg.sender, address(this), amountUsd);

        uint256 feeUsd = (amountUsd * performanceFeeBps) / BPS;
        if (feeUsd > 0 && feeRecipient != address(0)) {
            _safeTransfer(address(usdc), feeRecipient, feeUsd);
            emit PerformanceFeeCollected(feeRecipient, feeUsd);
        }

        uint256 netUsd = amountUsd - feeUsd;
        realizedFundingYieldUsd += netUsd;
        emit FundingYieldCredited(netUsd, totalAssets());
    }

    // ───────────────────────── ERC-4626 Core (Hardened) ─────────────────────────

    function asset() external view returns (address) {
        return address(usdc);
    }

    /// @notice USDC locked inside the vault backing open or pending HyperCore short perp margin.
    function reservedPerpMarginUsd() public view returns (uint256) {
        return shortPerpNotionalUsd + unhedgedDeltaUsd;
    }

    function idleUsdc() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        uint256 reserved = totalClaimableRedeemUsdc + reservedPerpMarginUsd();
        return bal > reserved ? bal - reserved : 0;
    }

    /// @notice Mark-to-market live NAV excluding claimable redemption liabilities while preserving perp margin USDC.
    function totalAssets() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        uint256 nav = bal > totalClaimableRedeemUsdc ? bal - totalClaimableRedeemUsdc : 0;

        uint256 stockBal = spotStock.balanceOf(address(this));
        if (stockBal > 0) {
            IEL1Read.MarketSnapshot memory snap = el1Read.getMarketSnapshot(perpAssetId);
            if (snap.spotPx > 0) {
                nav += (stockBal * snap.spotPx) / (_stockUnit * 100);
            } else {
                nav += spotNotionalUsd;
            }
        }

        if (shortPerpNotionalUsd > 0 && hyperCoreAccount != address(0)) {
            IEL1Read.AccountPosition memory pos = el1Read.getAccountPosition(perpAssetId, hyperCoreAccount);
            if (pos.unrealizedPnlUsd > 0) {
                nav += uint256(pos.unrealizedPnlUsd);
            } else if (pos.unrealizedPnlUsd < 0) {
                uint256 loss = uint256(-pos.unrealizedPnlUsd);
                nav = nav > loss ? nav - loss : 0;
            }
        }

        return nav;
    }

    /// @notice Round DOWN (vault-favorable on deposit). Virtual offset blocks first-depositor inflation attacks.
    function convertToShares(uint256 assets) public view returns (uint256) {
        return (assets * (totalSupply + VIRTUAL_SHARES)) / (totalAssets() + VIRTUAL_ASSETS);
    }

    /// @notice Round DOWN (vault-favorable on redeem), strictly capped at live totalAssets() to prevent dust lockup.
    function convertToAssets(uint256 shares) public view returns (uint256) {
        uint256 nav = totalAssets();
        uint256 raw = (shares * (nav + VIRTUAL_ASSETS)) / (totalSupply + VIRTUAL_SHARES);
        return raw > nav ? nav : raw;
    }

    function previewDeposit(uint256 assets) public view returns (uint256) {
        return convertToShares(assets);
    }

    function previewRedeem(uint256 shares) public view returns (uint256) {
        return convertToAssets(shares);
    }

    /// @notice Round UP (vault-favorable on withdraw).
    function previewWithdraw(uint256 assets) public view returns (uint256) {
        return _mulDivUp(assets, totalSupply + VIRTUAL_SHARES, totalAssets() + VIRTUAL_ASSETS);
    }

    function deposit(uint256 assets, address receiver) external nonReentrant whenNotPaused returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        if (receiver == address(0)) revert ZeroAddress();
        shares = previewDeposit(assets);
        if (shares == 0) revert ZeroAmount();
        _safeTransferFrom(address(usdc), msg.sender, address(this), assets);
        _mint(receiver, shares);
        emit Deposit(msg.sender, receiver, assets, shares);
    }

    function withdraw(uint256 assets, address receiver, address shareOwner)
        external
        nonReentrant
        returns (uint256 shares)
    {
        if (assets == 0) revert ZeroAmount();
        if (receiver == address(0)) revert ZeroAddress();
        if (assets > idleUsdc()) revert InsufficientIdleLiquidity();

        shares = previewWithdraw(assets);
        if (msg.sender != shareOwner) {
            uint256 allowed = allowance[shareOwner][msg.sender];
            if (allowed != type(uint256).max) {
                if (allowed < shares) revert InsufficientAllowance();
                unchecked {
                    allowance[shareOwner][msg.sender] = allowed - shares;
                }
            }
        }
        _burn(shareOwner, shares);
        _safeTransfer(address(usdc), receiver, assets);
        emit Withdraw(msg.sender, receiver, shareOwner, assets, shares);
    }

    function redeem(uint256 shares, address receiver, address shareOwner)
        external
        nonReentrant
        returns (uint256 assets)
    {
        if (shares == 0) revert ZeroAmount();
        if (receiver == address(0)) revert ZeroAddress();
        assets = previewRedeem(shares);
        if (assets > idleUsdc()) revert InsufficientIdleLiquidity();

        if (msg.sender != shareOwner) {
            uint256 allowed = allowance[shareOwner][msg.sender];
            if (allowed != type(uint256).max) {
                if (allowed < shares) revert InsufficientAllowance();
                unchecked {
                    allowance[shareOwner][msg.sender] = allowed - shares;
                }
            }
        }
        _burn(shareOwner, shares);
        _safeTransfer(address(usdc), receiver, assets);
        emit Withdraw(msg.sender, receiver, shareOwner, assets, shares);
    }

    // ───────────────────────── ERC-7540 Async Withdrawal Queue ─────────────────────────

    function requestRedeem(uint256 shares) external nonReentrant {
        if (shares == 0) revert ZeroAmount();
        _transfer(msg.sender, address(this), shares);
        pendingRedeemShares[msg.sender] += shares;
        totalPendingRedeemShares += shares;
        emit RedeemRequested(msg.sender, shares);
    }

    function fulfillRedemptions(address[] calldata users) external nonReentrant onlyKeeperOrOwner {
        for (uint256 i = 0; i < users.length; i++) {
            address user = users[i];
            uint256 shares = pendingRedeemShares[user];
            if (shares == 0) continue;

            uint256 assets = convertToAssets(shares);
            if (assets > idleUsdc()) revert InsufficientIdleLiquidity();

            pendingRedeemShares[user] = 0;
            totalPendingRedeemShares -= shares;
            _burn(address(this), shares);

            claimableRedeemUsdc[user] += assets;
            totalClaimableRedeemUsdc += assets;
            emit RedeemFulfilled(user, shares, assets);
        }
    }

    function claimRedeem(address receiver) external nonReentrant returns (uint256 assets) {
        if (receiver == address(0)) revert ZeroAddress();
        assets = claimableRedeemUsdc[msg.sender];
        if (assets == 0) revert ZeroAmount();

        claimableRedeemUsdc[msg.sender] = 0;
        totalClaimableRedeemUsdc -= assets;
        _safeTransfer(address(usdc), receiver, assets);
        emit RedeemClaimed(msg.sender, receiver, assets);
    }

    // ───────────────────────── Precompile + CoinGecko Decision Engine ─────────────────────────

    /// @notice Returns true when all live freshness, divergence, basis, slippage, escrow, and liquidity caps pass.
    function isHealthyForAllocation() external view returns (bool) {
        if (paused) return false;
        if (hedgeState != HedgeState.IDLE && hedgeState != HedgeState.HEDGED) return false;
        if (hyperCoreAccount == address(0)) return false;

        IEL1Read.MarketSnapshot memory snap = el1Read.getMarketSnapshot(perpAssetId);
        bool freshEl1 = snap.hcBlockHeight > 0 && block.timestamp >= snap.hcTimestamp
            && (block.timestamp - snap.hcTimestamp) <= riskConfig.maxFreshnessAgeSec;
        bool freshCg = cgFeed.updatedAt > 0 && block.timestamp >= cgFeed.updatedAt
            && (block.timestamp - cgFeed.updatedAt) <= riskConfig.maxCoinGeckoAgeSec;
        if (!freshEl1 || !freshCg) return false;

        uint256 divBps = _absDiffBps(snap.oraclePx, cgFeed.refPrice);
        if (divBps > riskConfig.maxPriceDivergenceBps) return false;

        uint256 basisBps = 0;
        if (snap.oraclePx > 0 && snap.markPx > snap.oraclePx) {
            basisBps = ((snap.markPx - snap.oraclePx) * BPS) / snap.oraclePx;
        }
        uint256 baseMinBasis = cgFeed.weekendRegime ? riskConfig.minBasisWeekendBps : riskConfig.minBasisNormalBps;
        uint256 reqBasis = baseMinBasis + (cgFeed.realizedVol1hBps / 10);
        if (basisBps < reqBasis) return false;

        if (snap.expectedSlippageBps > riskConfig.maxSlippageBps) return false;
        if (coreWriter.callbackGasEscrow(address(this)) < riskConfig.minCallbackEscrowWei) return false;

        uint256 cgCap = (cgFeed.elysiumPoolLiquidityUsd * riskConfig.cgSpotPoolCapBps) / BPS;
        uint256 hcCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
        return cgCap > 0 && hcCap > 0;
    }

    function previewRebalance() public view returns (RebalancePlan memory plan) {
        IEL1Read.MarketSnapshot memory snap = el1Read.getMarketSnapshot(perpAssetId);
        uint256 idle = idleUsdc();
        uint256 rawDeployable = idle / 2; // 50% spot leg, 50% reserved as HyperCore short margin buffer

        uint256 cgCap = (cgFeed.elysiumPoolLiquidityUsd * riskConfig.cgSpotPoolCapBps) / BPS;
        uint256 hcCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;

        uint256 effective = rawDeployable;
        string memory constraint = "AVAILABLE_CAPITAL";

        if (cgCap < effective) {
            effective = cgCap;
            constraint = "COINGECKO_SPOT_LIQUIDITY";
        }
        if (hcCap < effective) {
            effective = hcCap;
            constraint = "EL1READ_HYPERCORE_DEPTH";
        }

        // Adverse toxic flow imbalance (heavy selling pressure when shorting) scales leg size down 25%
        if (snap.flowImbalanceBps < -4000 && effective > 0) {
            effective = (effective * 7500) / BPS;
            constraint = "SLIPPAGE_SCALED";
        }

        uint256 basisBps = 0;
        if (snap.oraclePx > 0 && snap.markPx > snap.oraclePx) {
            basisBps = ((snap.markPx - snap.oraclePx) * BPS) / snap.oraclePx;
        }

        uint256 baseMinBasis = cgFeed.weekendRegime ? riskConfig.minBasisWeekendBps : riskConfig.minBasisNormalBps;
        uint256 volAddOn = cgFeed.realizedVol1hBps / 10;
        uint256 reqBasis = baseMinBasis + volAddOn;

        uint256 divBps = _absDiffBps(snap.oraclePx, cgFeed.refPrice);

        bool freshEl1 = snap.hcBlockHeight > 0 && block.timestamp >= snap.hcTimestamp
            && (block.timestamp - snap.hcTimestamp) <= riskConfig.maxFreshnessAgeSec;
        bool freshCg = cgFeed.updatedAt > 0 && block.timestamp >= cgFeed.updatedAt
            && (block.timestamp - cgFeed.updatedAt) <= riskConfig.maxCoinGeckoAgeSec;
        bool escrowOk = coreWriter.callbackGasEscrow(address(this)) >= riskConfig.minCallbackEscrowWei;
        bool stateOk = hedgeState == HedgeState.IDLE || hedgeState == HedgeState.HEDGED;

        bool canExec = !paused && stateOk && escrowOk && freshEl1 && freshCg
            && divBps <= riskConfig.maxPriceDivergenceBps && basisBps >= reqBasis
            && snap.expectedSlippageBps <= riskConfig.maxSlippageBps && effective > 0;

        plan = RebalancePlan({
            canExecute: canExec,
            rawDeployableUsd: rawDeployable,
            cgSpotCapUsd: cgCap,
            hcDepthCapUsd: hcCap,
            effectiveLegUsd: effective,
            basisBps: basisBps,
            requiredMinBasisBps: reqBasis,
            divergenceBps: divBps,
            slippageBps: snap.expectedSlippageBps,
            bindingConstraint: constraint
        });
    }

    function rebalance() external nonReentrant whenNotPaused onlyKeeperOrOwner returns (uint256 nonce) {
        if (hyperCoreAccount == address(0)) revert AccountNotBound();
        if (hedgeState == HedgeState.DELEVERAGING) revert DeleveragingActive(activeNonce);
        if (hedgeState == HedgeState.PENDING_HEDGE || hedgeState == HedgeState.PARTIAL_UNHEDGED) {
            revert PendingHedgeActive(activeNonce);
        }

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.MarketSnapshot memory snap = _requireFreshSnapshot();
        _requireFreshCoinGecko();

        uint256 divBps = _absDiffBps(snap.oraclePx, cgFeed.refPrice);
        if (divBps > riskConfig.maxPriceDivergenceBps) {
            revert SequencerPriceDivergence(divBps, riskConfig.maxPriceDivergenceBps);
        }

        RebalancePlan memory plan = previewRebalance();
        if (plan.basisBps < plan.requiredMinBasisBps) {
            revert BasisBelowThreshold(plan.basisBps, plan.requiredMinBasisBps);
        }
        if (snap.expectedSlippageBps > riskConfig.maxSlippageBps) {
            revert SlippageTooHigh(snap.expectedSlippageBps, riskConfig.maxSlippageBps);
        }
        if (plan.effectiveLegUsd == 0) revert ZeroAmount();

        // Leg 1: Buy tokenized stock via ISpotRouter with strict oracle-anchored slippage floor
        uint256 minStockOut = _minStockOutForUsdc(plan.effectiveLegUsd, snap.spotPx);
        _safeApprove(address(usdc), address(spotRouter), plan.effectiveLegUsd);
        uint256 stockOut = spotRouter.swapUsdcForStock(plan.effectiveLegUsd, minStockOut);
        spotNotionalUsd += plan.effectiveLegUsd;

        // Leg 2: Emit 1x short HIP-3 perp intent via ElysiumCoreWriter (async)
        uint256 limitPx = (snap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
        nonce = _emitAndTrack(false, false, plan.effectiveLegUsd, limitPx, INTENT_OPEN);

        unhedgedDeltaUsd += plan.effectiveLegUsd;
        hedgeState = HedgeState.PENDING_HEDGE;

        emit RebalanceExecuted(
            nonce,
            plan.effectiveLegUsd,
            stockOut,
            plan.cgSpotCapUsd,
            plan.hcDepthCapUsd,
            plan.basisBps,
            plan.bindingConstraint
        );
    }

    /// @notice Retry opening the remaining short perp delta after a partial or failed HyperCore callback.
    function retryUnhedgedDelta() external nonReentrant whenNotPaused onlyKeeperOrOwner returns (uint256 nonce) {
        if (hedgeState != HedgeState.PARTIAL_UNHEDGED || unhedgedDeltaUsd == 0) revert InvalidState();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.MarketSnapshot memory snap = _requireFreshSnapshot();
        if (snap.expectedSlippageBps > riskConfig.maxSlippageBps) {
            revert SlippageTooHigh(snap.expectedSlippageBps, riskConfig.maxSlippageBps);
        }

        uint256 hcCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
        uint256 legUsd = unhedgedDeltaUsd;
        if (hcCap > 0 && hcCap < legUsd) {
            legUsd = hcCap;
        }
        if (legUsd == 0) revert ZeroAmount();

        uint256 limitPx = (snap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
        nonce = _emitAndTrack(false, false, legUsd, limitPx, INTENT_RETRY_HEDGE);
        hedgeState = HedgeState.PENDING_HEDGE;

        emit HedgeRetryExecuted(nonce, legUsd);
    }

    /// @notice Unwind spot + short leg on negative funding bleed (mark < oracle) or to satisfy queued redemptions.
    function unwindPosition(uint256 targetUsd) external nonReentrant onlyKeeperOrOwner returns (uint256 nonce) {
        if (hedgeState != HedgeState.HEDGED && hedgeState != HedgeState.PARTIAL_UNHEDGED) revert InvalidState();
        if (shortPerpNotionalUsd == 0) revert ZeroAmount();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.MarketSnapshot memory snap = _requireFreshSnapshot();
        bool negativeBasis = snap.oraclePx > 0 && snap.markPx < snap.oraclePx;
        if (!negativeBasis && totalPendingRedeemShares == 0) revert UnwindNotPermitted();

        uint256 sliceUsd = targetUsd == 0 || targetUsd > shortPerpNotionalUsd ? shortPerpNotionalUsd : targetUsd;
        uint256 hcCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
        if (hcCap > 0 && hcCap < sliceUsd) {
            sliceUsd = hcCap;
        }
        if (sliceUsd == 0) revert ZeroAmount();

        uint256 usdcRecovered = _sellSpotSlice(sliceUsd, snap.spotPx);

        uint256 limitPx = (snap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
        nonce = _emitAndTrack(true, true, sliceUsd, limitPx, INTENT_UNWIND);
        hedgeState = HedgeState.DELEVERAGING;

        emit PositionUnwound(nonce, sliceUsd, usdcRecovered);
    }

    // ───────────────────────── Idempotent Async Callback ─────────────────────────

    function onHyperCoreOrderResult(
        uint256 nonce,
        bool filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8 statusCode
    ) external override nonReentrant {
        if (msg.sender != address(coreWriter)) revert UnauthorizedCallback();
        if (!pendingIntentExists[nonce]) revert UnknownCallbackNonce(nonce);
        if (processedNonces[nonce]) revert DuplicateCallbackNonce(nonce);
        processedNonces[nonce] = true;

        uint256 expected = pendingIntentNotional[nonce];
        uint8 kind = pendingIntentKind[nonce];

        if (kind == INTENT_DELEVERAGE || kind == INTENT_UNWIND) {
            uint256 effectiveFill = filledNotionalUsd > expected ? expected : filledNotionalUsd;
            if (filled && effectiveFill > 0) {
                shortPerpNotionalUsd =
                    effectiveFill >= shortPerpNotionalUsd ? 0 : shortPerpNotionalUsd - effectiveFill;
            }
            if (shortPerpNotionalUsd == 0 && unhedgedDeltaUsd == 0) {
                hedgeState = HedgeState.IDLE;
            } else if (unhedgedDeltaUsd > 0) {
                hedgeState = HedgeState.PARTIAL_UNHEDGED;
            } else {
                hedgeState = HedgeState.HEDGED;
            }
        } else {
            // INTENT_OPEN or INTENT_RETRY_HEDGE (cap over-fill strictly to expected intent notional)
            uint256 effectiveFill = filledNotionalUsd > expected ? expected : filledNotionalUsd;
            if (filled && effectiveFill > 0) {
                shortPerpNotionalUsd += effectiveFill;
                unhedgedDeltaUsd = effectiveFill >= unhedgedDeltaUsd ? 0 : unhedgedDeltaUsd - effectiveFill;
                hedgeState = unhedgedDeltaUsd == 0 ? HedgeState.HEDGED : HedgeState.PARTIAL_UNHEDGED;
            } else {
                hedgeState = HedgeState.PARTIAL_UNHEDGED;
            }
        }

        emit HedgeCallbackReconciled(nonce, filled, filledNotionalUsd, avgFillPx, statusCode, hedgeState, unhedgedDeltaUsd);
    }

    // ───────────────────────── 100ms Margin Guard & Auto-Deleverage ─────────────────────────

    function checkAndDeleverage() external nonReentrant onlyKeeperOrOwner returns (uint256 nonce) {
        if (hedgeState == HedgeState.PENDING_HEDGE) revert PendingHedgeActive(activeNonce);
        if (hedgeState == HedgeState.DELEVERAGING) revert DeleveragingActive(activeNonce);
        if (shortPerpNotionalUsd == 0) revert ZeroAmount();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.AccountPosition memory pos = el1Read.getAccountPosition(perpAssetId, hyperCoreAccount);
        if (
            pos.hcBlockHeight == 0 || block.timestamp < pos.hcTimestamp
                || (block.timestamp - pos.hcTimestamp) > riskConfig.maxFreshnessAgeSec
        ) {
            revert StalePrecompileData();
        }
        if (pos.marginRatioBps >= riskConfig.minMarginRatioBps) {
            revert MarginHealthy(pos.marginRatioBps, riskConfig.minMarginRatioBps);
        }

        IEL1Read.MarketSnapshot memory snap = el1Read.getMarketSnapshot(perpAssetId);
        uint256 hcCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
        uint256 sliceUsd = shortPerpNotionalUsd / 2;
        if (hcCap > 0 && hcCap < sliceUsd) {
            sliceUsd = hcCap;
        }
        if (sliceUsd == 0) sliceUsd = shortPerpNotionalUsd;

        uint256 usdcRecovered = _sellSpotSlice(sliceUsd, snap.spotPx);

        uint256 limitPx = (snap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
        nonce = _emitAndTrack(true, true, sliceUsd, limitPx, INTENT_DELEVERAGE);
        hedgeState = HedgeState.DELEVERAGING;

        emit AutoDeleverageTriggered(nonce, pos.marginRatioBps, sliceUsd, usdcRecovered);
    }

    // ───────────────────────── Internal Helpers ─────────────────────────

    function _requireFreshSnapshot() internal view returns (IEL1Read.MarketSnapshot memory snap) {
        snap = el1Read.getMarketSnapshot(perpAssetId);
        if (
            snap.hcBlockHeight == 0 || block.timestamp < snap.hcTimestamp
                || (block.timestamp - snap.hcTimestamp) > riskConfig.maxFreshnessAgeSec
        ) {
            revert StalePrecompileData();
        }
    }

    function _requireFreshCoinGecko() internal view {
        if (
            cgFeed.updatedAt == 0 || block.timestamp < cgFeed.updatedAt
                || (block.timestamp - cgFeed.updatedAt) > riskConfig.maxCoinGeckoAgeSec
        ) {
            revert StaleCoinGeckoFeed();
        }
    }

    function _emitAndTrack(bool isBuy, bool reduceOnly, uint256 notionalUsd, uint256 limitPx, uint8 kind)
        internal
        returns (uint256 nonce)
    {
        nonce = coreWriter.emitOrderIntent(
            IElysiumCoreWriter.OrderIntent({
                assetId: perpAssetId,
                isBuy: isBuy,
                reduceOnly: reduceOnly,
                notionalUsd: notionalUsd,
                limitPx: limitPx,
                maxSlippageBps: riskConfig.maxSlippageBps
            })
        );
        activeNonce = nonce;
        pendingIntentExists[nonce] = true;
        pendingIntentNotional[nonce] = notionalUsd;
        pendingIntentKind[nonce] = kind;
    }

    function _sellSpotSlice(uint256 sliceUsd, uint256 spotPx1e8) internal returns (uint256 usdcRecovered) {
        uint256 stockBal = spotStock.balanceOf(address(this));
        uint256 totalSpotExp = shortPerpNotionalUsd + unhedgedDeltaUsd;
        uint256 stockToSell = totalSpotExp > 0 ? (stockBal * sliceUsd) / totalSpotExp : stockBal;
        if (stockToSell > stockBal) stockToSell = stockBal;

        if (stockToSell > 0) {
            uint256 minUsdcOut = _minUsdcOutForStock(stockToSell, spotPx1e8);
            _safeApprove(address(spotStock), address(spotRouter), stockToSell);
            usdcRecovered = spotRouter.swapStockForUsdc(stockToSell, minUsdcOut);
            if (stockToSell >= stockBal) {
                spotNotionalUsd = 0;
            } else {
                spotNotionalUsd = sliceUsd >= spotNotionalUsd ? 0 : spotNotionalUsd - sliceUsd;
            }
        } else {
            spotNotionalUsd = 0;
        }
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert SafeERC20Failed();
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert SafeERC20Failed();
    }

    function _safeApprove(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x095ea7b3, spender, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert SafeERC20Failed();
    }

    function _minStockOutForUsdc(uint256 usdcIn, uint256 spotPx1e8) internal view returns (uint256) {
        uint256 hiPx = spotPx1e8 >= cgFeed.refPrice ? spotPx1e8 : cgFeed.refPrice;
        if (hiPx == 0) return 0;
        uint256 idealStock = (usdcIn * _stockUnit * 100) / hiPx;
        return (idealStock * (BPS - riskConfig.maxSpotSlippageBps)) / BPS;
    }

    function _minUsdcOutForStock(uint256 stockIn, uint256 spotPx1e8) internal view returns (uint256) {
        uint256 loPx = (cgFeed.refPrice > 0 && cgFeed.refPrice < spotPx1e8) ? cgFeed.refPrice : spotPx1e8;
        if (loPx == 0) return 0;
        uint256 idealUsdc = (stockIn * loPx) / (_stockUnit * 100);
        return (idealUsdc * (BPS - riskConfig.maxSpotSlippageBps)) / BPS;
    }

    function _absDiffBps(uint256 a, uint256 b) internal pure returns (uint256) {
        if (b == 0) return BPS;
        uint256 diff = a >= b ? a - b : b - a;
        return (diff * BPS) / b;
    }

    function _mulDivUp(uint256 x, uint256 y, uint256 d) internal pure returns (uint256) {
        uint256 p = x * y;
        return p == 0 ? 0 : ((p - 1) / d) + 1;
    }

    receive() external payable {}
}
