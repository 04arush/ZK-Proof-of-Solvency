# System Architecture & Design Decisions

How the Zero-Knowledge Proof of Solvency (ZK-PoS) system is put together, which attacks it stops, and what it still leaves to trust.

Solvency means **reserves ≥ liabilities**. The two sides are proved differently:

| Side | Who supplies the number | How it is checked |
|---|---|---|
| Liabilities | The operator commits a Merkle sum tree root and its total | Each customer proves their own balance is in the tree (ZK proof, `verifyInclusion`) |
| Reserves | Read on-chain from registered wallets | Each wallet signs an EIP-712 message. `publish` reverts if reserves < total, and `isSolvent()` re-checks on every call |

---

## 1. The liabilities tree

### Merkle sum tree

Every node stores a **hash** and the **sum** of all balances beneath it, and the sums are inside the hashes:

```
leaf   = Poseidon3(userId, salt, balance)                       sum = balance
parent = Poseidon4(left.hash, left.sum, right.hash, right.sum)  sum = left.sum + right.sum
```

```
                     root  (hash, sum = 300 = total liabilities)
                    /                                       \
          AB (hash, 150)                               CD (hash, 150)
          /           \                                /           \
   A (leaf, 100)   B (leaf, 50)                 C (leaf, 80)   D (leaf, 70)
```

The sums are hashed, so an operator can't change a sum anywhere without changing the root. The root and the total are published together. The circuit checks that the total it recomputes equals the published total, so the total can't be understated.

The tree has a fixed depth of **20** (2^20 = 1,048,576 accounts). The builder only stores non-empty nodes, and fills empty subtrees with precomputed hashes of zero leaves. A small epoch doesn't build a million-leaf tree.

### What a leaf is made of

| Field | Rule | Why |
|---|---|---|
| `userId` | First 31 bytes of `sha256("zkpos:user:v1:" + lowercase(trim(accountId)))` | Public rule, so customers compute it themselves from an ID they recognise. Two customers can't share one leaf. |
| `salt` | First 31 bytes of `HMAC-SHA256(SALT_KEY, JSON([epoch, accountId]))` | Secret per customer and per epoch. It hides the balance in the leaf hash and stops leaves from being linked across epochs. |
| `balance` | Integer in the asset's smallest unit, `u128` | Wide enough for any 18-decimal token supply. |

Values are cut to 31 bytes so they always fit in the BN254 scalar field. The tree builder rejects duplicate `userId`s, negative balances, balances above `u128`, and totals that overflow `u128`. The CSV parser stops the run on any line that isn't `account_id,<digits>`, instead of skipping it.

---

## 2. Why every sum is `u128`

The main attack on proof of solvency is the **negative balance attack**. An operator that owes 1,000 ETH but holds 600 adds a fake account with −400. The tree total is now 600, and every honest customer's proof still verifies.

In a circuit, "−400" is the field element `p − 400`, a huge number that adds up modulo `p`. The circuit stops this by typing everything as `u128`:

- `balance: u128` and `path_sums: [u128; 20]`. Noir range-checks integer inputs, so a field element like `p − 400` can't be passed in.
- The running sum is a `u128`, and Noir checks every addition for overflow (`test_sum_overflow_fails`). A sum can't wrap around either.

So `root_sum = balance + Σ sibling sums`, where every term is between 0 and 2^128. Any account hidden in a sibling subtree can only add to the total, never take from it.

The circuit tests cover the attacks:

| Test | Attack |
|---|---|
| `test_wrong_balance_fails` | The operator recorded a different balance than the customer sees |
| `test_other_users_id_fails` | A proof for one customer is shown to another |
| `test_tampered_sibling_sum_fails` | A sum on the path is lowered |
| `test_understated_total_fails` | The published total is lower than the tree's |
| `test_sum_overflow_fails` | A sum wraps around `u128` |

---

## 3. Reserves and the registry

`SolvencyRegistry.sol` covers **one asset on one chain** (`address(0)` means native ETH).

```
owner (multisig)  ── registerWallet(wallet, deadline, sig) ── removeWallet ── setPublisher
publisher (hot)   ── publish(root, liabilities, snapshotAt)
anyone            ── reserves()  isSolvent()  verifyInclusion(epochId, leaf, proof)
```

- **Proof of control.** A wallet is only added with an EIP-712 signature *from that wallet* over `(wallet, asset, deadline)`. The signature is bound to this registry and chain, and it expires. `SignatureChecker` accepts both normal accounts and ERC-1271 smart wallets (Safe).
- **Solvency at publish time.** `publish` reverts with `Insolvent(reserves, liabilities)` if the wallets don't hold enough. The live balances and the total are stored in the `EpochPublished` event.
- **Solvency now.** `isSolvent()` is true only if the latest snapshot is no older than `maxAge` *and* the current reserves still cover it. If the money leaves after publishing, the page turns red.
- **Snapshot rules.** `snapshotAt` can't be in the future or already older than `maxAge`, and each snapshot must be later than the previous one. An operator can't publish an old, smaller snapshot.
- **Split roles.** The `owner` (`Ownable2Step`, meant to be a multisig) controls which wallets count. The `publisher` is a hot key that can only publish, and only when reserves cover the total.
- **Bounded cost.** At most 50 wallets (`MAX_WALLETS`), so `reserves()` always stays callable.

`verifyInclusion` builds the public inputs `[leaf, root, liabilities]` from storage. The caller can't choose the root or the total. A verifier revert counts as `false`.

---

## 4. Data flow

```
+---------------------------------------------------------------+
| Operator (scripts/, offline)                                  |
|  publishEpoch.ts  accounts.csv → leaves → SumTree             |
|                   saves epochs/<label>/accounts.csv (0600)    |
|                   publish(root.hash, root.sum, snapshotAt) ───┼──► SolvencyRegistry
|  proveUsers.ts    for each customer: path → Noir witness →    |
|                   UltraHonk proof (bb.js, EVM target)         |
|                   bundles/<userId>.json = {epochId,salt,proof}|
+-------------------------------+-------------------------------+
                                | delivered to each customer after they log in
                                v
+---------------------------------------------------------------+
| Customer (web/ page or verifyUser.ts)                         |
|  types account ID + balance, loads proof file                 |
|  leaf = Poseidon3(userId(id), salt, balance)   (local)        |
|  eth_call verifyInclusion(epochId, leaf, proof) ──────────────┼──► HonkVerifier.verify
|  eth_call epochs / reserves / isSolvent  (same block)         |
+---------------------------------------------------------------+
```

The proof is the zero-knowledge UltraHonk variant. It reveals only its three public inputs, so the path, the neighbouring hashes and the neighbouring sums stay hidden.

---

## 5. Engineering decisions

### The customer types their own balance
The proof file has `epochId`, `salt` and `proof` only. If the file contained the balance, a dishonest operator could hand out a file that "verifies" a number the customer never compared. Here the leaf is rebuilt from what the customer types, so a balance recorded even 1 wei wrong fails the check.

### The checker page sends nothing private
`web/` is a static page with no back end. It hashes the account ID and balance locally and sends only the leaf and the proof to the RPC endpoint. The page also has these safeguards:

- **Content-Security-Policy:** set at build time, so the page can only run its own scripts, styles and fonts. Network requests stay open to any HTTPS endpoint, because a visitor can choose their own RPC.
- **Same-block reads:** every value is read at the same block, so the status can't mix two states.
- **Wrong-network check:** the page refuses an RPC endpoint that is on a different chain.
- **Browser test:** the headless Chrome test records every request and fails if the ID or balance appears in any form.

### Hashing parity with Noir's Poseidon
Early on, a hand-rolled Poseidon2 sponge didn't match `poseidon-lite` off-chain. Classic Poseidon had moved out of Noir's standard library into [`noir-lang/poseidon`](https://github.com/noir-lang/poseidon). That library's README cited `v0.1.1`, while the working release was `v0.3.0`. The circuit pins `v0.3.0` and uses `hash_3` and `hash_4`, which match `poseidon-lite`'s `poseidon3` and `poseidon4`. A shared test vector (`test_leaf_hash_matches_ts` and `scripts/test/tree.test.ts`) keeps them in step.

### The verifier is reproducible
`UltraHonkVerifier.sol` is generated from the compiled circuit by `npm run verifier`. CI regenerates it and fails on any difference, so the deployed verifier always matches the circuit in the repo. It's built with `optimizer_runs = 1` so it stays under the 24 KB contract size limit.

### Secrets stay out of git
`scripts/epochs/` (every balance and salt), `.env` files, Foundry's `broadcast/` and `cache/`, and Noir's `Prover.toml` are all gitignored. Epoch files are written with mode `0600`, and `publishEpoch.ts` won't overwrite an existing epoch. `SALT_KEY` must be kept: every proof for an epoch depends on it, and anyone who has it can compute every salt.

### Coverage scope
`SolvencyRegistry.sol` has 100% line, branch and function coverage, including a fuzz test of the reserves-vs-liabilities check. Two files are left out:

- **`UltraHonkVerifier.sol`:** generated code, tested through real proofs in `test_verifyInclusion` and the end-to-end run.
- **`Deploy.s.sol`:** a deploy script with no contract logic of its own.

---

## 6. Limitations

- **Omitted accounts.** An operator can leave customers out of the tree. Only those customers can notice, by checking. If a fraction `f` is left out and `k` random customers check, the chance nobody notices is `(1 − f)^k`. So the guarantee gets stronger the more customers check.
- **Borrowed reserves.** Balances are read when `publish` runs and whenever someone calls `isSolvent()`. Funds borrowed just for publishing would show up as insolvency once they are returned, but only for anyone who reads it then.
- **Shared reserves.** Two registries (two operators, or two chains) could register wallets that are the same funds bridged or lent between them. A registry only sees its own wallets.
- **Neighbour privacy relies on the ZK proof.** The tree itself still holds exact neighbour sums. They stay private because the proof hides them and the bundles never contain the path. The operator's `epochs/` folder must be protected like the customer database.
- **One proof per customer per epoch.** Each proof takes about 1 second on a laptop, so a million customers need hours of proving per snapshot. Batching or recursive proofs would fix this, at the cost of a much more complex circuit.
- **Not audited.** This is an educational and portfolio project. Don't use it to hold or report on real funds.
