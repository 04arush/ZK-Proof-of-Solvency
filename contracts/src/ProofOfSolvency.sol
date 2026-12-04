// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

interface IVerifier {
    function verify(
        bytes calldata _proof,
        bytes32[] calldata _publicInputs
    ) external view returns (bool);
}

contract ProofOfSolvency {

    // ==================== State Variables ====================

    IVerifier public immutable verifier;
    bytes32 public merkleRoot;
    address public owner;

    
    // ======================== Events =========================

    event SolvencyProven(
        bytes32 indexed merkleRoot,
        uint256 totalAssets,
        address indexed prover
    );

    event RootUpdated(bytes32 indexed oldRoot, bytes32 indexed newRoot);


    // ======================== Errors =========================

    error InvalidProof();
    error RootMismatch();
    error NotOwner();
    error InvalidVerifier();


    // ======================= Functions =======================

    // ---------------------- Constructor ----------------------

    constructor(address _verifier, bytes32 _merkleRoot) {
        if (_verifier.code.length == 0) revert InvalidVerifier();
        verifier = IVerifier(_verifier);
        merkleRoot = _merkleRoot;
        owner = msg.sender;
        emit RootUpdated(bytes32(0), _merkleRoot);
    }

    // ------------------ External Functions ------------------

    function updateRoot(bytes32 _newRoot) external {
        if (msg.sender != owner) revert NotOwner();
        emit RootUpdated(merkleRoot, _newRoot);
        merkleRoot = _newRoot;
    }

    function proveAndRecord(
        bytes calldata proof,
        bytes32 claimedRoot,
        uint256 claimedTotal
    ) external {
        if (claimedRoot != merkleRoot) revert RootMismatch();

        bytes32[] memory publicInputs = new bytes32[](2);
        publicInputs[0] = claimedRoot;
        publicInputs[1] = bytes32(claimedTotal);

        bool ok;
        try verifier.verify(proof, publicInputs) returns (bool result) {
            ok = result;
        } catch {
            revert InvalidProof();
        }
        if (!ok) revert InvalidProof();
        emit SolvencyProven(claimedRoot, claimedTotal, msg.sender);
    }
}