// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MinimalERC20} from "./base/MinimalERC20.sol";
import {ReentrancyGuard} from "./base/ReentrancyGuard.sol";
import {YieldXVault} from "./YieldXVault.sol";

/// @title YieldXMetaVault
/// @notice Hardened ERC-4626 + ERC-7540 auto-rotating synthetic yield dollar (yxUSD).
/// @dev Allocates USDC across a capped registry of YieldXVault single-asset basis vaults,
///      strictly respecting per-vault diversification caps (maxWeightBps) and each underlying
///      vault's CoinGecko 5% spot liquidity + EL1Read 25% +-25bps depth caps.
contract YieldXMetaVault is MinimalERC20, ReentrancyGuard {
    uint256 private constant BPS = 10_000;
    uint256 private constant VIRTUAL_SHARES = 1e6;
    uint256 private constant VIRTUAL_ASSETS = 1e6;
    uint256 public constant MAX_VAULTS = 16;

    MinimalERC20 public immutable usdc;

    // Governance & security
    address public owner;
    address public pendingOwner;
    address public keeper;
    bool public paused;

    // Underlying YieldXVault registry
    address[] public vaults;
    mapping(address => bool) public isRegisteredVault;
    mapping(address => uint256) public maxWeightBps;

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
    event VaultAdded(address indexed vault, uint256 maxWeightBps);
    event VaultRemoved(address indexed vault);
    event VaultWeightCapUpdated(address indexed vault, uint256 maxWeightBps);
    event AutoRotated(uint256 pulledUsd, uint256 deployedUsd, uint256 totalAssetsAfter);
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
    error VaultPaused();
    error VaultLimitReached();
    error VaultAlreadyRegistered();
    error VaultNotRegistered();
    error VaultHasActiveShares();
    error InvalidAsset();
    error InvalidWeightCap();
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

    constructor(address _usdc) MinimalERC20("YieldX Synthetic Dollar", "yxUSD", 6) {
        if (_usdc == address(0)) revert ZeroAddress();
        usdc = MinimalERC20(_usdc);
        owner = msg.sender;
        keeper = msg.sender;
    }

    // ───────────────────────── Governance & Registry ─────────────────────────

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

    function setKeeper(address _keeper) external onlyOwner {
        if (_keeper == address(0)) revert ZeroAddress();
        keeper = _keeper;
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    function addVault(address vault, uint256 _maxWeightBps) external onlyOwner {
        if (vault == address(0)) revert ZeroAddress();
        if (vault == address(this)) revert InvalidAsset();
        if (isRegisteredVault[vault]) revert VaultAlreadyRegistered();
        if (vaults.length >= MAX_VAULTS) revert VaultLimitReached();
        if (YieldXVault(payable(vault)).asset() != address(usdc)) revert InvalidAsset();
        if (_maxWeightBps < 500 || _maxWeightBps > BPS) revert InvalidWeightCap();

        isRegisteredVault[vault] = true;
        maxWeightBps[vault] = _maxWeightBps;
        vaults.push(vault);
        emit VaultAdded(vault, _maxWeightBps);
    }

    function setVaultWeightCap(address vault, uint256 _maxWeightBps) external onlyOwner {
        if (!isRegisteredVault[vault]) revert VaultNotRegistered();
        if (_maxWeightBps < 500 || _maxWeightBps > BPS) revert InvalidWeightCap();
        maxWeightBps[vault] = _maxWeightBps;
        emit VaultWeightCapUpdated(vault, _maxWeightBps);
    }

    function removeVault(address vault) external onlyOwner {
        if (!isRegisteredVault[vault]) revert VaultNotRegistered();
        if (YieldXVault(payable(vault)).balanceOf(address(this)) > 0) revert VaultHasActiveShares();

        isRegisteredVault[vault] = false;
        maxWeightBps[vault] = 0;

        uint256 len = vaults.length;
        for (uint256 i = 0; i < len; i++) {
            if (vaults[i] == vault) {
                if (i != len - 1) {
                    vaults[i] = vaults[len - 1];
                }
                vaults.pop();
                break;
            }
        }
        emit VaultRemoved(vault);
    }

    // ───────────────────────── ERC-4626 Core (Hardened) ─────────────────────────

    function asset() external view returns (address) {
        return address(usdc);
    }

    function idleUsdc() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        return bal > totalClaimableRedeemUsdc ? bal - totalClaimableRedeemUsdc : 0;
    }

    /// @notice Aggregated mark-to-market NAV across idle USDC and all underlying YieldXVault positions.
    function totalAssets() public view returns (uint256) {
        uint256 nav = idleUsdc();
        uint256 len = vaults.length;
        for (uint256 i = 0; i < len; i++) {
            YieldXVault v = YieldXVault(payable(vaults[i]));
            uint256 shares = v.balanceOf(address(this));
            if (shares > 0) {
                nav += v.convertToAssets(shares);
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

        shares = previewWithdraw(assets);
        _spendAllowanceIfNeeded(shareOwner, shares);
        _ensureIdleLiquidity(assets);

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
        _spendAllowanceIfNeeded(shareOwner, shares);
        _ensureIdleLiquidity(assets);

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
            _ensureIdleLiquidity(assets);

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

    // ───────────────────────── Auto-Rotation Decision Engine ─────────────────────────

    /// @notice Previews greedy allocation of idle USDC across eligible YieldXVaults ranked by live basis.
    /// @dev Enforces both per-vault maxWeightBps diversification caps and underlying dual liquidity caps (2x leg cap).
    function previewAutoAllocation()
        public
        view
        returns (address[] memory targetVaults, uint256[] memory allocUsdc, uint256 totalPlannedUsd)
    {
        uint256 len = vaults.length;
        targetVaults = new address[](len);
        allocUsdc = new uint256[](len);

        uint256 remainingIdle = idleUsdc();
        if (len == 0 || remainingIdle == 0) {
            return (targetVaults, allocUsdc, 0);
        }

        uint256 nav = totalAssets();
        uint256[] memory basisScores = new uint256[](len);
        uint256[] memory capacities = new uint256[](len);
        uint256 eligibleCount = 0;

        for (uint256 i = 0; i < len; i++) {
            address vAddr = vaults[i];
            YieldXVault v = YieldXVault(payable(vAddr));
            if (!v.isHealthyForAllocation()) continue;

            YieldXVault.RebalancePlan memory plan = v.previewRebalance();
            if (plan.basisBps == 0 || plan.basisBps < plan.requiredMinBasisBps) continue;
            if (plan.cgSpotCapUsd == 0 || plan.hcDepthCapUsd == 0) continue;

            // Diversification cap: (nav * maxWeightBps[v]) / BPS - currentValueInV
            uint256 weightCapUsd = (nav * maxWeightBps[vAddr]) / BPS;
            uint256 currentVal = v.convertToAssets(v.balanceOf(address(this)));
            if (currentVal >= weightCapUsd) continue;
            uint256 weightHeadroom = weightCapUsd - currentVal;

            // Underlying dual liquidity cap: 2x smallest leg cap (50% spot + 50% perp margin)
            uint256 minLegCap = plan.cgSpotCapUsd < plan.hcDepthCapUsd ? plan.cgSpotCapUsd : plan.hcDepthCapUsd;
            uint256 dualCapTotal = minLegCap * 2;
            uint256 cap = weightHeadroom < dualCapTotal ? weightHeadroom : dualCapTotal;
            if (cap == 0) continue;

            targetVaults[eligibleCount] = vAddr;
            basisScores[eligibleCount] = plan.basisBps;
            capacities[eligibleCount] = cap;
            eligibleCount++;
        }

        // Insertion sort descending by basisBps (bounded by MAX_VAULTS = 16)
        for (uint256 i = 1; i < eligibleCount; i++) {
            address kv = targetVaults[i];
            uint256 kb = basisScores[i];
            uint256 kc = capacities[i];
            uint256 j = i;
            while (j > 0 && basisScores[j - 1] < kb) {
                targetVaults[j] = targetVaults[j - 1];
                basisScores[j] = basisScores[j - 1];
                capacities[j] = capacities[j - 1];
                j--;
            }
            targetVaults[j] = kv;
            basisScores[j] = kb;
            capacities[j] = kc;
        }

        for (uint256 i = 0; i < eligibleCount && remainingIdle > 0; i++) {
            uint256 deploy = remainingIdle < capacities[i] ? remainingIdle : capacities[i];
            if (deploy > 0) {
                allocUsdc[i] = deploy;
                remainingIdle -= deploy;
                totalPlannedUsd += deploy;
            }
        }
    }

    /// @notice Pulls idle USDC out of paused or zero/negative-basis vaults and deploys idle USDC into top eligible vaults.
    function autoRotate()
        external
        nonReentrant
        whenNotPaused
        onlyKeeperOrOwner
        returns (uint256 pulledUsd, uint256 deployedUsd)
    {
        uint256 len = vaults.length;

        // 1. Exit idle liquidity from paused or unhealthy underlying vaults (stale, divergent, negative basis, etc.)
        for (uint256 i = 0; i < len; i++) {
            YieldXVault v = YieldXVault(payable(vaults[i]));
            uint256 shares = v.balanceOf(address(this));
            if (shares == 0) continue;

            if (v.paused() || !v.isHealthyForAllocation()) {
                uint256 vValue = v.convertToAssets(shares);
                pulledUsd += _pullFromVault(v, vValue);
            }
        }

        // 2. Deploy available idle USDC across ranked eligible vaults honoring caps
        (address[] memory targetVaults, uint256[] memory allocUsdc,) = previewAutoAllocation();
        for (uint256 i = 0; i < targetVaults.length; i++) {
            uint256 amt = allocUsdc[i];
            if (amt == 0 || targetVaults[i] == address(0)) continue;
            _safeApprove(address(usdc), targetVaults[i], amt);
            YieldXVault(payable(targetVaults[i])).deposit(amt, address(this));
            deployedUsd += amt;
        }

        emit AutoRotated(pulledUsd, deployedUsd, totalAssets());
    }

    // ───────────────────────── Internal Helpers ─────────────────────────

    /// @notice Withdraws up to desiredUsd from an underlying YieldXVault, using redeem() on full exits to avoid 1-wei rounding reverts.
    function _pullFromVault(YieldXVault v, uint256 desiredUsd) internal returns (uint256 pulled) {
        if (desiredUsd == 0) return 0;
        uint256 shares = v.balanceOf(address(this));
        if (shares == 0) return 0;

        uint256 vValue = v.convertToAssets(shares);
        uint256 vIdle = v.idleUsdc();
        uint256 avail = vValue < vIdle ? vValue : vIdle;
        if (avail == 0) return 0;

        if (desiredUsd >= vValue && vValue <= vIdle) {
            return v.redeem(shares, address(this), address(this));
        }

        uint256 target = desiredUsd < avail ? desiredUsd : avail;
        if (v.previewWithdraw(target) > shares) {
            return v.redeem(shares, address(this), address(this));
        }
        v.withdraw(target, address(this), address(this));
        return target;
    }

    function _ensureIdleLiquidity(uint256 needed) internal {
        uint256 idle = idleUsdc();
        if (idle >= needed) return;

        uint256 shortfall = needed - idle;
        uint256 len = vaults.length;
        for (uint256 i = 0; i < len && shortfall > 0; i++) {
            uint256 pulled = _pullFromVault(YieldXVault(payable(vaults[i])), shortfall);
            shortfall = pulled >= shortfall ? 0 : shortfall - pulled;
        }

        if (shortfall > 0) revert InsufficientIdleLiquidity();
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
}
