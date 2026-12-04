import { hashLeaf, hashNode } from "./src/poseidon.js";

function assert(condition: boolean, msg: string) {
    if (!condition) throw new Error(`FAIL: ${msg}`);
    console.log(`PASS: ${msg}`);
}

// deterministic
const h1 = hashLeaf(1n, 100n);
const h2 = hashLeaf(1n, 100n);
assert(h1 === h2, "same inputs -> same hash");

// different inputs -> different hash
const h3 = hashLeaf(1n, 101n);
assert(h1 !== h3, "different balance -> different hash");

// node hash changes when sum changes
const n1 = hashNode(h1, 100n, h3, 101n);
const n2 = hashNode(h1, 999n, h3, 101n);
assert(n1 !== n2, "swapping sum breaks node hash");

console.log("\nSample leaf hash (1n, 100n):", h1.toString());

// ---- Merkle Sum Tree input validation ----
import { buildTree, getProof, MAX_U64 } from "./src/merkleTree.js";

function throws(fn: () => unknown, msg: string) {
    let threw = false;
    try { fn(); } catch { threw = true; }
    assert(threw, msg);
}

throws(() => buildTree([{ secret: 1n, balance: -1n }]), "negative balance rejected");
throws(() => buildTree([{ secret: 1n, balance: MAX_U64 + 1n }]), "balance >= 2^64 rejected");
throws(() => buildTree([{ secret: 1n, balance: MAX_U64 }, { secret: 2n, balance: 1n }]), "u64 total overflow rejected");
throws(() => buildTree([{ secret: 7n, balance: 1n }, { secret: 7n, balance: 1n }]), "duplicate secret rejected");
throws(() => buildTree([{ secret: 0n, balance: 1n }]), "zero secret (padding secret) rejected");
throws(() => buildTree(Array.from({ length: 5 }, (_, i) => ({ secret: BigInt(i + 1), balance: 1n }))), "too many leaves for circuit depth rejected");
throws(() => getProof(buildTree([{ secret: 1n, balance: 1n }]), 4), "out-of-range leaf index rejected");

const small = buildTree([{ secret: 1n, balance: 5n }]);
assert(getProof(small, 0).pathElements.length === 2, "single-user tree still padded to circuit depth");
