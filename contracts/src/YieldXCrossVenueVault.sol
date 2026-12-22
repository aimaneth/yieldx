// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MinimalERC20} from "./base/MinimalERC20.sol";
import {ReentrancyGuard} from "./base/ReentrancyGuard.sol";
import {IEL1Read} from "./interfaces/IEL1Read.sol";
import {IElysiumCoreWriter, IHyperCoreCallback} from "./interfaces/IElysiumCoreWriter.sol";

/// @title YieldXCrossVenueVault
/// @notice Hardened ERC-4626 + ERC-7540 Cross-HIP-3 Perp-to-Perp Funding Arbitrage Vault.
/// @dev Pairs 1x Long on longAssetId (lower/negative funding venue) with 1x Short on shortAssetId
///      (higher funding venue) via EL1Read + ElysiumCoreWriter. Requires ZERO tokenized spot pool.
contract YieldXCrossVenueVault is MinimalERC20, ReentrancyGuard, IHyperCoreCallback {
    uint256 private constant BPS = 10_000;
    uint256 private constant VIRTUAL_SHARES = 1e6;
    uint256 private constant VIRTUAL_ASSETS = 1e6;
    uint256 public constant MAX_PERFORMANCE_FEE_BPS = 2000; // 20% hard cap

    uint8 private constant INTENT_OPEN = 0;
    uint8 private constant INTENT_DELEVERAGE = 1;
    uint8 private constant INTENT_RETRY = 2;
    uint8 private constant INTENT_UNWIND = 3;

    enum ArbState {
        IDLE,
        PENDING_PAIR,
        HEDGED,
        ONE_LEG_EXPOSED,
        DELEVERAGING
    }

    struct ArbRiskConfig {
        uint64 maxFreshnessAgeSec; // default 5s, bounded [1, 60]
        uint256 maxVenueMarkSpreadBps; // default 150 bps (1.50%), bounded [1, 500]
        uint256 minBasisSpreadBps; // default 15 bps, bounded [1, 1000]
        uint256 maxSlippageBps; // default 50 bps, bounded [1, 500]
        uint256 hcDepthCapBps; // default 2500 bps (25% of min +-25bps depth), bounded [1, 5000]
        uint256 minMarginRatioBps; // default 1500 bps (15%), bounded [500, 5000]
        uint256 minCallbackEscrowWei; // default 0.002 ether (2 intents)
    }

    struct ArbPlan {
        bool canExecute;
        uint256 rawDeployableUsd;
        uint256 dualDepthCapUsd;
        uint256 effectiveLegUsd;
        uint256 venueMarkSpreadBps;
        uint256 netBasisSpreadBps;
        uint256 longSlippageBps;
        uint256 shortSlippageBps;
    }

    // Immutables & swappable adapters
    MinimalERC20 public immutable usdc;
    uint32 public immutable longAssetId;
    uint32 public immutable shortAssetId;
    IEL1Read public el1Read;
    IElysiumCoreWriter public coreWriter;

    // Governance & security
    address public owner;
    address public pendingOwner;
    address public keeper;
    address public hyperCoreAccount;
    address public registrar;
    address public feeRecipient;
    uint256 public performanceFeeBps = 1000; // 10% of realized positive funding yield
    bool public paused;

    ArbRiskConfig public riskConfig;

    // Dual-leg async state machine
    ArbState public arbState;
    uint256 public longNotionalUsd;
    uint256 public shortNotionalUsd;
    uint256 public pendingOpenNotionalUsd;
    uint256 public activePendingIntents;
    uint256 public realizedFundingYieldUsd;

    mapping(uint256 => bool) public processedNonces;
    mapping(uint256 => bool) public pendingIntentExists;
    mapping(uint256 => bool) public pendingIntentIsLong;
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
    event ArbPairEmitted(
        uint256 indexed longNonce, uint256 indexed shortNonce, uint256 effectiveLegUsd, uint256 netBasisSpreadBps
    );
    event ExposedLegRetried(uint256 indexed nonce, bool isLong, uint256 notionalUsd);
    event DualAutoDeleverageTriggered(
        uint256 indexed longNonce,
        uint256 indexed shortNonce,
        uint256 longMarginRatioBps,
        uint256 shortMarginRatioBps,
        uint256 sliceUsd
    );
    event ArbPositionUnwound(uint256 indexed longNonce, uint256 indexed shortNonce, uint256 sliceUsd);
    event ArbCallbackReconciled(
        uint256 indexed nonce,
        bool isLong,
        bool filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8 statusCode,
        ArbState newState
    );
    event FundingYieldCredited(uint256 netAmountUsd, uint256 totalAssetsAfter);
    event PerformanceFeeCollected(address indexed recipient, uint256 feeUsd);
    event AdaptersUpdated(address el1Read, address coreWriter);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event Paused(address indexed account);
    event Unpaused(address indexed account);

    // Custom errors
    error NotOwner();
    error NotPendingOwner();
    error NotKeeperOrOwner();
    error ZeroAddress();
    error ZeroAmount();
    error IdenticalVenues();
    error VaultPaused();
    error AccountNotBound();
    error InvalidRiskConfig();
    error InvalidFee();
    error InvalidState();
    error UnwindNotPermitted();
    error StalePrecompileData();
    error VenueMarkSpreadTooWide(uint256 spreadBps, uint256 maxAllowedBps);
    error SpreadBelowThreshold(uint256 spreadBps, uint256 minRequiredBps);
    error SlippageTooHigh(uint256 slippageBps, uint256 maxAllowedBps);
    error InsufficientCallbackEscrow(uint256 currentWei, uint256 requiredWei);
    error PendingPairActive();
    error DeleveragingActive();
    error UnauthorizedCallback();
    error UnknownCallbackNonce(uint256 nonce);
    error DuplicateCallbackNonce(uint256 nonce);
    error MarginHealthy(uint256 longMarginBps, uint256 shortMarginBps, uint256 minMarginBps);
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
        address _el1Read,
        address _coreWriter,
        uint32 _longAssetId,
        uint32 _shortAssetId,
        string memory _shareName,
        string memory _shareSymbol
    ) MinimalERC20(_shareName, _shareSymbol, 6) {
        if (_usdc == address(0) || _el1Read == address(0) || _coreWriter == address(0)) revert ZeroAddress();
        if (_longAssetId == _shortAssetId) revert IdenticalVenues();

        usdc = MinimalERC20(_usdc);
        el1Read = IEL1Read(_el1Read);
        coreWriter = IElysiumCoreWriter(_coreWriter);
        longAssetId = _longAssetId;
        shortAssetId = _shortAssetId;

        owner = msg.sender;
        keeper = msg.sender;
        feeRecipient = msg.sender;
        arbState = ArbState.IDLE;

        riskConfig = ArbRiskConfig({
            maxFreshnessAgeSec: 5,
            maxVenueMarkSpreadBps: 150,
            minBasisSpreadBps: 15,
            maxSlippageBps: 50,
            hcDepthCapBps: 2500,
            minMarginRatioBps: 1500,
            minCallbackEscrowWei: 0.002 ether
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

    function setRiskConfig(ArbRiskConfig calldata _cfg) external onlyOwner {
        if (
            _cfg.maxFreshnessAgeSec == 0 || _cfg.maxFreshnessAgeSec > 60 || _cfg.maxVenueMarkSpreadBps == 0
                || _cfg.maxVenueMarkSpreadBps > 500 || _cfg.minBasisSpreadBps == 0 || _cfg.minBasisSpreadBps > 1000
                || _cfg.maxSlippageBps == 0 || _cfg.maxSlippageBps > 500 || _cfg.hcDepthCapBps == 0
                || _cfg.hcDepthCapBps > 5000 || _cfg.minMarginRatioBps < 500 || _cfg.minMarginRatioBps > 5000
        ) {
            revert InvalidRiskConfig();
        }
        riskConfig = _cfg;
    }

    function setAdapters(address _el1Read, address _coreWriter) external onlyOwner {
        if (arbState == ArbState.PENDING_PAIR) revert PendingPairActive();
        if (arbState == ArbState.DELEVERAGING) revert DeleveragingActive();
        if (_el1Read == address(0) || _coreWriter == address(0)) revert ZeroAddress();
        el1Read = IEL1Read(_el1Read);
        coreWriter = IElysiumCoreWriter(_coreWriter);
        emit AdaptersUpdated(_el1Read, _coreWriter);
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

    /// @notice USDC collateral locked inside the vault backing open and pending perpetual legs on both venues.
    function reservedMarginUsd() public view returns (uint256) {
        return longNotionalUsd + shortNotionalUsd + pendingOpenNotionalUsd;
    }

    function idleUsdc() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        uint256 reserved = totalClaimableRedeemUsdc + reservedMarginUsd();
        return bal > reserved ? bal - reserved : 0;
    }

    /// @notice Mark-to-market live NAV combining vault USDC (excluding claimable liabilities) and signed unrealized PnL from both venues.
    function totalAssets() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        uint256 nav = bal > totalClaimableRedeemUsdc ? bal - totalClaimableRedeemUsdc : 0;
        if (hyperCoreAccount != address(0) && (longNotionalUsd > 0 || shortNotionalUsd > 0)) {
            int256 combinedPnl = 0;
            if (longNotionalUsd > 0) {
                combinedPnl += el1Read.getAccountPosition(longAssetId, hyperCoreAccount).unrealizedPnlUsd;
            }
            if (shortNotionalUsd > 0) {
                combinedPnl += el1Read.getAccountPosition(shortAssetId, hyperCoreAccount).unrealizedPnlUsd;
            }
            if (combinedPnl > 0) {
                nav += uint256(combinedPnl);
            } else if (combinedPnl < 0) {
                uint256 loss = uint256(-combinedPnl);
                nav = nav > loss ? nav - loss : 0;
            }
        }
        return nav;
    }

    function convertToShares(uint256 assets) public view returns (uint256) {
        return (assets * (totalSupply + VIRTUAL_SHARES)) / (totalAssets() + VIRTUAL_ASSETS);
    }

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
        _spendAllowanceIfNeeded(shareOwner, shares);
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

        _spendAllowanceIfNeeded(shareOwner, shares);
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

    // ───────────────────────── Dual-Venue Decision Engine ─────────────────────────

    function previewArbRebalance() public view returns (ArbPlan memory plan) {
        IEL1Read.MarketSnapshot memory longSnap = el1Read.getMarketSnapshot(longAssetId);
        IEL1Read.MarketSnapshot memory shortSnap = el1Read.getMarketSnapshot(shortAssetId);

        uint256 rawDeployable = idleUsdc() / 2;
        uint256 minDepth = longSnap.depthWithin25BpsUsd < shortSnap.depthWithin25BpsUsd
            ? longSnap.depthWithin25BpsUsd
            : shortSnap.depthWithin25BpsUsd;
        uint256 dualCap = (minDepth * riskConfig.hcDepthCapBps) / BPS;
        uint256 effective = rawDeployable < dualCap ? rawDeployable : dualCap;

        uint256 venueSpreadBps = _absDiffBps(shortSnap.markPx, longSnap.markPx);
        int256 longBasis = _signedBasisBps(longSnap.markPx, longSnap.oraclePx);
        int256 shortBasis = _signedBasisBps(shortSnap.markPx, shortSnap.oraclePx);
        uint256 netBasisSpread = shortBasis > longBasis ? uint256(shortBasis - longBasis) : 0;

        bool freshLong = _isFreshSnapshot(longSnap);
        bool freshShort = _isFreshSnapshot(shortSnap);
        bool escrowOk = coreWriter.callbackGasEscrow(address(this)) >= riskConfig.minCallbackEscrowWei;
        bool stateOk = arbState == ArbState.IDLE || arbState == ArbState.HEDGED;

        bool canExec = !paused && stateOk && escrowOk && freshLong && freshShort
            && venueSpreadBps <= riskConfig.maxVenueMarkSpreadBps && netBasisSpread >= riskConfig.minBasisSpreadBps
            && longSnap.expectedSlippageBps <= riskConfig.maxSlippageBps
            && shortSnap.expectedSlippageBps <= riskConfig.maxSlippageBps && effective > 0;

        plan = ArbPlan({
            canExecute: canExec,
            rawDeployableUsd: rawDeployable,
            dualDepthCapUsd: dualCap,
            effectiveLegUsd: effective,
            venueMarkSpreadBps: venueSpreadBps,
            netBasisSpreadBps: netBasisSpread,
            longSlippageBps: longSnap.expectedSlippageBps,
            shortSlippageBps: shortSnap.expectedSlippageBps
        });
    }

    function rebalancePair()
        external
        nonReentrant
        whenNotPaused
        onlyKeeperOrOwner
        returns (uint256 longNonce, uint256 shortNonce)
    {
        if (hyperCoreAccount == address(0)) revert AccountNotBound();
        if (arbState == ArbState.DELEVERAGING) revert DeleveragingActive();
        if (arbState == ArbState.PENDING_PAIR || arbState == ArbState.ONE_LEG_EXPOSED) revert PendingPairActive();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.MarketSnapshot memory longSnap = _requireFreshSnapshot(longAssetId);
        IEL1Read.MarketSnapshot memory shortSnap = _requireFreshSnapshot(shortAssetId);

        uint256 venueSpreadBps = _absDiffBps(shortSnap.markPx, longSnap.markPx);
        if (venueSpreadBps > riskConfig.maxVenueMarkSpreadBps) {
            revert VenueMarkSpreadTooWide(venueSpreadBps, riskConfig.maxVenueMarkSpreadBps);
        }

        int256 longBasis = _signedBasisBps(longSnap.markPx, longSnap.oraclePx);
        int256 shortBasis = _signedBasisBps(shortSnap.markPx, shortSnap.oraclePx);
        uint256 netBasisSpread = shortBasis > longBasis ? uint256(shortBasis - longBasis) : 0;
        if (netBasisSpread < riskConfig.minBasisSpreadBps) {
            revert SpreadBelowThreshold(netBasisSpread, riskConfig.minBasisSpreadBps);
        }

        if (longSnap.expectedSlippageBps > riskConfig.maxSlippageBps) {
            revert SlippageTooHigh(longSnap.expectedSlippageBps, riskConfig.maxSlippageBps);
        }
        if (shortSnap.expectedSlippageBps > riskConfig.maxSlippageBps) {
            revert SlippageTooHigh(shortSnap.expectedSlippageBps, riskConfig.maxSlippageBps);
        }

        ArbPlan memory plan = previewArbRebalance();
        if (plan.effectiveLegUsd == 0) revert ZeroAmount();

        uint256 longLimitPx = (longSnap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
        uint256 shortLimitPx = (shortSnap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;

        longNonce = _emitAndTrack(longAssetId, true, true, false, plan.effectiveLegUsd, longLimitPx, INTENT_OPEN);
        shortNonce = _emitAndTrack(shortAssetId, false, false, false, plan.effectiveLegUsd, shortLimitPx, INTENT_OPEN);

        activePendingIntents += 2;
        pendingOpenNotionalUsd += plan.effectiveLegUsd * 2;
        arbState = ArbState.PENDING_PAIR;

        emit ArbPairEmitted(longNonce, shortNonce, plan.effectiveLegUsd, netBasisSpread);
    }

    /// @notice Catch up the lagging leg when one venue partially filled or rejected.
    function retryExposedLeg() external nonReentrant whenNotPaused onlyKeeperOrOwner returns (uint256 nonce) {
        if (arbState != ArbState.ONE_LEG_EXPOSED || activePendingIntents != 0 || longNotionalUsd == shortNotionalUsd) {
            revert InvalidState();
        }

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        bool needLong = longNotionalUsd < shortNotionalUsd;
        uint32 assetId = needLong ? longAssetId : shortAssetId;
        uint256 gapUsd = needLong ? shortNotionalUsd - longNotionalUsd : longNotionalUsd - shortNotionalUsd;

        IEL1Read.MarketSnapshot memory snap = _requireFreshSnapshot(assetId);
        if (snap.expectedSlippageBps > riskConfig.maxSlippageBps) {
            revert SlippageTooHigh(snap.expectedSlippageBps, riskConfig.maxSlippageBps);
        }

        uint256 legCap = (snap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
        uint256 notional = legCap > 0 && legCap < gapUsd ? legCap : gapUsd;
        if (notional == 0) revert ZeroAmount();

        uint256 limitPx = needLong
            ? (snap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS
            : (snap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;

        nonce = _emitAndTrack(assetId, needLong, needLong, false, notional, limitPx, INTENT_RETRY);
        activePendingIntents = 1;
        pendingOpenNotionalUsd += notional;
        arbState = ArbState.PENDING_PAIR;

        emit ExposedLegRetried(nonce, needLong, notional);
    }

    /// @notice Orderly unwind when cross-venue basis compresses below threshold or to satisfy queued async redemptions.
    function unwindPosition(uint256 targetUsd)
        external
        nonReentrant
        onlyKeeperOrOwner
        returns (uint256 longNonce, uint256 shortNonce)
    {
        if (arbState != ArbState.HEDGED && arbState != ArbState.ONE_LEG_EXPOSED) revert InvalidState();
        if (longNotionalUsd == 0 && shortNotionalUsd == 0) revert ZeroAmount();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        IEL1Read.MarketSnapshot memory longSnap = _requireFreshSnapshot(longAssetId);
        IEL1Read.MarketSnapshot memory shortSnap = _requireFreshSnapshot(shortAssetId);

        int256 longBasis = _signedBasisBps(longSnap.markPx, longSnap.oraclePx);
        int256 shortBasis = _signedBasisBps(shortSnap.markPx, shortSnap.oraclePx);
        uint256 netBasisSpread = shortBasis > longBasis ? uint256(shortBasis - longBasis) : 0;
        if (netBasisSpread >= riskConfig.minBasisSpreadBps && totalPendingRedeemShares == 0) {
            revert UnwindNotPermitted();
        }

        uint256 sliceUsd = 0;
        if (longNotionalUsd > 0 && shortNotionalUsd > 0) {
            uint256 paired = longNotionalUsd < shortNotionalUsd ? longNotionalUsd : shortNotionalUsd;
            sliceUsd = targetUsd == 0 || targetUsd > paired ? paired : targetUsd;
            uint256 minDepth = longSnap.depthWithin25BpsUsd < shortSnap.depthWithin25BpsUsd
                ? longSnap.depthWithin25BpsUsd
                : shortSnap.depthWithin25BpsUsd;
            uint256 dualCap = (minDepth * riskConfig.hcDepthCapBps) / BPS;
            if (dualCap > 0 && dualCap < sliceUsd) sliceUsd = dualCap;
            if (sliceUsd == 0) revert ZeroAmount();

            uint256 longCloseLimitPx = (longSnap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
            uint256 shortCloseLimitPx = (shortSnap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
            longNonce = _emitAndTrack(longAssetId, true, false, true, sliceUsd, longCloseLimitPx, INTENT_UNWIND);
            shortNonce = _emitAndTrack(shortAssetId, false, true, true, sliceUsd, shortCloseLimitPx, INTENT_UNWIND);
            activePendingIntents += 2;
        } else if (longNotionalUsd > 0) {
            sliceUsd = targetUsd == 0 || targetUsd > longNotionalUsd ? longNotionalUsd : targetUsd;
            uint256 legCap = (longSnap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
            if (legCap > 0 && legCap < sliceUsd) sliceUsd = legCap;
            if (sliceUsd == 0) revert ZeroAmount();
            uint256 longCloseLimitPx = (longSnap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
            longNonce = _emitAndTrack(longAssetId, true, false, true, sliceUsd, longCloseLimitPx, INTENT_UNWIND);
            activePendingIntents += 1;
        } else {
            sliceUsd = targetUsd == 0 || targetUsd > shortNotionalUsd ? shortNotionalUsd : targetUsd;
            uint256 legCap = (shortSnap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
            if (legCap > 0 && legCap < sliceUsd) sliceUsd = legCap;
            if (sliceUsd == 0) revert ZeroAmount();
            uint256 shortCloseLimitPx = (shortSnap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
            shortNonce = _emitAndTrack(shortAssetId, false, true, true, sliceUsd, shortCloseLimitPx, INTENT_UNWIND);
            activePendingIntents += 1;
        }

        arbState = ArbState.DELEVERAGING;
        emit ArbPositionUnwound(longNonce, shortNonce, sliceUsd);
    }

    /// @notice 100ms dual-venue margin guard: reduces BOTH venues symmetrically when paired, or reduces the lone open leg in ONE_LEG_EXPOSED.
    function checkAndDeleverage() external nonReentrant onlyKeeperOrOwner returns (uint256 longNonce, uint256 shortNonce) {
        if (arbState == ArbState.PENDING_PAIR) revert PendingPairActive();
        if (arbState == ArbState.DELEVERAGING) revert DeleveragingActive();
        if (longNotionalUsd == 0 && shortNotionalUsd == 0) revert ZeroAmount();

        uint256 escrowWei = coreWriter.callbackGasEscrow(address(this));
        if (escrowWei < riskConfig.minCallbackEscrowWei) {
            revert InsufficientCallbackEscrow(escrowWei, riskConfig.minCallbackEscrowWei);
        }

        if (longNotionalUsd > 0 && shortNotionalUsd > 0) {
            IEL1Read.AccountPosition memory longPos = el1Read.getAccountPosition(longAssetId, hyperCoreAccount);
            IEL1Read.AccountPosition memory shortPos = el1Read.getAccountPosition(shortAssetId, hyperCoreAccount);
            if (!_isFreshPosition(longPos) || !_isFreshPosition(shortPos)) revert StalePrecompileData();

            if (
                longPos.marginRatioBps >= riskConfig.minMarginRatioBps
                    && shortPos.marginRatioBps >= riskConfig.minMarginRatioBps
            ) {
                revert MarginHealthy(longPos.marginRatioBps, shortPos.marginRatioBps, riskConfig.minMarginRatioBps);
            }

            IEL1Read.MarketSnapshot memory longSnap = el1Read.getMarketSnapshot(longAssetId);
            IEL1Read.MarketSnapshot memory shortSnap = el1Read.getMarketSnapshot(shortAssetId);
            uint256 minDepth = longSnap.depthWithin25BpsUsd < shortSnap.depthWithin25BpsUsd
                ? longSnap.depthWithin25BpsUsd
                : shortSnap.depthWithin25BpsUsd;
            uint256 dualCap = (minDepth * riskConfig.hcDepthCapBps) / BPS;

            uint256 pairedNotional = longNotionalUsd < shortNotionalUsd ? longNotionalUsd : shortNotionalUsd;
            uint256 sliceUsd = pairedNotional / 2;
            if (dualCap > 0 && dualCap < sliceUsd) sliceUsd = dualCap;
            if (sliceUsd == 0) sliceUsd = pairedNotional;

            uint256 longCloseLimitPx = (longSnap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
            uint256 shortCloseLimitPx = (shortSnap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;

            longNonce =
                _emitAndTrack(longAssetId, true, false, true, sliceUsd, longCloseLimitPx, INTENT_DELEVERAGE);
            shortNonce =
                _emitAndTrack(shortAssetId, false, true, true, sliceUsd, shortCloseLimitPx, INTENT_DELEVERAGE);

            activePendingIntents += 2;
            arbState = ArbState.DELEVERAGING;

            emit DualAutoDeleverageTriggered(
                longNonce, shortNonce, longPos.marginRatioBps, shortPos.marginRatioBps, sliceUsd
            );
        } else if (longNotionalUsd > 0) {
            IEL1Read.AccountPosition memory longPos = el1Read.getAccountPosition(longAssetId, hyperCoreAccount);
            if (!_isFreshPosition(longPos)) revert StalePrecompileData();
            if (longPos.marginRatioBps >= riskConfig.minMarginRatioBps) {
                revert MarginHealthy(longPos.marginRatioBps, BPS, riskConfig.minMarginRatioBps);
            }

            IEL1Read.MarketSnapshot memory longSnap = el1Read.getMarketSnapshot(longAssetId);
            uint256 legCap = (longSnap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
            uint256 sliceUsd = longNotionalUsd / 2;
            if (legCap > 0 && legCap < sliceUsd) sliceUsd = legCap;
            if (sliceUsd == 0) sliceUsd = longNotionalUsd;

            uint256 longCloseLimitPx = (longSnap.markPx * (BPS - riskConfig.maxSlippageBps)) / BPS;
            longNonce = _emitAndTrack(longAssetId, true, false, true, sliceUsd, longCloseLimitPx, INTENT_DELEVERAGE);
            activePendingIntents += 1;
            arbState = ArbState.DELEVERAGING;

            emit DualAutoDeleverageTriggered(longNonce, 0, longPos.marginRatioBps, BPS, sliceUsd);
        } else {
            IEL1Read.AccountPosition memory shortPos = el1Read.getAccountPosition(shortAssetId, hyperCoreAccount);
            if (!_isFreshPosition(shortPos)) revert StalePrecompileData();
            if (shortPos.marginRatioBps >= riskConfig.minMarginRatioBps) {
                revert MarginHealthy(BPS, shortPos.marginRatioBps, riskConfig.minMarginRatioBps);
            }

            IEL1Read.MarketSnapshot memory shortSnap = el1Read.getMarketSnapshot(shortAssetId);
            uint256 legCap = (shortSnap.depthWithin25BpsUsd * riskConfig.hcDepthCapBps) / BPS;
            uint256 sliceUsd = shortNotionalUsd / 2;
            if (legCap > 0 && legCap < sliceUsd) sliceUsd = legCap;
            if (sliceUsd == 0) sliceUsd = shortNotionalUsd;

            uint256 shortCloseLimitPx = (shortSnap.markPx * (BPS + riskConfig.maxSlippageBps)) / BPS;
            shortNonce =
                _emitAndTrack(shortAssetId, false, true, true, sliceUsd, shortCloseLimitPx, INTENT_DELEVERAGE);
            activePendingIntents += 1;
            arbState = ArbState.DELEVERAGING;

            emit DualAutoDeleverageTriggered(0, shortNonce, BPS, shortPos.marginRatioBps, sliceUsd);
        }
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

        bool isLong = pendingIntentIsLong[nonce];
        uint8 kind = pendingIntentKind[nonce];
        uint256 expected = pendingIntentNotional[nonce];
        uint256 effectiveFill = filledNotionalUsd > expected ? expected : filledNotionalUsd;

        if (kind == INTENT_OPEN || kind == INTENT_RETRY) {
            pendingOpenNotionalUsd = expected >= pendingOpenNotionalUsd ? 0 : pendingOpenNotionalUsd - expected;
        }

        if (filled && effectiveFill > 0) {
            if (kind == INTENT_DELEVERAGE || kind == INTENT_UNWIND) {
                if (isLong) {
                    longNotionalUsd = effectiveFill >= longNotionalUsd ? 0 : longNotionalUsd - effectiveFill;
                } else {
                    shortNotionalUsd = effectiveFill >= shortNotionalUsd ? 0 : shortNotionalUsd - effectiveFill;
                }
            } else {
                if (isLong) {
                    longNotionalUsd += effectiveFill;
                } else {
                    shortNotionalUsd += effectiveFill;
                }
            }
        }

        if (activePendingIntents > 0) {
            unchecked {
                activePendingIntents -= 1;
            }
        }

        if (activePendingIntents == 0) {
            if (longNotionalUsd == 0 && shortNotionalUsd == 0) {
                arbState = ArbState.IDLE;
            } else if (longNotionalUsd == shortNotionalUsd) {
                arbState = ArbState.HEDGED;
            } else {
                arbState = ArbState.ONE_LEG_EXPOSED;
            }
        }

        emit ArbCallbackReconciled(nonce, isLong, filled, filledNotionalUsd, avgFillPx, statusCode, arbState);
    }

    // ───────────────────────── Internal Helpers ─────────────────────────

    function _emitAndTrack(
        uint32 assetId,
        bool isLong,
        bool isBuy,
        bool reduceOnly,
        uint256 notionalUsd,
        uint256 limitPx,
        uint8 kind
    ) internal returns (uint256 nonce) {
        nonce = coreWriter.emitOrderIntent(
            IElysiumCoreWriter.OrderIntent({
                assetId: assetId,
                isBuy: isBuy,
                reduceOnly: reduceOnly,
                notionalUsd: notionalUsd,
                limitPx: limitPx,
                maxSlippageBps: riskConfig.maxSlippageBps
            })
        );
        pendingIntentExists[nonce] = true;
        pendingIntentIsLong[nonce] = isLong;
        pendingIntentNotional[nonce] = notionalUsd;
        pendingIntentKind[nonce] = kind;
    }

    function _isFreshSnapshot(IEL1Read.MarketSnapshot memory snap) internal view returns (bool) {
        return snap.hcBlockHeight > 0 && block.timestamp >= snap.hcTimestamp
            && (block.timestamp - snap.hcTimestamp) <= riskConfig.maxFreshnessAgeSec;
    }

    function _isFreshPosition(IEL1Read.AccountPosition memory pos) internal view returns (bool) {
        return pos.hcBlockHeight > 0 && block.timestamp >= pos.hcTimestamp
            && (block.timestamp - pos.hcTimestamp) <= riskConfig.maxFreshnessAgeSec;
    }

    function _requireFreshSnapshot(uint32 assetId) internal view returns (IEL1Read.MarketSnapshot memory snap) {
        snap = el1Read.getMarketSnapshot(assetId);
        if (!_isFreshSnapshot(snap)) revert StalePrecompileData();
    }

    function _absDiffBps(uint256 a, uint256 b) internal pure returns (uint256) {
        if (b == 0) return BPS;
        uint256 diff = a >= b ? a - b : b - a;
        return (diff * BPS) / b;
    }

    function _signedBasisBps(uint256 markPx, uint256 oraclePx) internal pure returns (int256) {
        if (oraclePx == 0) return 0;
        if (markPx >= oraclePx) {
            return int256(((markPx - oraclePx) * BPS) / oraclePx);
        }
        return -int256(((oraclePx - markPx) * BPS) / oraclePx);
    }

    function _spendAllowanceIfNeeded(address shareOwner, uint256 shares) internal {
        if (msg.sender != shareOwner) {
            uint256 allowed = allowance[shareOwner][msg.sender];
            if (allowed != type(uint256).max) {
                if (allowed < shares) revert InsufficientAllowance();
                unchecked {
                    allowance[shareOwner][msg.sender] = allowed - shares;
                }
            }
        }
    }

    function _mulDivUp(uint256 x, uint256 y, uint256 d) internal pure returns (uint256) {
        uint256 p = x * y;
        return p == 0 ? 0 : ((p - 1) / d) + 1;
    }

    function _safeTransfer(address token, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0xa9059cbb, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert SafeERC20Failed();
    }

    function _safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (data.length != 0 && !abi.decode(data, (bool)))) revert SafeERC20Failed();
    }

    receive() external payable {}
}
