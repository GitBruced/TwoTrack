#!/usr/bin/env bash
# M1 gate: typecheck -> unit tests -> WXT build -> manifest/bundle checks
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== wxt prepare =="
npx wxt prepare
echo "== typecheck =="
npx tsc --noEmit
echo "== tests =="
npx vitest run
echo "== build extension =="
npx wxt build
echo "== manifest checks =="
node scripts/check-extension.mjs
echo "== ok =="
