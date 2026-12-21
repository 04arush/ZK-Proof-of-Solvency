import { createPublicClient, formatUnits, getAddress, http } from "viem";
import { isIncluded, leafOf, parseBalance, parseBundle, readStatus } from "./check.ts";
import type { Status } from "./check.ts";

const { VITE_REGISTRY, VITE_CHAIN_ID, VITE_RPC_URL, VITE_SYMBOL, VITE_DECIMALS } = import.meta.env;
const registry = getAddress(VITE_REGISTRY);
const decimals = Number(VITE_DECIMALS);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const rpc = $<HTMLInputElement>("rpc");
const form = $<HTMLFormElement>("check");
const button = $<HTMLButtonElement>("submit");
const client = () => createPublicClient({ transport: http(rpc.value) });
const message = (e: unknown) =>
    e instanceof Error && !("shortMessage" in e) ? e.message : "The network did not answer. Try another RPC endpoint.";

function amount(units: bigint): string {
    const [whole, fraction = ""] = formatUnits(units, decimals).split(".");
    const short = fraction.slice(0, 4).replace(/0+$/, "");
    return `${BigInt(whole).toLocaleString("en")}${short && "." + short} ${VITE_SYMBOL}`;
}

function showStatus(s: Status | null) {
    $("scale").hidden = !s;
    if (!s) {
        $("headline").textContent = "No snapshot has been published yet.";
        return;
    }
    const covered = s.held >= s.owed;
    $("headline").textContent = s.solvent
        ? "Reserves cover everything customers are owed."
        : covered ? "The last snapshot is too old to rely on." : "Reserves do not cover what customers are owed.";
    document.body.dataset.state = s.solvent ? "good" : "bad";

    const max = s.held > s.owed ? s.held : s.owed;
    for (const [id, value] of [["held", s.held], ["owed", s.owed]] as const) {
        $(`${id}-amount`).textContent = amount(value);
        $(`${id}-bar`).style.width = max === 0n ? "0" : `${Number((value * 10000n) / max) / 100}%`;
    }
    $("snapshot").textContent =
        `Balances recorded ${s.snapshotAt.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}. Reserves are read live.`;
}

async function refresh(): Promise<Status | null> {
    const status = await readStatus(client(), registry, Number(VITE_CHAIN_ID));
    showStatus(status);
    return status;
}

function showResult(kind: "good" | "bad" | "warn", title: string, text: string) {
    $("result").dataset.kind = kind;
    $("result-title").textContent = title;
    $("result-text").textContent = text;
    $("result").hidden = false;
}

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    $("result").hidden = true;
    button.disabled = true;
    button.textContent = "Checking…";
    try {
        const balance = parseBalance($<HTMLInputElement>("balance").value, decimals);
        const bundle = parseBundle(await $<HTMLInputElement>("bundle").files![0].text());
        const leaf = leafOf($<HTMLInputElement>("account").value, bundle.salt, balance);
        const status = await refresh();
        if (!status || bundle.epochId > status.epochId) {
            showResult("bad", "This proof is for a snapshot that does not exist", "Download the file again from your account.");
        } else if (!(await isIncluded(client(), registry, bundle, leaf))) {
            showResult("bad", "This balance is not counted",
                "Check that the account ID is right and that the balance is the one you had at the snapshot time. If both are right, report it and keep the file as evidence.");
        } else if (bundle.epochId !== status.epochId) {
            showResult("warn", "Counted, but in an older snapshot", "Download the latest proof file and check again.");
        } else {
            showResult("good", "Your balance is counted", `Exactly ${amount(balance)} of the total owed is yours.`);
        }
    } catch (error) {
        showResult("bad", "The check could not run", message(error));
    } finally {
        button.disabled = false;
        button.textContent = "Check my balance";
    }
});

rpc.value = VITE_RPC_URL;
$("unit").textContent = VITE_SYMBOL;
$("registry").textContent = registry;
const load = () => refresh().catch((error) => {
    delete document.body.dataset.state;
    $("scale").hidden = true;
    $("headline").textContent = message(error);
});
rpc.addEventListener("change", load);
void load();