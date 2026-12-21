# Zero-Knowledge Proof of Solvency (ZK-PoS)

A custodian (an exchange, for example) proves on-chain that the funds it holds cover what it owes its customers. Each customer can check that their own balance is counted, without anyone learning another customer's balance.

**[Try the live demo](https://04arush.github.io/ZK-Proof-of-Solvency/)**: 12 made-up customers on the Sepolia test network.

| | Sepolia address |
|---|---|
| `SolvencyRegistry` | [`0xE9558b2FFFa79ae52a3E92797D898abdaB88c7E5`](https://sepolia.etherscan.io/address/0xE9558b2FFFa79ae52a3E92797D898abdaB88c7E5) |
| `HonkVerifier` | [`0x40019c9f2126FFDe15DE15E3C038440DB5e6d8C6`](https://sepolia.etherscan.io/address/0x40019c9f2126FFDe15DE15E3C038440DB5e6d8C6) |

## What it proves

Solvency has two sides, and this project proves both:

- **Liabilities.** The operator commits the root of a Merkle sum tree of every customer balance, together with the total. A customer proves, with a zero-knowledge proof, that a leaf built from *their own* account ID and balance is in that tree. The circuit uses `u128` for every balance and running sum, and overflow is checked. So no negative or wrapped-around amount can hide part of the total.
- **Reserves.** The operator registers its reserve wallets. Each wallet signs an EIP-712 message to prove the operator controls it, and smart-contract wallets such as Safe can sign through ERC-1271. The contract reads their balances directly. A snapshot can't be published unless reserves cover the committed total (`Insolvent` revert). After that, `isSolvent()` stays true only while the latest snapshot is fresh and the reserves still cover it.

Customers check for free. `verifyInclusion` is a `view` function, so the check is an `eth_call` and costs no gas.

## How a check works

```
operator                                         customer (browser or CLI)
────────                                         ─────────────────────────
accounts.csv ──► Merkle sum tree ──► publish(root, total)   ──►  SolvencyRegistry (on-chain)
                       │                                           ▲    │  reserves() ≥ total ?
                       └─► one proof file per customer             │    ▼
                           { epochId, salt, proof }  ──────►  leaf = Poseidon(userId, salt, balance)
                                                              verifyInclusion(epochId, leaf, proof)
```

The proof file has no balance, path or neighbour data in it. The customer types their own account ID and balance. If the operator recorded a different balance, even off by one unit, the check fails. Only the leaf hash and the proof leave the browser.

## Prerequisites

| Tool | Version |
|---|---|
| [Nargo](https://noir-lang.org/docs/getting_started/quick_start) | `1.0.0` |
| [Foundry](https://getfoundry.sh) | `1.11.0` (CI pins `v1.9.0`) |
| Node.js | `26` |

Proving and verifier generation use `@aztec/bb.js` `5.3.0` from npm, so no separate `bb` CLI is needed.

## Setup

```bash
git clone --recurse-submodules git@github.com:04arush/ZK-Proof-of-Solvency.git
cd ZK-Proof-of-Solvency

(cd circuits/inclusion_proof && nargo compile)
(cd scripts && npm ci)
(cd contracts && forge build)
(cd web && npm ci)
```

## Tests

```bash
(cd circuits/inclusion_proof && nargo test)    # 7 circuit tests, including the attacks
(cd scripts && npm test && npm run typecheck)  # tree, ID and salt rules, CSV parsing
(cd contracts && forge test)                   # 11 registry tests, one fuzz test
(cd web && npm test)                           # the page computes the same leaf as the scripts
(cd scripts && npm run e2e)                    # full run on a local Anvil chain
(cd scripts && WEB=1 npm run e2e)              # ...and the same checks in headless Chrome
```

The end-to-end run deploys everything to a throwaway Anvil node, publishes a snapshot and generates a proof. It then checks three cases:

- **Honest balance:** the check passes.
- **Balance off by 1 wei:** the check fails.
- **Reserves leave after publishing:** the proof still verifies, but `isSolvent()` turns false.

With `WEB=1`, it also runs the checker page in Chrome. The test confirms that the page never sends the account ID or balance over the network.

CI runs all of this on every push and pull request. It also regenerates the Solidity verifier from the circuit and fails if it differs from the committed one.

`forge coverage` on `SolvencyRegistry.sol`: **100%** lines, statements, branches and functions. The generated `UltraHonkVerifier.sol` and the deploy script are left out.

## Running it on a network

Every script reads its settings from environment variables. Load private keys with `read -rsp` so they stay out of your shell history, and `unset` them when you're done.

```bash
export RPC_URL=...                      # e.g. https://ethereum-sepolia-rpc.publicnode.com
export ASSET=0x0000000000000000000000000000000000000000  # native ETH, or an ERC-20 address
export MAX_AGE=172800                   # seconds a snapshot counts as current
export OWNER=0x... PUBLISHER=0x...      # owner should be a multisig in production

cd contracts
forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$KEY" --broadcast
export REGISTRY=0x...                   # printed by the script

cd ../scripts
export OWNER_KEY=... PUBLISHER_KEY=... RESERVE_KEY=...
export SALT_KEY=$(openssl rand -hex 32) # keep it secret, and keep it: proofs need it

npx tsx src/registerWallet.ts                                       # reserve wallet signs, owner registers
npx tsx src/publishEpoch.ts accounts.csv epoch-1 <snapshot-unix-time>  # build the tree, publish root + total
npx tsx src/proveUsers.ts epoch-1 [account-id]                      # proof file(s) in epochs/epoch-1/bundles/
npx tsx src/verifyUser.ts <bundle.json> <account-id> <balance>     # the customer-side check, from a terminal
```

`accounts.csv` has the header `account_id,balance`, with balances as whole numbers in the asset's smallest unit (wei for ETH). `scripts/epochs/` holds every balance and salt, so it is gitignored.

### The checker page

```bash
cd web
cp .env.example .env      # set VITE_REGISTRY and the other values. They are public, so no secrets.
npm run dev
```

To refresh the demo customers after publishing a snapshot:

```bash
cd scripts
npx tsx src/proveUsers.ts demo-1
npx tsx src/exportDemo.ts demo-1   # copies the proof files into web/public/demo/
```

`.github/workflows/pages.yml` builds the page and publishes it to GitHub Pages on every push to `main`.

## Project structure

```
circuits/inclusion_proof/  Noir circuit: leaf → root inclusion with u128 sums (depth 20, about 1M accounts)
contracts/                 SolvencyRegistry, the generated HonkVerifier, deploy script, Forge tests
scripts/                   Tree builder, proving, publishing, wallet registration, user check, e2e
web/                       Static checker page (Vite + viem), run entirely in the browser
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the design, the attacks it stops and what it does not cover.

## Limitations

- **Omitted accounts are only caught by customers who check.** If the operator leaves out a fraction `f` of accounts and `k` customers check, the chance that nobody notices is `(1 − f)^k`.
- **Reserves are checked at publish tibecause it's your call whetme and on every read, not over time.** Borrowed funds that are returned later would only show up as `isSolvent()` turning false afterwards.
- **One registry covers one asset on one chain.** The same funds could still be claimed by two unrelated registries.
- **Not audited.** This is a portfolio project, so don't use it to hold or report on real funds.

## Credits

- **Summa (PSE):** inspired by the proof-of-solvency work of the Privacy & Scaling Explorations team at the Ethereum Foundation.
- **Noir & Barretenberg:** circuit language and UltraHonk proving system by Aztec.
- **OpenZeppelin Contracts:** `Ownable2Step`, `EIP712`, `SignatureChecker`.

## License

MIT. See [LICENSE.md](./LICENSE.md).
