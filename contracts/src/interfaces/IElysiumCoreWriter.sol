// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IElysiumCoreWriter
/// @notice Adapter interface mirroring Elysium's upcoming native HyperCore execution predeploy + keeper lane.
/// @dev Executes asynchronously via a user-authorized trade-only API agent (cannot withdraw/transfer).
///      Dapps prefund HYPE callback gas escrow so outcomes are delivered back with nonce-based idempotency.
interface IElysiumCoreWriter {
    struct OrderIntent {
        uint32 assetId;
        bool isBuy;
        bool reduceOnly;
        uint256 notionalUsd; // 1e6 USDC
        uint256 limitPx; // 1e8 USD
        uint256 maxSlippageBps;
    }

    event AccountBound(address indexed dapp, address indexed hyperCoreAccount, address indexed registrar);
    event CallbackEscrowDeposited(address indexed dapp, uint256 amount, uint256 newBalance);
    event OrderIntentEmitted(
        address indexed dapp,
        address indexed hyperCoreAccount,
        uint256 indexed nonce,
        uint32 assetId,
        bool isBuy,
        bool reduceOnly,
        uint256 notionalUsd,
        uint256 limitPx,
        uint256 maxSlippageBps
    );

    function bindAccount(address hyperCoreAccount, address registrar) external;
    function depositCallbackGasEscrow() external payable;
    function emitOrderIntent(OrderIntent calldata intent) external returns (uint256 nonce);
    function callbackGasEscrow(address dapp) external view returns (uint256);
}

/// @title IHyperCoreCallback
/// @notice Idempotent callback interface invoked by ElysiumCoreWriter keeper once HyperCore settles an intent.
interface IHyperCoreCallback {
    function onHyperCoreOrderResult(
        uint256 nonce,
        bool filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8 statusCode
    ) external;
}
