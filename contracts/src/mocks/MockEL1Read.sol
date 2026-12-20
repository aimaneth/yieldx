// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IEL1Read} from "../interfaces/IEL1Read.sol";

/// @title MockEL1Read
/// @notice Testnet/local adapter implementing IEL1Read until Elysium ships /docs/el1read in ArbOS upgrade.
contract MockEL1Read is IEL1Read {
    address public owner;
    mapping(address => bool) public keepers;

    mapping(uint32 => MarketSnapshot) private _markets;
    mapping(uint32 => mapping(address => AccountPosition)) private _positions;

    event MarketSnapshotUpdated(uint32 indexed assetId, uint256 markPx, uint256 oraclePx, uint256 depthWithin25BpsUsd, uint64 hcTimestamp);
    event AccountPositionUpdated(uint32 indexed assetId, address indexed account, int256 sizeContracts, uint256 marginRatioBps);

    error NotAuthorized();

    modifier onlyAuthorized() {
        if (msg.sender != owner && !keepers[msg.sender]) revert NotAuthorized();
        _;
    }

    constructor() {
        owner = msg.sender;
        keepers[msg.sender] = true;
    }

    function setKeeper(address keeper, bool active) external {
        if (msg.sender != owner) revert NotAuthorized();
        keepers[keeper] = active;
    }

    function setMarketSnapshot(uint32 assetId, MarketSnapshot calldata snapshot) external onlyAuthorized {
        _markets[assetId] = snapshot;
        emit MarketSnapshotUpdated(
            assetId, snapshot.markPx, snapshot.oraclePx, snapshot.depthWithin25BpsUsd, snapshot.hcTimestamp
        );
    }

    function setAccountPosition(uint32 assetId, address account, AccountPosition calldata pos) external onlyAuthorized {
        _positions[assetId][account] = pos;
        emit AccountPositionUpdated(assetId, account, pos.sizeContracts, pos.marginRatioBps);
    }

    function getMarketSnapshot(uint32 assetId) external view override returns (MarketSnapshot memory) {
        return _markets[assetId];
    }

    function getAccountPosition(uint32 assetId, address account)
        external
        view
        override
        returns (AccountPosition memory)
    {
        return _positions[assetId][account];
    }
}
