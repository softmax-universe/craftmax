#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")" && pwd)"
export CARGO_TARGET_DIR="$root/target"
python3 "$root/generate-catalog.py"
RUSTFLAGS="-C link-arg=--max-memory=16777216" cargo build --offline --locked --manifest-path "$root/Cargo.toml" --target wasm32-wasip1 --release
export HELPER_WASM="$root/target/wasm32-wasip1/release/minecraft_helper.wasm"
cargo test --offline --locked --manifest-path "$root/Cargo.toml" -- --include-ignored
node --test "$root/tests/surface.test.mjs"
