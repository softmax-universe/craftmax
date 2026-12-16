#!/usr/bin/env bash
# Pinned native library embedding; never selects a daemon fixture backend.
set -euo pipefail
cd "$(dirname "$0")"
revision=$(python3 ../../scripts/coglet_pin.py)
source_dir="$PWD/.source/coglet"
export RUSTUP_TOOLCHAIN=1.100.0
if [[ -n "${COGLET_WORKTREE:-}" ]]; then
  source_dir=$(realpath "$COGLET_WORKTREE")
  mkdir -p .source .build
  [[ ! -e .source/coglet || "$(realpath .source/coglet)" == "$source_dir" ]] || { echo 'local source path already occupied' >&2; exit 1; }
  [[ -e .source/coglet ]] || ln -s "$source_dir" .source/coglet
  python3 local_source.py "$source_dir" > .build/local-coglet.toml
  export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}"
else
if [[ ! -d "$source_dir/.git" ]]; then
  mkdir -p .source
  git clone --no-checkout "${COGLET_SOURCE:-https://github.com/softmax-universe/coglet.git}" "$source_dir" >&2
  git -C "$source_dir" checkout --detach "$revision" >&2
fi
# Refuse local edits before advancing a cached clone after a source pin bump.
[[ -z "$(git -C "$source_dir" status --porcelain --untracked-files=normal)" ]] || { printf '%s\n' 'dirty Coglet source refused' >&2; exit 1; }
if [[ "$(git -C "$source_dir" rev-parse HEAD)" != "$revision" ]]; then
  if ! git -C "$source_dir" cat-file -e "$revision^{commit}" 2>/dev/null; then
    git -C "$source_dir" fetch origin "$revision" >&2
  fi
  git -C "$source_dir" checkout --detach "$revision" >&2
fi
[[ "$(git -C "$source_dir" rev-parse HEAD)" == "$revision" ]] || { printf '%s\n' 'wrong Coglet source revision' >&2; exit 1; }
fi
function cargo() {
  if [[ -n "${COGLET_WORKTREE:-}" ]]; then
    command cargo --config "$PWD/.build/local-coglet.toml" "$@"
  else
    command cargo "$@"
  fi
}
# The embedded guest is always rebuilt from pinned source, never accepted from
# stdin, an arbitrary Wasm path, or a previously installed cogletd binary.
CARGO_TARGET_DIR="$PWD/target/factory" RUSTFLAGS='-C link-arg=--max-memory=16777216 -C strip=symbols' 
export CARGO_TARGET_DIR RUSTFLAGS
# Optimize the embedded guests across crate boundaries. The reference Fast
# guest keeps its pinned 50ms normal-event limit (bootstrap allows 1s).
# Restrict these settings to guest builds, not the native dependency graph.
export CARGO_PROFILE_RELEASE_LTO=true CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_OPT_LEVEL=z
cargo build --locked --release --target wasm32-wasip1 --manifest-path "$source_dir/coglets/factory/Cargo.toml" >&2
mkdir -p .build
cp target/factory/wasm32-wasip1/release/coglet_factory.wasm .build/factory.wasm
for guest in fast-loop fast-loop-work face memory; do
  cargo build --locked --release --target wasm32-wasip1 --manifest-path "$source_dir/coglets/$guest/Cargo.toml" >&2
  artifact="coglet_${guest//-/_}.wasm"
  [[ "$guest" != fast-loop ]] || artifact=coglet_fast_loop_reference.wasm
  [[ "$guest" != memory ]] || artifact=coglet_memory_guest.wasm
  cp "target/factory/wasm32-wasip1/release/$artifact" ".build/$guest.wasm"
done
# Voxel blueprints make the coworld state substantially larger than reference
# memory. Optimize executed work, not size, to stay within its pinned compute
# allowance as the catalog grows. Guest/runtime budgets remain unchanged.
CARGO_PROFILE_RELEASE_OPT_LEVEL=3 cargo build --locked --release --target wasm32-wasip1 --features coworld --manifest-path "$source_dir/coglets/memory/Cargo.toml" >&2
cp target/factory/wasm32-wasip1/release/coglet_memory_guest.wasm .build/coworld.wasm
python3 source_tree.py "$source_dir" > .build/source-tree.txt
cargo build --locked --release --target wasm32-wasip1 --manifest-path ../../coglets/minecraft-product/Cargo.toml >&2
cp target/factory/wasm32-wasip1/release/craftmax_minecraft_product.wasm .build/minecraft-product.wasm
python3 source_tree.py ../.. Cargo.toml Cargo.lock $(git -C ../.. ls-files coglets/minecraft-product) > .build/product-source-tree.txt
unset CARGO_TARGET_DIR RUSTFLAGS CARGO_PROFILE_RELEASE_LTO CARGO_PROFILE_RELEASE_CODEGEN_UNITS CARGO_PROFILE_RELEASE_OPT_LEVEL
if [[ "${1:-}" == test ]]; then
  shift
  CARGO_TARGET_DIR="$PWD/target" cargo test "$@" >&2
else
  CARGO_TARGET_DIR="$PWD/target" cargo build --locked "$@" >&2
fi
