// Builds the liabilities tree from a CSV export and commits it on-chain.
// Usage: tsx src/publishEpoch.ts <accounts.csv> <epoch-label> <snapshot-unix-time>
// Env: RPC_URL, REGISTRY, PUBLISHER_KEY, SALT_KEY
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { toHex } from "viem";
import { SumTree } from "./merkleTree.js";
import { loadSaltKey, parseAccounts, toLeaves } from "./accounts.js";
import { send } from "./chain.js";

const [csvPath, label, snapshotAt] = process.argv.slice(2);
if (!csvPath || !/^[\w-]+$/.test(label ?? "") || !/^\d+$/.test(snapshotAt ?? "")) {
    throw new Error("usage: publishEpoch.ts <accounts.csv> <epoch-label> <snapshot-unix-time>");
}

const csv = readFileSync(csvPath, "utf-8");
const { root } = new SumTree(toLeaves(parseAccounts(csv), label, loadSaltKey()));

// Save the exact input first: without it no user proof can be generated later.
const dir = new URL(`../epochs/${label}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("accounts.csv", dir), csv, { mode: 0o600, flag: "wx" });

const { hash, result: epochId } = await send("PUBLISHER_KEY", "publish", [
    toHex(root.hash, { size: 32 }), root.sum, BigInt(snapshotAt),
]);
writeFileSync(new URL("epoch.json", dir), JSON.stringify({ label, epochId: String(epochId), tx: hash }, null, 2));
console.log(`epoch ${epochId} published: liabilities ${root.sum}, tx ${hash}`);