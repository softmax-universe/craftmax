#!/usr/bin/env python3
"""Build and exercise the actual ABI guest; never calls an inference provider."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess

import tomllib

ROOT = Path(__file__).resolve().parent
PIN = tomllib.loads((ROOT.parents[1] / "Cargo.toml").read_text())["workspace"]["metadata"]["coglet"]["revision"]

def run(args, cwd=ROOT, env=None):
    subprocess.run(args, cwd=cwd, env=env, check=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--coglet", type=Path, required=True, help="public Coglet checkout at pinned revision")
    parser.add_argument("--out", type=Path, required=True, help="new private output directory")
    args = parser.parse_args()
    coglet = args.coglet.resolve()
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=coglet, text=True).strip()
    if head != PIN:
        raise SystemExit(f"expected public Coglet {PIN}; got {head}")
    out = args.out.resolve()
    out.mkdir(mode=0o700, parents=True, exist_ok=False)
    guest_env = dict(os.environ, CARGO_TARGET_DIR=str(ROOT / "target"), RUSTFLAGS="-C link-arg=--max-memory=16777216")
    run(["cargo", "test", "--offline", "--locked", "--lib"], env=dict(os.environ, CARGO_TARGET_DIR=str(ROOT / "target")))
    run(["cargo", "build", "--offline", "--locked", "--release", "--target", "wasm32-wasip1"], env=guest_env)
    wasm = out / "minecraft-villager.wasm"
    shutil.copyfile(ROOT / "target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm", wasm)
    env = dict(os.environ, CARGO_TARGET_DIR=str(ROOT / "host/target"))
    helper = ROOT.parent / "minecraft-helper"
    helper_env = dict(os.environ, CARGO_TARGET_DIR=str(helper / "target"), RUSTFLAGS="-C link-arg=--max-memory=16777216")
    run(["cargo", "build", "--offline", "--locked", "--release", "--target", "wasm32-wasip1"], cwd=helper, env=helper_env)
    env["HELPER_WASM"] = str(helper / "target/wasm32-wasip1/release/minecraft_helper.wasm")
    run(["cargo", "test", "--offline", "--locked", "--manifest-path", "local-runtime/Cargo.toml", "--", "--nocapture", "--include-ignored"], env=env)
    run(["cargo", "build", "--offline", "--locked", "--manifest-path", "local-runtime/Cargo.toml", "--bins"], env=env)
    ipc_env = dict(env, CRAFTMAX_NATIVE_BODY=str(ROOT / "host/target/debug/serve-body"))
    run(["node", "--test", "--test-concurrency=1", "runtime/body.test.mjs", "runtime/helper.test.mjs", "runtime/helper-queue.test.mjs", "runtime/helper-surface.test.mjs", "runtime/paper-observations.test.mjs"], env=ipc_env)
    run(["cargo", "run", "--offline", "--locked", "-p", "coglet-runtime", "--no-default-features", "--features", "native-engine", "--example", "qualify_apple_guest", "--", str(wasm)], cwd=coglet, env=dict(env, CARGO_TARGET_DIR=str(coglet / "target")))
    # Public canonical test fixture, deliberately NOT production build provenance.
    cases = json.loads((coglet / "conformance/abi/cases.json").read_text())
    setup = next(c for c in cases if c["name"] == "no-effects")["steps"][0]["send"]
    fixture = out / "fixture.json"
    fixture.write_text(json.dumps(setup))
    env.update(CRAFTMAX_VILLAGER_WASM=str(wasm), CRAFTMAX_VILLAGER_FIXTURE=str(fixture))
    run(["cargo", "test", "--offline", "--locked", "--manifest-path", "host/Cargo.toml", "--", "--nocapture"], env=env)

if __name__ == "__main__":
    main()
