import { hashLeaf, hashNode } from "./poseidon.js";

export type TreeNode = { hash: bigint; sum: bigint };
export type Leaf = { userId: bigint; salt: bigint; balance: bigint };
export type MerklePath = { siblings: TreeNode[]; isRight: boolean[] };

// Must match DEPTH in circuits/inclusion_proof/src/main.nr.
export const TREE_DEPTH = 20;
export const MAX_U128 = (1n << 128n) - 1n;

// Merkle sum tree. Only non-empty nodes are stored; empty subtrees use precomputed hashes.
export class SumTree {
    private readonly levels: TreeNode[][];
    private readonly empty: TreeNode[];

    constructor(leaves: Leaf[], readonly depth: number = TREE_DEPTH) {
        if (leaves.length === 0) throw new Error("no leaves");
        if (leaves.length > 2 ** depth) throw new Error(`too many leaves for depth ${depth}`);

        const ids = new Set<bigint>();
        let total = 0n;
        for (const [i, { userId, balance }] of leaves.entries()) {
            if (balance < 0n || balance > MAX_U128) throw new Error(`leaf ${i}: balance out of range`);
            if (ids.has(userId)) throw new Error(`leaf ${i}: duplicate user`);
            ids.add(userId);
            total += balance;
        }
        if (total > MAX_U128) throw new Error("total liabilities overflow u128");

        this.empty = [{ hash: hashLeaf(0n, 0n, 0n), sum: 0n }];
        for (let l = 0; l < depth; l++) {
            const e = this.empty[l];
            this.empty.push({ hash: hashNode(e.hash, 0n, e.hash, 0n), sum: 0n });
        }

        this.levels = [leaves.map((l) => ({ hash: hashLeaf(l.userId, l.salt, l.balance), sum: l.balance }))];
        for (let l = 0; l < depth; l++) {
            const cur = this.levels[l];
            const next: TreeNode[] = [];
            for (let i = 0; i < cur.length; i += 2) {
                const left = cur[i];
                const right = cur[i + 1] ?? this.empty[l];
                next.push({
                    hash: hashNode(left.hash, left.sum, right.hash, right.sum),
                    sum: left.sum + right.sum,
                });
            }
            this.levels.push(next);
        }
    }

    get root(): TreeNode {
        return this.levels[this.depth][0];
    }

    leaf(index: number): TreeNode {
        const leaf = this.levels[0][index];
        if (!leaf) throw new Error(`leaf index ${index} out of range`);
        return leaf;
    }

    path(index: number): MerklePath {
        this.leaf(index);
        const siblings: TreeNode[] = [];
        const isRight: boolean[] = [];
        for (let l = 0; l < this.depth; l++) {
            siblings.push(this.levels[l][index ^ 1] ?? this.empty[l]);
            isRight.push((index & 1) === 1);
            index >>= 1;
        }
        return { siblings, isRight };
    }
}