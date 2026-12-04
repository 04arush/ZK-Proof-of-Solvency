import { hashLeaf, hashNode } from "./poseidon.js";

export type TreeNode = {
    hash: bigint;
    sum: bigint;
};

export type MerkleProof = {
    leaf: TreeNode;
    pathElements: TreeNode[];   // sibling at each level, bottom -> root
    pathIndices: number[]; // 0 = current node is left child, 1 = current node is right child
    root: TreeNode;
};

// Must match `DEPTH` in circuits/inclusion_proof/src/main.nr: the circuit only accepts
// paths of exactly this length.
export const TREE_DEPTH = 2;

// BN254 scalar field order: Poseidon inputs must be canonical field elements.
export const FIELD_MODULUS =
    21888242871839275222246405745257275088548364400416034343698204186575808495617n;

// Balances and every node sum must fit in a u64, or the circuit's range checks reject them.
export const MAX_U64 = (1n << 64n) - 1n;

// Building the tree
export function buildTree(leaves: {
    secret: bigint;
    balance: bigint
}[], depth: number = TREE_DEPTH) {

    const size = 1 << depth;
    if (leaves.length === 0) throw new Error("buildTree: no leaves");
    if (leaves.length > size) {
        throw new Error(`buildTree: ${leaves.length} leaves do not fit in a depth-${depth} tree (max ${size})`);
    }

    const seen = new Set<bigint>();
    let total = 0n;
    leaves.forEach(({ secret, balance }, i) => {
        if (balance < 0n || balance > MAX_U64) {
            throw new Error(`buildTree: leaf ${i} balance ${balance} is outside [0, 2^64)`);
        }
        if (secret <= 0n || secret >= FIELD_MODULUS) {
            throw new Error(`buildTree: leaf ${i} secret must be in [1, field modulus)`);
        }
        // Two users sharing a secret would share a leaf hash, so one leaf could be shown to
        // both of them and their liabilities counted only once.
        if (seen.has(secret)) throw new Error(`buildTree: leaf ${i} reuses a secret`);
        seen.add(secret);
        total += balance;
    });
    if (total > MAX_U64) throw new Error(`buildTree: total liabilities ${total} overflow u64`);

    // Pad the leaves to exactly 2^depth with zero-balance leaves
    const paddedLeaves = [...leaves];
    while (paddedLeaves.length < size) {
        paddedLeaves.push({ secret: 0n, balance: 0n });
    }

    // level 0 = leaves
    const levels: TreeNode[][] = [];
    levels[0] = paddedLeaves.map(({ secret, balance }) => ({
        hash: hashLeaf(secret, balance),
        sum: balance,
    }));

    // Build up level by level
    let current = levels[0];
    while (current.length > 1) {
        const next: TreeNode[] = [];
        for (let i = 0; i < current.length; i += 2) {
            const left = current[i];
            const right = current[i + 1];
            next.push({
                hash: hashNode(left.hash, left.sum, right.hash, right.sum),
                sum: left.sum + right.sum,
            });
        }
        levels.push(next);
        current = next;
    }

    return levels;  // levels[last] is [root]
}


// Extraction a proof
export function getProof(
    levels: TreeNode[][],
    leafIndex: number
): MerkleProof {
    if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= levels[0].length) {
        throw new Error(`getProof: leaf index ${leafIndex} out of range`);
    }
    const pathElements: TreeNode[] = [];
    const pathIndices: number[] = [];

    let index = leafIndex;
    for (let level = 0; level < levels.length - 1; level++) {
        const isRight = index % 2;  // 1 if current node is right child
        const siblingIndex = isRight ? index - 1 : index + 1;
        pathElements.push(levels[level][siblingIndex]);
        pathIndices.push(isRight);
        index = Math.floor(index / 2);  // move up to the parent
    }

    const root = levels[levels.length - 1][0];
    
    return {
        leaf: levels[0][leafIndex],
        pathElements,
        pathIndices,
        root,
    };
}