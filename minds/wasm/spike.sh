#!/bin/sh
# Offline T-WASM-spike. Explicit pinned tools; never installs or calls a model.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)"
: "${WASI_SDK:?set WASI_SDK to wasi-sdk 34.0}"
: "${QUICKJS_DIR:?set QUICKJS_DIR to unmodified QuickJS 2025-09-13-2}"
: "${ESBUILD:?set ESBUILD to esbuild 0.25.12 executable}"
: "${WIZER:?set WIZER to pinned Linux x86_64 Wizer 11.0.3 executable}"
: "${COGLET:?set COGLET to pinned native coglet CLI (with sibling cogletd)}"
python3 minds/wasm/build.py --sdk "$WASI_SDK" --quickjs "$QUICKJS_DIR" --esbuild "$ESBUILD" --wizer "$WIZER"
out=$(mktemp -d "$PWD/minds/wasm/.build/run-XXXXXXXX")
python3 minds/wasm/measure.py --tape "${1:-docs/evidence/wasm-spike/haul-aide.json.gz}" --coglet "$COGLET" --output "$out"
python3 minds/wasm/controls.py --coglet "$COGLET" --run "$out" --build "$PWD/minds/wasm/.build" --output "$out/controls"
printf 'Evidence: %s/measurements.json\n' "$out"
