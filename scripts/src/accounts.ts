import { createHash, createHmac } from "crypto";
import type { Leaf } from "./merkleTree.js";

export type Account = { accountId: string; balance: bigint };

// 31 bytes always fit in the BN254 scalar field.
const toField = (digest: Buffer) => BigInt("0x" + digest.subarray(0, 31).toString("hex"));

export const normaliseAccountId = (id: string) => id.trim().toLowerCase();

// Public rule, so that users can recompute their own id.
export function userIdOf(accountId: string): bigint {
    return toField(createHash("sha256").update("zkpos:user:v1:" + normaliseAccountId(accountId)).digest());
}

// Secret per user and per epoch: hides the balance and stops linking leaves across epochs.
export function saltOf(saltKey: Buffer, epoch: string, accountId: string): bigint {
    return toField(
        createHmac("sha256", saltKey).update(JSON.stringify([epoch, normaliseAccountId(accountId)])).digest(),
    );
}

export function loadSaltKey(): Buffer {
    const hex = process.env.SALT_KEY ?? "";
    if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("SALT_KEY must be 32 bytes of hex (openssl rand -hex 32)");
    return Buffer.from(hex, "hex");
}

// CSV with header `account_id,balance`. Balances are integers in the asset's smallest unit.
export function parseAccounts(csv: string): Account[] {
    const [header, ...rows] = csv.trim().split(/\r?\n/);
    if (header !== "account_id,balance") throw new Error("expected CSV header: account_id,balance");
    return rows.map((row, i) => {
        const match = /^([^,"]+),(\d+)$/.exec(row);
        // A negative or fractional balance must stop the run, never be skipped.
        if (!match || !normaliseAccountId(match[1])) throw new Error(`CSV line ${i + 2} is invalid`);
        return { accountId: normaliseAccountId(match[1]), balance: BigInt(match[2]) };
    });
}

export function toLeaves(accounts: Account[], epoch: string, saltKey: Buffer): Leaf[] {
    return accounts.map(({ accountId, balance }) => ({
        userId: userIdOf(accountId),
        salt: saltOf(saltKey, epoch, accountId),
        balance,
    }));
}