// Writes one proof bundle per user, to be delivered through an authenticated channel.
// Usage: tsx src/proveUsers.ts <epoch-label> [account-id]     (no account id = everyone)
// Env: SALT_KEY
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { SumTree } from "./merkleTree.js";
import { loadSaltKey, normaliseAccountId, parseAccounts, toLeaves } from "./accounts.js";
import { createProver } from "./prover.js";

const [label, only] = process.argv.slice(2);
if (!/^[\w-]+$/.test(label ?? "")) throw new Error("usage: proveUsers.ts <epoch-label> [account-id]");

const dir = new URL(`../epochs/${label}/`, import.meta.url);
const { epochId } = JSON.parse(readFileSync(new URL("epoch.json", dir), "utf-8"));
const accounts = parseAccounts(readFileSync(new URL("accounts.csv", dir), "utf-8"));
const leaves = toLeaves(accounts, label, loadSaltKey());
const tree = new SumTree(leaves);

const targets = accounts.flatMap((a, i) => (!only || a.accountId === normaliseAccountId(only) ? [i] : []));
if (targets.length === 0) throw new Error(`account ${only} is not in epoch ${label}`);

mkdirSync(new URL("bundles/", dir), { recursive: true });
const prover = await createProver();
for (const i of targets) {
    const { proof } = await prover.prove(tree, i, leaves[i]);
    // No path, neighbour sums or balance in here: the user supplies their own balance.
    const bundle = { epochId, salt: leaves[i].salt.toString(), proof };
    writeFileSync(new URL(`bundles/${leaves[i].userId.toString(16)}.json`, dir), JSON.stringify(bundle), { mode: 0o600 });
}
await prover.destroy();
console.log(`${targets.length} bundle(s) written`);