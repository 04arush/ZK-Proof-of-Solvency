# Contracts

| File | What it is |
|---|---|
| `src/SolvencyRegistry.sol` | Holds published snapshots and reserve wallets, and checks solvency and customer proofs |
| `src/UltraHonkVerifier.sol` | `HonkVerifier`, generated from the circuit. Don't edit it. Run `npm run verifier` in `scripts/` instead |
| `script/Deploy.s.sol` | Deploys the verifier and the registry |
| `test/SolvencyRegistry.t.sol` | 11 tests, including one fuzz test |
| `test/fixtures/inclusion.json` | A real proof used by the tests. Regenerate it with `npm run fixture` in `scripts/` |

Dependencies (git submodules in `lib/`): OpenZeppelin Contracts `v5.7.0`, forge-std `v1.18.0`. Compiled with solc `0.8.30`, optimizer on with `runs = 1` to keep the verifier under the contract size limit.

## Commands

```bash
git submodule update --init --recursive   # if you cloned without --recurse-submodules
forge build
forge test
forge coverage --no-match-coverage "(script|UltraHonkVerifier)"
```

## Deploy

```bash
export ASSET=0x0000000000000000000000000000000000000000  # native ETH, or an ERC-20 address
export MAX_AGE=172800                                    # seconds a snapshot counts as current
export OWNER=0x... PUBLISHER=0x...
forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$KEY" --broadcast
```

The script prints `REGISTRY=0x...`. Wallet registration and publishing are done from `scripts/`. See the [main README](../README.md#running-it-on-a-network).

## Registry API

| Function | Caller | Notes |
|---|---|---|
| `registerWallet(wallet, deadline, signature)` | owner | EIP-712 `ReserveWallet(wallet, asset, deadline)` signed by `wallet`, which can be an EOA or an ERC-1271 wallet. Max 50 wallets |
| `removeWallet(wallet)` | owner | |
| `setPublisher(publisher)` | owner | Ownership uses `Ownable2Step` |
| `publish(root, liabilities, snapshotAt)` | publisher | Reverts `Insolvent` if `reserves() < liabilities`, and `InvalidSnapshot` if the snapshot is in the future, stale, or not newer than the last one |
| `reserves()` | anyone | Live total balance of the registered wallets |
| `isSolvent()` | anyone | The latest snapshot is within `maxAge`, and `reserves()` still covers it |
| `verifyInclusion(epochId, leaf, proof)` | anyone | `view`, free through `eth_call`. Public inputs come from storage, and returns `false` on any verifier error |
| `epochs(i)`, `epochCount()`, `wallets()` | anyone | |
