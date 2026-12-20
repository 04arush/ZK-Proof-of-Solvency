import { poseidon3, poseidon4 } from "poseidon-lite";

// Leaves take 3 inputs and nodes take 4, so a leaf can never be passed off as a node.
export function hashLeaf(userId: bigint, salt: bigint, balance: bigint): bigint {
    return poseidon3([userId, salt, balance]);
}

export function hashNode(
    leftHash: bigint, leftSum: bigint,
    rightHash: bigint, rightSum: bigint,
): bigint {
    return poseidon4([leftHash, leftSum, rightHash, rightSum]);
}