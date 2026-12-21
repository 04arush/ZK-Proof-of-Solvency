// Drives the built page in Chrome. Started by scripts/e2e.sh, which provides the chain and the bundle.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createTestClient, http, parseEther, publicActions } from "viem";
import { privateKeyToAddress } from "viem/accounts";
import { build, preview } from "vite";

const { RPC_URL, REGISTRY, RESERVE_KEY, BUNDLE, SCREENSHOTS } = process.env as Record<string, string>;
Object.assign(process.env, {
    VITE_REGISTRY: REGISTRY, VITE_CHAIN_ID: "31337", VITE_RPC_URL: RPC_URL, VITE_SYMBOL: "ETH", VITE_DECIMALS: "18",
});
const outDir = mkdtempSync(join(tmpdir(), "web-"));
const chain = createTestClient({ mode: "anvil", transport: http(RPC_URL) }).extend(publicActions);
const reserve = privateKeyToAddress(RESERVE_KEY as `0x${string}`);

await build({ logLevel: "warn", build: { outDir, emptyOutDir: true } });
const server = await preview({ logLevel: "warn", build: { outDir }, preview: { host: "127.0.0.1" } });
const site = server.resolvedUrls!.local[0];
const browser = await chromium.launch({ channel: "chrome" });
try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1150 } });
    page.setDefaultTimeout(30_000);
    const problems: string[] = [];
    const sent: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    page.on("request", (r) => sent.push(`${r.url()} ${r.postData() ?? ""}`));

    const heading = (text: string) => page.getByRole("heading", { name: text }).waitFor();
    const shot = async (name: string) => {
        if (!SCREENSHOTS) return;
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`), fullPage: true });
    };
    const check = async (balance: string) => {
        await page.getByLabel("Account ID").fill("Bob@example.com");
        await page.getByLabel(/Balance/).fill(balance);
        await page.getByLabel(/Proof file/).setInputFiles(BUNDLE);
        await page.getByRole("button", { name: "Check my balance" }).click();
    };

    await page.goto(site);
    await heading("Reserves cover everything customers are owed.");
    await check("4,000");
    await heading("Your balance is counted");
    await shot("counted");

    await check("4000.5");
    await heading("This balance is not counted");
    await shot("not-counted");

    const before = await chain.getBalance({ address: reserve });
    await chain.setBalance({ address: reserve, value: parseEther("8000") });
    await chain.mine({ blocks: 1 });
    await page.setViewportSize({ width: 375, height: 800 });
    await page.reload();
    await heading("Reserves do not cover what customers are owed.");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page scrolls sideways");
    await shot("shortfall-mobile");
    await chain.setBalance({ address: reserve, value: before });
    await chain.mine({ blocks: 1 });

    const allowed = [site, RPC_URL, "data:"];
    assert.deepEqual(sent.filter((r) => !allowed.some((a) => r.startsWith(a))), [], "unexpected request");
    const all = sent.join("\n").toLowerCase();
    assert.ok(all.includes("eth_call"));
    // Bob's id and balance in every form a leak could take. Each is matched as a whole value,
    // because proofs contain long runs of zeros that can look like "4000…" by chance.
    const balance = 4000n * 10n ** 18n;
    const leaks = [
        /bob@example\.com/,
        new RegExp(Buffer.from("bob@example.com").toString("hex")),
        new RegExp(`(?<![0-9a-fx])${balance}(?![0-9a-f])`), // as a decimal number
        new RegExp(balance.toString(16).padStart(64, "0")), // as an encoded uint256
    ];
    for (const leak of leaks) assert.doesNotMatch(all, leak, "private input sent over the network");
    assert.deepEqual(problems, []);
    console.log("BROWSER PASSED");
} finally {
    await browser.close();
    await server.close();
    rmSync(outDir, { recursive: true, force: true });
}