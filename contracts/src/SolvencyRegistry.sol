// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { EIP712 } from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import { SignatureChecker } from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

interface IInclusionVerifier {
    function verify(bytes calldata proof, bytes32[] calldata publicInputs) external view returns (bool);
}

/// @notice Compares an operator's committed liabilities with the reserves it provably controls.
///         One registry covers one asset on one chain.
contract SolvencyRegistry is Ownable2Step, EIP712 {
    struct Epoch {
        bytes32 root;
        uint128 liabilities;
        uint64 snapshotAt;
        uint64 publishedAt;
    }

    bytes32 public constant WALLET_TYPEHASH =
        keccak256("ReserveWallet(address wallet,address asset,uint256 deadline)");
    uint256 public constant MAX_WALLETS = 50; // keeps reserves() affordable

    IInclusionVerifier public immutable verifier;
    address public immutable asset; // address(0) = native ETH
    uint64 public immutable maxAge;

    address public publisher;
    Epoch[] public epochs;
    address[] private _wallets;
    mapping(address => bool) public isReserveWallet;

    event PublisherChanged(address indexed publisher);
    event WalletAdded(address indexed wallet);
    event WalletRemoved(address indexed wallet);
    event EpochPublished(
        uint256 indexed epochId, bytes32 indexed root, uint256 liabilities, uint256 reserves, uint64 snapshotAt
    );

    error InvalidVerifier();
    error InvalidAsset();
    error InvalidRoot();
    error InvalidSnapshot();
    error InvalidSignature();
    error SignatureExpired();
    error WalletAlreadyAdded();
    error UnknownWallet();
    error TooManyWallets();
    error NotPublisher();
    error Insolvent(uint256 reserves, uint256 liabilities);

    constructor(address verifier_, address asset_, uint64 maxAge_, address owner_, address publisher_)
        Ownable(owner_)
        EIP712("SolvencyRegistry", "1")
    {
        if (verifier_.code.length == 0) revert InvalidVerifier();
        if (asset_ != address(0) && asset_.code.length == 0) revert InvalidAsset();
        verifier = IInclusionVerifier(verifier_);
        asset = asset_;
        maxAge = maxAge_;
        publisher = publisher_;
        emit PublisherChanged(publisher_);
    }

    // ========================= owner (a multisig) =========================

    function setPublisher(address publisher_) external onlyOwner {
        publisher = publisher_;
        emit PublisherChanged(publisher_);
    }

    /// @param signature EIP-712 signature by `wallet`. EOAs and ERC-1271 wallets (Safe) both work.
    function registerWallet(address wallet, uint256 deadline, bytes calldata signature) external onlyOwner {
        if (block.timestamp > deadline) revert SignatureExpired();
        if (isReserveWallet[wallet]) revert WalletAlreadyAdded();
        if (_wallets.length == MAX_WALLETS) revert TooManyWallets();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(WALLET_TYPEHASH, wallet, asset, deadline)));
        if (!SignatureChecker.isValidSignatureNow(wallet, digest, signature)) revert InvalidSignature();
        isReserveWallet[wallet] = true;
        _wallets.push(wallet);
        emit WalletAdded(wallet);
    }

    function removeWallet(address wallet) external onlyOwner {
        if (!isReserveWallet[wallet]) revert UnknownWallet();
        delete isReserveWallet[wallet];
        uint256 last = _wallets.length - 1;
        for (uint256 i = 0; i < last; i++) {
            if (_wallets[i] == wallet) {
                _wallets[i] = _wallets[last];
                break;
            }
        }
        _wallets.pop();
        emit WalletRemoved(wallet);
    }

    // ========================= publisher (a hot key) =========================

    function publish(bytes32 root, uint128 liabilities, uint64 snapshotAt) external returns (uint256 epochId) {
        if (msg.sender != publisher) revert NotPublisher();
        if (root == bytes32(0)) revert InvalidRoot();
        epochId = epochs.length;
        // Snapshots move forward, are not in the future and are not already stale.
        if (
            snapshotAt > block.timestamp || block.timestamp - snapshotAt > maxAge
                || (epochId > 0 && snapshotAt <= epochs[epochId - 1].snapshotAt)
        ) revert InvalidSnapshot();

        uint256 held = reserves();
        if (held < liabilities) revert Insolvent(held, liabilities);

        epochs.push(Epoch(root, liabilities, snapshotAt, uint64(block.timestamp)));
        emit EpochPublished(epochId, root, liabilities, held, snapshotAt);
    }

    // ========================= anyone =========================

    /// @notice Live balance of every registered wallet.
    function reserves() public view returns (uint256 total) {
        uint256 n = _wallets.length;
        for (uint256 i = 0; i < n; i++) {
            total += asset == address(0) ? _wallets[i].balance : IERC20(asset).balanceOf(_wallets[i]);
        }
    }

    /// @notice True while the latest snapshot is fresh and is covered by the reserves held right now.
    function isSolvent() external view returns (bool) {
        if (epochs.length == 0) return false;
        Epoch storage e = epochs[epochs.length - 1];
        return block.timestamp - e.snapshotAt <= maxAge && reserves() >= e.liabilities;
    }

    /// @notice Free to use through eth_call. `leaf` must be computed by the user from their own data.
    function verifyInclusion(uint256 epochId, bytes32 leaf, bytes calldata proof) external view returns (bool) {
        Epoch storage e = epochs[epochId];
        bytes32[] memory inputs = new bytes32[](3);
        inputs[0] = leaf;
        inputs[1] = e.root;
        inputs[2] = bytes32(uint256(e.liabilities));
        try verifier.verify(proof, inputs) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }

    function epochCount() external view returns (uint256) {
        return epochs.length;
    }

    function wallets() external view returns (address[] memory) {
        return _wallets;
    }
}