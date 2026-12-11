#!/usr/bin/env python3
"""Bounded setup-only profiler using the already-built, pinned WAMR library.

No source is patched. No guest code, policy admission, or cutover is certified.
Run after build.sh --release; stdout is JSONL phase timings in microseconds.
"""
import os
from pathlib import Path
import shlex
import subprocess

ROOT = Path(__file__).resolve().parent
PIN = "ec14f14f32c92c58e2412e94c305baea4963e6d8"


def main():
    source = ROOT / ".source/coglet"
    revision = subprocess.check_output(
        ["git", "-C", str(source), "rev-parse", "HEAD"], text=True, timeout=10
    ).strip()
    if revision != PIN or subprocess.check_output(
        ["git", "-C", str(source), "status", "--porcelain"], text=True, timeout=10
    ).strip():
        raise SystemExit("profiler requires the clean pinned Coglet source")
    candidates = list((ROOT / "target/release/build").glob(
        "coglet-engine-wamr*/**/CMakeFiles/coglet_wamr_native.dir/flags.make"
    ))
    if len(candidates) != 1:
        raise SystemExit(f"expected one release WAMR build, found {len(candidates)}")
    flags_path = candidates[0]
    fields = dict(line.split(" = ", 1) for line in flags_path.read_text().splitlines()
                  if " = " in line)
    build = flags_path.parents[2]
    library = build / "libcoglet_wamr_native.a"
    output = ROOT / ".build/profile-native"
    command = [os.environ.get("CC", "cc")]
    for name in ("C_DEFINES", "C_INCLUDES", "C_FLAGS"):
        command += shlex.split(fields[name])
    command += ["-I" + str(source / "crates/coglet-engine-wamr/native"),
                str(ROOT / "profile_native.c"), str(library), "-lpthread", "-lm",
                "-ldl", "-o", str(output)]
    subprocess.run(command, check=True, timeout=60)
    # Export with `cargo run --locked --release --bin normalize_guests` first.
    # Raw compiler output omits production NaN normalization and misattributes
    # loader cost; never silently fall back to those smaller bytes.
    guests = [ROOT / f".build/{name}.normalized.wasm"
              for name in ("fast-loop", "fast-loop-work")]
    if not all(path.is_file() for path in guests):
        raise SystemExit("export production-normalized guests with normalize_guests first")
    subprocess.run([str(output), *map(str, guests)], check=True, timeout=15)


if __name__ == "__main__":
    main()
