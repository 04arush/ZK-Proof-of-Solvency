import { Noir } from "@noir-lang/noir_js";
import { Barretenberg, UltraHonkBackend } from "@aztec/bb.js";
import { readFileSync } from "fs";
import type { Leaf, SumTree } from "./merkleTree.js";

const circuit = JSON.parse(readFileSync(
    new URL("../../circuits/inclusion_proof/target/inclusion_proof.json", import.meta.url), "utf-8",
));
const target = { verifierTarget: "evm" } as const;

export type Inclusion = { leaf: string; root: string; total: string; proof: `0x${string}` };

export async function createProver() {
    const api = await Barretenberg.new();
    const backend = new UltraHonkBackend(circuit.bytecode, api);
    const noir = new Noir(circuit);

    return {
        async prove(tree: SumTree, index: number, l: Leaf): Promise<Inclusion> {
            const { siblings, isRight } = tree.path(index);
            const { witness } = await noir.execute({
                user_id: l.userId.toString(),
                salt: l.salt.toString(),
                balance: l.balance.toString(),
                path_hashes: siblings.map((s) => s.hash.toString()),
                path_sums: siblings.map((s) => s.sum.toString()),
                path_indices: isRight,
                leaf: tree.leaf(index).hash.toString(),
                root_hash: tree.root.hash.toString(),
                root_sum: tree.root.sum.toString(),
            });
            const proof = await backend.generateProof(witness, target);
            if (!(await backend.verifyProof(proof, target))) throw new Error(`proof ${index} is invalid`);
            const [leaf, root, total] = proof.publicInputs;
            return { leaf, root, total: BigInt(total).toString(), proof: `0x${Buffer.from(proof.proof).toString("hex")}` };
        },
        async solidityVerifier(): Promise<string> {
            return backend.getSolidityVerifier(await backend.getVerificationKey(target), target);
        },
        destroy: () => api.destroy(),
    };
}