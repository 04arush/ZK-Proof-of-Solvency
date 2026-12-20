import { writeFileSync } from "fs";
import { createProver } from "./prover.js";

const prover = await createProver();
writeFileSync(
    new URL("../../contracts/src/UltraHonkVerifier.sol", import.meta.url),
    await prover.solidityVerifier(),
);
await prover.destroy();
console.log("UltraHonkVerifier.sol written");