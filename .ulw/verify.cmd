#!/usr/bin/env bash
# Project gate for M0. Run from anywhere; always executes at repo root.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "== typecheck =="
npx tsc --noEmit
echo "== tests =="
npx vitest run
echo "== build spike =="
node spike/scripts/build.mjs
echo "== extension manifest =="
node spike/scripts/check-extension.mjs
echo "== ok =="
