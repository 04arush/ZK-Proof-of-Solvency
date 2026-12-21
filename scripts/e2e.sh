#!/usr/bin/env bash
# Full run against a throwaway Anvil node: deploy, register, publish, prove, verify, and two attacks.
set -euo pipefail
cd "$(dirname "$0")"

PORT=${PORT:-8546}
LABEL="e2e-$$"
TMP=$(mktemp -d)
export RPC_URL="http://127.0.0.1:$PORT"
anvil --port "$PORT" --silent & ANVIL=$!
trap 'kill "$ANVIL" 2>/dev/null || true; rm -rf "$TMP" "epochs/$LABEL"' EXIT
timeout 30 bash -c 'until cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; do sleep 0.2; done'
kill -0 "$ANVIL"

MNEMONIC="test test test test test test test test test test test junk"
key() { cast wallet private-key "$MNEMONIC" "$1"; }
export OWNER_KEY=$(key 0) PUBLISHER_KEY=$(key 1) RESERVE_KEY=$(key 2)
export SALT_KEY=$(openssl rand -hex 32)
export ASSET=0x0000000000000000000000000000000000000000 MAX_AGE=86400
export OWNER=$(cast wallet address "$OWNER_KEY") PUBLISHER=$(cast wallet address "$PUBLISHER_KEY")

(cd ../contracts && forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --broadcast --private-key "$OWNER_KEY") > "$TMP/deploy"
export REGISTRY=$(sed -n 's/.*REGISTRY=\(0x[0-9a-fA-F]\{40\}\).*/\1/p' "$TMP/deploy" | head -1)
echo "registry: $REGISTRY"

# 9,000 ETH owed; the Anvil reserve wallet holds 10,000 ETH.
printf 'account_id,balance\nalice@example.com,5000000000000000000000\nbob@example.com,4000000000000000000000\n' > "$TMP/accounts.csv"
npx tsx src/registerWallet.ts
npx tsx src/publishEpoch.ts "$TMP/accounts.csv" "$LABEL" "$(($(date +%s) - 60))"
npx tsx src/proveUsers.ts "$LABEL" bob@example.com

BUNDLE=$(ls "epochs/$LABEL/bundles/"*.json)
verify() { npx tsx src/verifyUser.ts "$BUNDLE" "$@" > "$TMP/out" && CODE=0 || CODE=$?; cat "$TMP/out"; }
expect() { grep -qE "$1" "$TMP/out" || { echo "E2E FAILED: expected '$1'"; exit 1; }; }

echo "--- honest"
verify bob@example.com 4000000000000000000000
[ "$CODE" = 0 ]; expect "included.*true"; expect "solvent now: +true"

echo "--- operator recorded a different balance than bob sees"
verify bob@example.com 4000000000000000000001
[ "$CODE" = 1 ]; expect "included.*false"

if [ "${WEB:-}" = 1 ]; then
  echo "--- the same checks in a browser"
  BUNDLE="$PWD/$BUNDLE" npm --prefix ../web run --silent test:browser
fi

echo "--- reserves leave after publication"
cast send "$OWNER" --value 2000ether --private-key "$RESERVE_KEY" --rpc-url "$RPC_URL" > /dev/null
verify bob@example.com 4000000000000000000000
[ "$CODE" = 1 ]; expect "included.*true"; expect "solvent now: +false"
echo "E2E PASSED"