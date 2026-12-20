// Run by the USER. Needs no trust in the operator beyond the registry address.
// Usage: tsx src/verifyUser.ts <bundle.json> <account-id> <balance>
// Env: RPC_URL, REGISTRY
import { readFileSync } from "fs";
import { toHex } from "viem";
import { hashLeaf } from "./poseidon.js";
import { userIdOf } from "./accounts.js";
import { abi, publicClient, registry } from "./chain.js";

const [bundlePath, accountId, balance] = process.argv.slice(2);
if (!bundlePath || !accountId || !/^\d+$/.test(balance ?? "")) {
    throw new Error("usage: verifyUser.ts <bundle.json> <account-id> <balance>");
}
const bundle = JSON.parse(readFileSync(bundlePath, "utf-8"));

// The id and balance come from the user, never from the operator's bundle.
const leaf = toHex(hashLeaf(userIdOf(accountId), BigInt(bundle.salt), BigInt(balance)), { size: 32 });
const contract = { address: registry(), abi } as const;
const client = publicClient();
const epochId = BigInt(bundle.epochId);

const [included, epoch, count, reserves, solvent] = await Promise.all([
    client.readContract({ ...contract, functionName: "verifyInclusion", args: [epochId, leaf, bundle.proof] }),
    client.readContract({ ...contract, functionName: "epochs", args: [epochId] }),
    client.readContract({ ...contract, functionName: "epochCount" }),
    client.readContract({ ...contract, functionName: "reserves" }),
    client.readContract({ ...contract, functionName: "isSolvent" }),
]);
console.log(`balance included in epoch ${epochId}: ${included}`);
console.log(`snapshot taken at:  ${new Date(Number(epoch[2]) * 1000).toISOString()}`);
console.log(`latest epoch:       ${epochId === count - 1n}`);
console.log(`liabilities:        ${epoch[1]}`);
console.log(`reserves now:       ${reserves}`);
console.log(`solvent now:        ${solvent}`);
process.exit(included && solvent ? 0 : 1);