# Contributing to CraftMax

Thank you for your interest in contributing to CraftMax!

## Prerequisites

- **Node.js 22+** (for `driver/`, `connector/`, `minds/`, `evals/`)
- **Java 25** for the Paper plugin. Run `export JAVA_HOME="$(demo/jdk.sh home)"` to select the JDK.

## Proposing Ideas & Design Docs (Auto-Built via Repopt)

CraftMax uses [`softmax-universe/repoptimizer`](https://github.com/softmax-universe/repoptimizer) (see [OPTIMIZE.md](OPTIMIZE.md) and [AGENTS.md](AGENTS.md)) to turn well-scoped proposals into autonomously built, tested, and reviewed PRs:

- **Single-PR Ideas:** Add a 1-page spec in `docs/ideas/<slug>.md` with YAML frontmatter (`status: proposed`, `priority`, `created`), problem statement, proposed design, and testable acceptance criteria, add a row to `docs/ideas/README.md`, and open a PR (or an `idea`-labeled GitHub Issue).
- **Multi-PR Design Specs:** Add a spec in `docs/specs/proposed/YYYY-MM-DD-<slug>.md` containing the 5 required contract sections (`1. Problem`, `2. Black-Box`, `3. Executable`, `4. Subsystem`, `5. Decomposition` — see [.repopt/SPEC_GUIDE.md](.repopt/SPEC_GUIDE.md)). Once promoted to `docs/specs/active/`, it is decomposed into parallel builder slices.
- **Verify loop hygiene locally.** Follow the [local-first checklist](AGENTS.md#local-first-testing-and-core-ci) before publishing.

## Running Tests Locally

Use Node 22. Install dependencies once per checkout and refresh them when the lockfiles change.
Run a focused test during edits, then the affected package checks before pushing.
For the full driver suite, use Linux with GNU tar, `flock`, `/usr/bin/timeout`, `/proc` and a loopback
interface that accepts `127.0.0.2`. The Harbor verifier also runs directly on macOS.

```bash
npm --prefix minds ci --ignore-scripts
npm --prefix driver ci
npm --prefix connector ci
npm --prefix evals ci

# Focused examples
node --test driver/test/schema.test.mjs
node --test evals/harbor/haul-filter/verify.test.mjs

# Protocol & driver unit tests
npm --prefix driver test

# Connector unit tests
npm --prefix connector test

# Minds unit tests
npm --prefix minds test

# Paper plugin build & unit tests
(cd adapter && ./gradlew --no-daemon test)
```

For edits to existing inventoried modules as well as new modules, run
`node driver/test-support/review-send-site-census.mjs --check` and review the
changed source and executable/call/import identities. This read-only check never
refreshes snapshots or grants permission to edit existing registry entries;
retain the normal exact-head independent review and approval requirements.

### Operational note edits

When editing `.repopt/notes/*.md`, run this existing offline check from the
repository root before publishing, including after restacking note changes:

```sh
python3 -m unittest discover -s scripts -p test_check_notes_cap.py
```

`test_actual_notes_have_headroom` enforces a 3000-token headroom budget per
operational note, stricter than the manifest's 4000-token ceiling used by
`python3 scripts/check_notes_cap.py`. Both use the same `ceil(character-count/4)`
estimator; passing the standalone checker does not guarantee that the
`repopt-hygiene` headroom test passes. Preserve both existing checks and limits.

On failure, consolidate the added note or move detail into an existing appropriate
reference with a required-reading link from the note, retaining all requirements.
Do not merely shave to the boundary, delete requirements, increase limits or
weaken tests.

## Source-size ratchet

Required invariant: hand-written source stays at or below 1,000 physical lines
(500 under `minds/`), including comments, blanks and an unterminated final line.
The checker covers source extensions listed in `scripts/file_size_ratchet.py`,
including web source, Dockerfiles and extensionless `bin/` launchers. Generated,
vendored, lock and snapshot files are excluded by explicit paths/formats, not
self-declared comments. Tests are covered too.

The sorted path-to-LOC baseline is `.repopt/file-size-allowlist.json`. It is empty
because no covered files currently exceed their limits. Existing allowances may
only decrease: lower the ceiling in the same PR when a file shrinks, and remove
it when the file is deleted or reaches its default limit. Never add exemptions
or raise ceilings; split modules by responsibility instead.

Suggested mechanism (stdlib Python and Git only):

```sh
python3 -m unittest discover -s scripts -p 'test_file_size_ratchet.py' -v
python3 scripts/file_size_ratchet.py --base-ref origin/main
```

`regression-gate` checks source size against the exact PR or queue base via
`CRAFTMAX_GATE_BASE`. The `source_file_size_ratchet` probe in `repopt-hygiene`
runs the checker and its tests. Missing base history or an invalid baseline fails closed.

## Rust and Coglet dependencies

Before pushing companion changes or dispatching `factory-companion.yml`, check
the exact revision you plan to run. The local examples check starts with the
same formatter. Install it with `rustup component add rustfmt --toolchain 1.100.0`.

```sh
cargo +1.100.0 fmt --package craftmax-coglet-companion -- --check
```

If the check reports a diff, drop `-- --check` to apply it, review the changes
and include them in the revision before dispatch.

All nine Coglet-consuming packages are members of the root Cargo workspace.
`Cargo.toml` owns the exact Coglet git revision in workspace dependencies and
`workspace.metadata.coglet`; member manifests must use `workspace = true`.
The Surface 0.2 body adapter's tests run in CI only on `main` (`rust.yml`); run
`cargo test --locked -p craftmax-minecraft-body-surface` before pushing it.
The root `Cargo.lock` is the only lockfile for these packages. The independent
Azalea test client retains its own manifest/lockfile to isolate its prereleases.

When upgrading, select a green upstream `main` SHA, update the central entries,
run `cargo update`, and update the native handshake/profiling/product mirrors
checked by `node --test examples/flightdeck/test/coglet-revision.test.mjs`.
`python3 scripts/coglet_pin.py` rejects dependency or lockfile drift and supplies
the source-checkout pin for companion guest builds and Village CI.

Verification:

```sh
python3 -m unittest discover -s scripts -p test_coglet_pin.py -v
cargo check --locked --workspace --exclude craftmax-coglet-companion
RUSTFLAGS="-C link-arg=--max-memory=16777216" cargo build --locked --release --target wasm32-wasip1 -p craftmax-minecraft-villager
cargo run --locked -p craftmax-village-host --example qualify_guest -- "$PWD/target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm"
CRAFTMAX_VILLAGER_WASM="$PWD/target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm" \
CRAFTMAX_VILLAGER_FIXTURE="$PWD/connector/runtime/guest-fixture/abi-setup.json" \
  cargo test --locked --workspace --exclude craftmax-coglet-companion
bash examples/coglet-companion/build.sh --release
CARGO_TARGET_DIR="$PWD/examples/coglet-companion/target" cargo test --locked -p craftmax-coglet-companion
cargo check --locked --manifest-path driver/test-clients/azalea-owner/Cargo.toml
cargo test --locked --manifest-path driver/test-clients/azalea-owner/Cargo.toml
```

Install Node dependencies as above and the Rust `wasm32-wasip1` and
`wasm32-unknown-unknown` targets first. The companion needs its real embedded
guests; do not substitute empty Wasm files. Default workspace artifacts live in
root `target/`; build.sh and Village check.py explicitly retain their established
target directories for native supervisors and guest fixtures.

## Wire Contract Discipline

- `spec/v0.1/` is the single source of truth for all operations, events, result codes, and envelopes.
- Keep `adapter/core/` free of Bukkit/Paper imports and restricted to MIT/Apache-2.0 dependencies.
- Never commit secrets, bearer tokens, or live API keys. All CI tests run deterministically offline.

## Pull Requests

1. Fork or branch off `main` with a focused change.
2. Include unit tests covering new behavior or bug fixes.
3. Ensure CI (including `repopt-hygiene`) is green before merging.
