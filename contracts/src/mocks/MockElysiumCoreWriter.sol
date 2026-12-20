// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IElysiumCoreWriter, IHyperCoreCallback} from "../interfaces/IElysiumCoreWriter.sol";

/// @title MockElysiumCoreWriter
/// @notice Testnet/local adapter implementing IElysiumCoreWriter with HYPE gas escrow & async callback delivery.
contract MockElysiumCoreWriter is IElysiumCoreWriter {
    address public owner;
    address public keeper;
    uint256 public nextNonce = 1;

    struct Binding {
        address hyperCoreAccount;
        address registrar;
        bool exists;
    }

    mapping(address => Binding) public bindings;
    mapping(address => uint256) private _escrow;
    mapping(uint256 => address) public nonceOrigin;
    mapping(uint256 => OrderIntent) public intents;

    error NotAuthorized();
    error AccountNotBound();

    modifier onlyOwnerOrKeeper() {
        if (msg.sender != owner && msg.sender != keeper) revert NotAuthorized();
        _;
    }

    constructor() {
        owner = msg.sender;
        keeper = msg.sender;
    }

    function setKeeper(address _keeper) external {
        if (msg.sender != owner) revert NotAuthorized();
        keeper = _keeper;
    }

    function bindAccount(address hyperCoreAccount, address registrar) external override {
        bindings[msg.sender] = Binding({hyperCoreAccount: hyperCoreAccount, registrar: registrar, exists: true});
        emit AccountBound(msg.sender, hyperCoreAccount, registrar);
    }

    function depositCallbackGasEscrow() external payable override {
        _escrow[msg.sender] += msg.value;
        emit CallbackEscrowDeposited(msg.sender, msg.value, _escrow[msg.sender]);
    }

    function callbackGasEscrow(address dapp) external view override returns (uint256) {
        return _escrow[dapp];
    }

    function emitOrderIntent(OrderIntent calldata intent) external override returns (uint256 nonce) {
        Binding memory b = bindings[msg.sender];
        if (!b.exists) revert AccountNotBound();

        nonce = nextNonce++;
        nonceOrigin[nonce] = msg.sender;
        intents[nonce] = intent;

        emit OrderIntentEmitted(
            msg.sender,
            b.hyperCoreAccount,
            nonce,
            intent.assetId,
            intent.isBuy,
            intent.reduceOnly,
            intent.notionalUsd,
            intent.limitPx,
            intent.maxSlippageBps
        );
    }

    /// @notice Keeper delivers the async HyperCore execution outcome back to the originating dapp.
    function deliverCallback(
        address dapp,
        uint256 nonce,
        bool filled,
        uint256 filledNotionalUsd,
        uint256 avgFillPx,
        uint8 statusCode
    ) external onlyOwnerOrKeeper {
        if (nonceOrigin[nonce] != dapp) revert NotAuthorized();
        IHyperCoreCallback(dapp).onHyperCoreOrderResult(nonce, filled, filledNotionalUsd, avgFillPx, statusCode);
    }
}
