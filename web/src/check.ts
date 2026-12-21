import { hexToBigInt, isHex, parseAbi, parseUnits, sha256, stringToBytes, toHex } from "viem";
import type { Address, Hex, PublicClient } from "viem";
import { poseidon3 } from "poseidon-lite/poseidon3";

const abi = parseAbi([
    "function epochCount() view returns (uint256)",
    "function epochs(uint256) view returns (bytes32 root, uint128 liabilities, uint64 snapshotAt, uint64 publishedAt)",
    "function reserves() view returns (uint256)",
    "function isSolvent() view returns (bool)",
    "function verifyInclusion(uint256 epochId, bytes32 leaf, bytes proof) view returns (bool)",
]);

export type Bundle = { epochId: bigint; salt: bigint; proof: Hex };
export type Status = { epochId: bigint; owed: bigint; held: bigint; snapshotAt: Date; solvent: boolean };

/** Same rule as userIdOf in scripts/src/accounts.ts: first 31 bytes of a SHA-256. */
export function userIdOf(accountId: string): bigint {
    const digest = sha256(stringToBytes("zkpos:user:v1:" + accountId.trim().toLowerCase()));
    return hexToBigInt(digest.slice(0, 2 + 62) as Hex);
}

export function leafOf(accountId: string, salt: bigint, balance: bigint): Hex {
    return toHex(poseidon3([userIdOf(accountId), salt, balance]), { size: 32 });
}

/** "1,234.5" -> smallest unit. Refuses extra decimals, which parseUnits would silently round. */
export function parseBalance(text: string, decimals: number): bigint {
    const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text.trim());
    if (!match) throw new Error("Enter your balance as a number, such as 1234.5.");
    if ((match[2]?.length ?? 0) > decimals) throw new Error(`Use at most ${decimals} decimal places.`);
    return parseUnits(`${match[1].replaceAll(",", "")}.${match[2] ?? "0"}`, decimals);
}

export function parseBundle(text: string): Bundle {
    try {
        const { epochId, salt, proof } = JSON.parse(text);
        if (/^\d+$/.test(epochId) && /^\d+$/.test(salt) && isHex(proof)) {
            return { epochId: BigInt(epochId), salt: BigInt(salt), proof };
        }
    } catch { /* reported below */ }
    throw new Error("This is not a proof file. Download it again from your account.");
}

/** Returns null when nothing has been published yet. Every value is read at the same block. */
export async function readStatus(client: PublicClient, address: Address, chainId: number): Promise<Status | null> {
    if ((await client.getChainId()) !== chainId) throw new Error("This RPC endpoint is on a different network.");
    const at = { address, abi, blockNumber: await client.getBlockNumber() } as const;
    const count = await client.readContract({ ...at, functionName: "epochCount" });
    if (count === 0n) return null;
    const epochId = count - 1n;
    const [epoch, held, solvent] = await Promise.all([
        client.readContract({ ...at, functionName: "epochs", args: [epochId] }),
        client.readContract({ ...at, functionName: "reserves" }),
        client.readContract({ ...at, functionName: "isSolvent" }),
    ]);
    return { epochId, owed: epoch[1], held, snapshotAt: new Date(Number(epoch[2]) * 1000), solvent };
}

/** Only the leaf and the proof leave the browser, never the account id or balance. */
export function isIncluded(client: PublicClient, address: Address, bundle: Bundle, leaf: Hex): Promise<boolean> {
    return client.readContract({
        address, abi, functionName: "verifyInclusion", args: [bundle.epochId, leaf, bundle.proof],
    });
}