// Writes a real proof for the Solidity tests. Demo data only.
import { mkdirSync, writeFileSync } from "fs";
import { SumTree } from "./merkleTree.js";
import { parseAccounts, toLeaves } from "./accounts.js";
import { createProver } from "./prover.js";

const accounts = parseAccounts("account_id,balance\nalice,100\nbob,50\ncarol,80\ndave,70");
const leaves = toLeaves(accounts, "fixture", Buffer.alloc(32, 1));
const prover = await createProver();
const inclusion = await prover.prove(new SumTree(leaves), 1, leaves[1]);
await prover.destroy();

const dir = new URL("../../contracts/test/fixtures/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("inclusion.json", dir), JSON.stringify(inclusion, null, 2) + "\n");
console.log("inclusion.json written");