// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MinimalERC20} from "../base/MinimalERC20.sol";

/// @title MockERC20
/// @notice Mintable ERC-20 for Elysium testnet USDC (6 dec) and tokenized equity (e.g. tNVDA, 18 dec).
contract MockERC20 is MinimalERC20 {
    address public owner;

    error NotOwner();

    constructor(string memory _name, string memory _symbol, uint8 _decimals) MinimalERC20(_name, _symbol, _decimals) {
        owner = msg.sender;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        _burn(from, amount);
    }

    /// @notice Testnet-only faucet allowing users/judges to mint up to 100,000 tokens per call.
    function faucet(uint256 amount) external {
        uint256 cap = 100_000 * (10 ** decimals);
        require(amount > 0 && amount <= cap, "Faucet cap exceeded");
        _mint(msg.sender, amount);
    }
}
