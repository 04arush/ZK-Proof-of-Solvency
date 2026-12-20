// Proves control of a reserve wallet and registers it.
// Env: RPC_URL, REGISTRY, OWNER_KEY, RESERVE_KEY
import { abi, accountFrom, publicClient, registry, send } from "./chain.js";

const client = publicClient();
const wallet = accountFrom("RESERVE_KEY");
const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
const signature = await wallet.signTypedData({
    domain: {
        name: "SolvencyRegistry", version: "1",
        chainId: await client.getChainId(), verifyingContract: registry(),
    },
    types: {
        ReserveWallet: [
            { name: "wallet", type: "address" },
            { name: "asset", type: "address" },
            { name: "deadline", type: "uint256" },
        ],
    },
    primaryType: "ReserveWallet",
    message: {
        wallet: wallet.address,
        asset: await client.readContract({ address: registry(), abi, functionName: "asset" }),
        deadline,
    },
});
const { hash } = await send("OWNER_KEY", "registerWallet", [wallet.address, deadline, signature]);
console.log(`registered ${wallet.address} in ${hash}`);