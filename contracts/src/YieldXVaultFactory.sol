// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {YieldXVault} from "./YieldXVault.sol";

/// @title YieldXVaultFactory
/// @notice Deploys and indexes per-market YieldX basis vaults (e.g., yxHYPE, yxNVDA, yxTSLA).
contract YieldXVaultFactory {
    address public owner;
    address public pendingOwner;
    address[] public allVaults;
    mapping(uint32 => address) public vaultByAsset;

    event VaultDeployed(
        uint32 indexed perpAssetId,
        address indexed vault,
        address indexed spotStock,
        address spotRouter,
        string shareSymbol
    );
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error NotPendingOwner();
    error ZeroAddress();
    error VaultAlreadyExists(uint32 perpAssetId);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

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

    function vaultCount() external view returns (uint256) {
        return allVaults.length;
    }

    function deployVault(
        address usdc,
        address spotStock,
        address spotRouter,
        address el1Read,
        address coreWriter,
        uint32 perpAssetId,
        string calldata shareName,
        string calldata shareSymbol
    ) external onlyOwner returns (address vault) {
        if (vaultByAsset[perpAssetId] != address(0)) revert VaultAlreadyExists(perpAssetId);
        if (
            usdc == address(0) || spotStock == address(0) || spotRouter == address(0) || el1Read == address(0)
                || coreWriter == address(0)
        ) {
            revert ZeroAddress();
        }

        YieldXVault v = new YieldXVault(
            usdc, spotStock, spotRouter, el1Read, coreWriter, perpAssetId, shareName, shareSymbol
        );
        v.transferOwnership(msg.sender);

        vault = address(v);
        allVaults.push(vault);
        vaultByAsset[perpAssetId] = vault;

        emit VaultDeployed(perpAssetId, vault, spotStock, spotRouter, shareSymbol);
    }
}
