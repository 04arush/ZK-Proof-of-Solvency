import { test } from "node:test";
import assert from "node:assert/strict";
import { hashLeaf } from "../../scripts/src/poseidon.ts";
import { userIdOf as operatorUserId } from "../../scripts/src/accounts.ts";
import { leafOf, parseBalance, parseBundle, userIdOf } from "../src/check.ts";

test("the browser computes the same leaf as the operator's scripts", () => {
    for (const id of ["bob@example.com", "  Bob@Example.COM ", "0x1234", "josé", "用户"]) {
        assert.equal(userIdOf(id), operatorUserId(id));
        assert.equal(BigInt(leafOf(id, 7n, 10n ** 21n)), hashLeaf(operatorUserId(id), 7n, 10n ** 21n));
    }
});

test("balances are converted exactly or refused", () => {
    assert.equal(parseBalance("4,000.5", 18), 4000500000000000000000n);
    assert.equal(parseBalance(" 0.000001 ", 6), 1n);
    assert.equal(parseBalance("12", 0), 12n);
    for (const bad of ["", "-1", "1e3", "1.", "4.000,5", "1,00", "0.0000001"]) {
        assert.throws(() => parseBalance(bad, 6), Error, bad);
    }
});

test("only well-formed proof files are accepted", () => {
    assert.deepEqual(parseBundle('{"epochId":"3","salt":"9","proof":"0xab"}'), { epochId: 3n, salt: 9n, proof: "0xab" });
    for (const bad of ["", "null", "{}", '{"epochId":"-1","salt":"9","proof":"0xab"}', '{"epochId":"1","salt":"9","proof":"ab"}']) {
        assert.throws(() => parseBundle(bad), /not a proof file/);
    }
});