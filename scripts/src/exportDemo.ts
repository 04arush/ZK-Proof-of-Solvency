// Copies an epoch's customers and proof files into the checker page as demo customers.
// Demo data only: a real operator never publishes anyone's proof file.
// Usage: tsx src/exportDemo.ts <epoch-label>     (run proveUsers.ts for everyone first)
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { formatEther } from "viem";
import { parseAccounts, userIdOf } from "./accounts.js";

const [label] = process.argv.slice(2);
if (!/^[\w-]+$/.test(label ?? "")) throw new Error("usage: exportDemo.ts <epoch-label>");

const epoch = new URL(`../epochs/${label}/`, import.meta.url);
const out = new URL("../../web/public/demo/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const accounts = parseAccounts(readFileSync(new URL("accounts.csv", epoch), "utf-8"));
const customers = accounts.map(({ accountId, balance }, i) => {
    const file = `customer-${i + 1}.json`;
    copyFileSync(new URL(`bundles/${userIdOf(accountId).toString(16)}.json`, epoch), new URL(file, out));
    return { accountId, balance: formatEther(balance), file }; // ETH has 18 decimals
});
writeFileSync(new URL("customers.json", out), JSON.stringify(customers, null, 2) + "\n");
console.log(`${customers.length} demo customers written to web/public/demo/`);
