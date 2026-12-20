import { test } from "node:test";
import assert from "node:assert/strict";
import { hashLeaf, hashNode } from "../src/poseidon.js";
import { MAX_U128, SumTree } from "../src/merkleTree.js";
import { parseAccounts, saltOf, userIdOf } from "../src/accounts.js";

const leaf = (userId: bigint, balance: bigint) => ({ userId, salt: 9n, balance });

test("leaf hash matches the circuit", () => {
    // Same vector as test_leaf_hash_matches_ts in main.nr
    assert.equal(hashLeaf(1n, 2n, 100n), 21362129056158329025019672339647649050330365837101218665366675844875421984058n);
});

test("every path recomputes the root, including next to empty leaves", () => {
    const leaves = [5n, 0n, 7n, 11n, 13n].map((b, i) => leaf(BigInt(i + 1), b));
    const tree = new SumTree(leaves);
    assert.equal(tree.root.sum, 36n);
    leaves.forEach((_, i) => {
        let node = tree.leaf(i);
        const { siblings, isRight } = tree.path(i);
        siblings.forEach((s, l) => {
            const [a, b] = isRight[l] ? [s, node] : [node, s];
            node = { hash: hashNode(a.hash, a.sum, b.hash, b.sum), sum: a.sum + b.sum };
        });
        assert.deepEqual(node, tree.root);
    });
});

test("bad leaves are rejected", () => {
    assert.throws(() => new SumTree([]), /no leaves/);
    assert.throws(() => new SumTree([leaf(1n, -1n)]), /out of range/);
    assert.throws(() => new SumTree([leaf(1n, MAX_U128 + 1n)]), /out of range/);
    assert.throws(() => new SumTree([leaf(1n, MAX_U128), leaf(2n, 1n)]), /overflow/);
    assert.throws(() => new SumTree([leaf(1n, 1n), leaf(1n, 2n)]), /duplicate/);
    assert.throws(() => new SumTree([1n, 2n, 3n].map((i) => leaf(i, 1n)), 1), /too many/);
    assert.throws(() => new SumTree([leaf(1n, 1n)]).path(1), /out of range/);
});

test("CSV parsing is strict", () => {
    assert.deepEqual(parseAccounts("account_id,balance\n Alice ,5\n"), [{ accountId: "alice", balance: 5n }]);
    for (const bad of ["a,-5", "a,1.5", "a,", ",5", " ,5", "a,b,5", ""]) {
        assert.throws(() => parseAccounts("account_id,balance\nx,1\n" + bad + "\ny,1"), /line 3/);
    }
    assert.throws(() => parseAccounts("id,amount\na,1"), /header/);
});

test("ids ignore case, salts change per epoch and user", () => {
    const key = Buffer.alloc(32, 7);
    assert.equal(userIdOf("Alice"), userIdOf(" alice "));
    assert.notEqual(saltOf(key, "e1", "alice"), saltOf(key, "e2", "alice"));
    assert.notEqual(saltOf(key, "e1", "alice"), saltOf(key, "e1", "bob"));
});