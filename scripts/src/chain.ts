import { createPublicClient, createWalletClient, getAddress, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const abi = parseAbi([
    "function asset() view returns (address)",
    "function registerWallet(address wallet, uint256 deadline, bytes signature)",
    "function publish(bytes32 root, uint128 liabilities, uint64 snapshotAt) returns (uint256)",
    "function epochCount() view returns (uint256)",
    "function epochs(uint256) view returns (bytes32 root, uint128 liabilities, uint64 snapshotAt, uint64 publishedAt)",
    "function reserves() view returns (uint256)",
    "function isSolvent() view returns (bool)",
    "function verifyInclusion(uint256 epochId, bytes32 leaf, bytes proof) view returns (bool)",
]);

export function env(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
}

export const registry = () => getAddress(env("REGISTRY"));
export const publicClient = () => createPublicClient({ transport: http(env("RPC_URL")) });
export const accountFrom = (name: string) => privateKeyToAccount(env(name) as `0x${string}`);

/** Simulates first, so a revert is reported before any gas is spent. */
export async function send(keyName: string, functionName: "publish" | "registerWallet", args: any) {
    const client = publicClient();
    const account = accountFrom(keyName);
    const { request, result } = await client.simulateContract({
        address: registry(), abi, functionName, args, account,
    });
    const wallet = createWalletClient({ account, transport: http(env("RPC_URL")) });
    const hash = await wallet.writeContract({ ...request, chain: null } as any);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
    return { hash, result };
}