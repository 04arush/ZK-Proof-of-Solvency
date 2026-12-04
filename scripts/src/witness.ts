// Builds the demo Merkle Sum Tree and writes the circuit inputs for one user to
// scripts/witness.json (gitignored: it contains the user's secret and balance).
//
// Usage: npx tsx src/witness.ts [leafIndex]
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { buildTree, getProof } from "./merkleTree.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Demo data only. Real secrets must be random 254-bit values: a small secret lets anyone
// who sees a leaf hash brute-force the balance behind it.
const users = [
    { secret: 111n, balance: 100n },
    { secret: 222n, balance:  50n },
    { secret: 333n, balance:  80n },
    { secret: 444n, balance:  70n },
];

const leafIndex = Number(process.argv[2] ?? 0);
if (!Number.isInteger(leafIndex) || leafIndex < 0 || leafIndex >= users.length) {
    throw new Error(`leafIndex must be an integer in [0, ${users.length - 1}]`);
}

const levels = buildTree(users);
const proof = getProof(levels, leafIndex);

const inputs = {
    balance: users[leafIndex].balance.toString(),
    secret: users[leafIndex].secret.toString(),
    path_hashes: proof.pathElements.map((n) => n.hash.toString()),
    path_sums: proof.pathElements.map((n) => n.sum.toString()),
    path_indices: proof.pathIndices.map((i) => i === 1),
    root_hash: proof.root.hash.toString(),
    root_sum: proof.root.sum.toString(),
};

writeFileSync(resolve(__dirname, "../witness.json"), JSON.stringify(inputs, null, 2));
console.log(`witness.json written for leaf ${leafIndex} (root sum ${proof.root.sum})`);
