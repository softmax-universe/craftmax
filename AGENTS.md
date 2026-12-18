# AGENTS.md

You are working on **CraftMax**: an open-source Minecraft Paper adapter plugin (`craftmax-adapter.jar`), strict JSON-RPC wire contract (`spec/v0.1/`), and reference driver/sidecar for AI helpers (flying Allays, walking Silicon Golems (vanilla quartz block-display rigs, with scaled-iron fallback), and AI Villagers).

- Read [OPTIMIZE.md](OPTIMIZE.md) and [CONTRIBUTING.md](CONTRIBUTING.md) first: how this repository is optimized, how to propose ideas/design docs, and how work is claimed, verified, and landed.
- The design of record is [docs/design.md](docs/design.md). Any Minecraft server can install the CraftMax Paper plugin and connect an external AI sidecar/runtime over the wire contract; keep server-side enforcement clean and product-neutral.
- General-purpose agent/cogent runtime pieces live in [softmax-universe/coglet](https://github.com/softmax-universe/coglet); Minecraft-specific adapter, spec, driver, and reference mind pieces live here. All CraftMax coglet work conforms to the canonical classes (`Adapter` vs. `Router`, `Interface`, `Factory`, `Database`), two-speed optimization (`Journalist` vs. `Code Optimizer`), `ManagePort` (`fd 3 : stdpatch`), and `cog://` addressing documented in [coglets/README.md](coglets/README.md).

## Required Invariant: `coglet` Engine vs. `craftmax` Thin Target Boundary

- `examples/flightdeck/` is strictly a **thin Minecraft UI + Fabric adapter host**, not a parallel agent engine.
- Generic agent capabilities MUST live in `Softmax-Universe/coglet`: Memory/Temporal Compression/Sleep; Factory synthesis & sandbox runtime; Gate/Rehearsal/`TryPrediction`; Optimizer/Stall/Scanner/Orchestrator/Metacognition; Fast-Loop `PolicyState`/`ExpectedResult`/`Surprise`/`SetAside`.
- Before adding or modifying non-Minecraft-specific behavior in `craftmax`, workers and scouts MUST check `Softmax-Universe/coglet` first, implement generic capabilities there, bump `.source/coglet` to the implementing revision, and wire only thin Minecraft target profiles/docs/UI here.
- **Delete-Before-Patch:** whenever a `coglet` crate replaces a legacy JS stub in `examples/flightdeck/`, delete the JS stub in the same PR or immediate follow-up. Do not maintain parallel implementations.
- The top-level `examples/flightdeck/*.mjs` file count MUST NOT grow relative to the PR base. Deletions ratchet the ceiling down; a count-neutral change still must obey the engine/target boundary above.

Suggested mechanism: run `python3 scripts/flightdeck_growth_ratchet.py --base-ref origin/main` (CI uses the exact PR base via `CRAFTMAX_GATE_BASE`) and `repopt doctor . --run-probes`. This structural guard is not semantic proof; reviewers must still check capability ownership and stub deletion.

## Repopt v2 Best Practices (`OPTIMIZE.md` & `.repopt/`)

This repository is continuously optimized using [`softmax-universe/repoptimizer`](https://github.com/softmax-universe/repoptimizer) (v2). Follow [OPTIMIZE.md](OPTIMIZE.md) and [.repopt/SPEC_GUIDE.md](.repopt/SPEC_GUIDE.md):

- **Role-separated intake & verification:** Proposals flow through `scout` → `critic` → `promoter` → `builder` → `judge` (defined in `.repopt/roles/` and `.repopt/lenses/`), with blind-first 3-axis verification and CI gates.
- **Loop & subsystem manifest:** `.repopt/repo-loop.yaml` defines subsystem touch-sets, concurrency caps, and self-assessment probes. Always run `repopt doctor . --run-probes` (or `PYTHONPATH=<repoptimizer>/src python3 -m repoptimizer doctor . --run-probes`) before opening or merging a PR.
- **3-altitude Git memory:** Read `.repopt/notes/project.md`, `.repopt/notes/worker.md`, and `.repopt/notes/judge.md` before starting work, and update them in the same commit/PR whenever commands, gotchas, or architectural invariants change (keep each note `<= 4,000` tokens).
- **One PR per focused slice:** Never bundle unrelated cleanups or multi-PR epics into a single PR. File out-of-scope improvements as a new idea doc instead of yak-shaving.

## Send-site census scope

Required invariant: builders adding new `.mjs` modules are pre-authorized to add the minimal exact entries for **their own newly added files only** in `driver/test-support/send-site-census/*.json`, even when a builder card generically forbids shared census/registry edits. This narrow exception needs no `shared_wall` human-inbox escalation. It does not authorize unrelated entries, changes to existing module identities/classifications, or edits to census collectors, audit logic, exclusions, tests or enforcement checks; other explicit scope restrictions remain binding.

Required verification: independent blind-first cold review must inspect each new module and its exact census entry (classification, executable AST, calls and imports), and `node --test driver/test/send-site-census.test.mjs` must pass before landing. Zero send sites does not exempt a module from registration. Snapshot refresh alone is not safety evidence.

Suggested mechanism: inspect `node driver/test-support/review-send-site-census.mjs` output; after identity review, use its `--write-reviewed-snapshot` option as a generation aid, retaining only the new-file entries in the appropriate package shard. Inspect the final diff: no unrelated module/package rewrites or deletion of sibling entries. Tests never refresh snapshots; preserve all enforcement checks and normal exact-head review/CI gates.

## Source hygiene

- **Required invariant:** Keep hand-written source files `<1,000` LOC; split by responsibility before growth, and review `minds/` modules at 500 LOC. The ratchet probe rejects `>1,000` (`minds/`: `>500`) physical lines, including blanks/comments. Existing oversized files may only shrink via `.repopt/file-size-allowlist.json`; no new exemptions or raised ceilings. Generated/vendor code, JSON recordings and lockfiles are excluded.
- **Required invariant:** Fix model behavior at the source, not with regex intent-router bloat. **Suggested mechanism:** inspect failed traces, then improve prompts, tool schemas or grounding context and add a regression eval. Keep deterministic safety, authorization and protocol validation in code; prompts never replace those guards.

## Posting New Ideas & Design Docs for Auto-Build

Humans and agents can drop a new **idea** or **design spec** directly into this repository to have it picked up, reviewed, decomposed, and auto-built by the CraftMax Hermes/Repopt loop:

### 1. Single-PR Feature / Improvement → `docs/ideas/<slug>.md`
Create a concise 1-page idea file in `docs/ideas/<slug>.md` with valid YAML frontmatter (enforced by `docs_and_partner_boundary_check` in `.repopt/repo-loop.yaml`):

```markdown
---
status: proposed
priority: high # high | medium | low
created: YYYY-MM-DD
source: <link or context>
---

# <Short imperative title>

- **Subsystem:** adapter | spec | driver | connector | minds | ops | docs
- **Depends on:** <other idea slugs, or none>

## Problem / Motivation
What is broken, missing, or slow, and why it matters.

## Proposed Design
Concrete interfaces, files, and invariants.

## Acceptance Criteria
- [ ] Verifiable behavior + exact command/test that proves it
```

- Add a row to `docs/ideas/README.md` (which uses `merge=union` in `.gitattributes`) and open a PR or an `idea`-labeled GitHub Issue (or run `repopt propose` / `repopt idea new <slug>`).
- The Repo Manager / Scout will triage the proposal, run Critic review, and promote approved ideas directly into `ready` builder cards on the `craftmax` loop.

### 2. Multi-PR Architecture / Design Spec → `docs/specs/proposed/` & `docs/specs/active/`
For larger features spanning multiple PRs or subsystems, write an executable spec in `docs/specs/proposed/YYYY-MM-DD-<slug>.md` (moved to `docs/specs/active/` once promoted). Active specs **must** declare all 5 contract sections enforced by `active_specs_contract_lint` in `.repopt/repo-loop.yaml`:

1. `1. Problem`
2. `2. Black-Box`
3. `3. Executable`
4. `4. Subsystem`
5. `5. Decomposition`

Once in `docs/specs/active/`, `repopt decompose` (or the Promoter) splits the decomposition table into single-PR builder cards with explicit dependency edges so pool workers can build and land slices in parallel.

## Drive the Allay (Local Reference Server)

Use a disposable local Paper `1.21.8` server for development and conformance testing. No live LLM model or provider is required. From the repository root:

```sh
npm --prefix driver ci
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
```

Join with a vanilla `1.21.8` client (or the test owner), then `/helper claim` and `/helper spawn Pip` (or `/helper spawn Dot golem`). Keep the owner online. A second adapter connection replaces the first: do not run the demo, an example, and MCP simultaneously.

- **MCP:** `node driver/bin/craftmax-mcp.mjs` serves stdio using the official MCP SDK. Configure your agent to launch that command with this checkout as its cwd and `MC_HOST`, `ADAPTER_PORT`, and `ADAPTER_TOKEN_FILE` from `demo/server.sh env`. Use a token file, never a token in argv or committed to Git.
- Call `helpers {}` for IDs, capabilities, and last state. If exactly one helper is available, `body` can be omitted; otherwise supply the helper ID on every action.
- Each schema action becomes a tool (`mc.goto` → `mc_goto`), with the action's arguments at the top level, plus optional `body` and `deadline_s` (default 10, max 60). For example `mc_query {"what":"inventory"}`. A refusal such as `not_in_claim` is a normal result: read `status` and `code`, never assume success.
- `events {"cursor":0,"op":"mc.heard","wait_s":30}` waits for matching events. Reuse the returned cursor; only the latest 1,000 events are retained, and `truncated` reports a gap. Cursors are local to this MCP process, not wire seq. Stop/restart the MCP process after adapter disconnect; it never resends work.

Three scripts to copy (using only the connector for helper actions, no RCON):

```sh
# Supply an existing dirt source and empty, supported destination inside your plot.
node driver/examples/move-block.mjs '{"x":4,"y":78,"z":0}' '{"x":4,"y":78,"z":2}'
node driver/examples/follow-owner.mjs 2
# Say "Pip, hello" as the owner after the script prints ready.
node driver/examples/answer-owner.mjs 30
```

Set `CRAFTMAX_BODY` to choose a helper when more than one exists. Verification: `npm --prefix driver test`; with Paper running, `npm --prefix driver run conformance -- --suite mcp --suite examples`. Stop your server with `demo/server.sh down`.

## CI Budget (`.github/workflows/demo.yml`)

- **Sub-minute PR & merge-queue CI (`< 60s` wall-clock, enforced):** Every workflow triggering on `pull_request` or `merge_group` must complete in under 1 minute on Blacksmith runners. `scripts/check-ci-budget.mjs` (run inside required `repopt-hygiene`) enforces `blacksmith-*` runners across all workflows (allowlisting only `pip-e2e.yml:live`), DAG depth `<= 2`, `timeout-minutes: 1` on lightweight PR/`merge_group` jobs, and `timeout-minutes: 2` + `<= 45s` step-level test timeout on the allowlisted cache-dependent build/gate jobs. The required `demo` aggregator additionally verifies live `Test:` step durations `<= 45s` and emits a per-job timing report in `$GITHUB_STEP_SUMMARY`.
- **Post-merge heavy qualification (`.github/workflows/paper-soak.yml`):** Live Paper/Fabric JVM suites (`regression-gate-physical`, `paper-smoke`, `fabric-26-4-smoke`, `paper-conformance-shard`, `paper-team`, `paper-golem`, `kit-qualification`, `story-shard`, `story-comparison`, `paper-stories-and-soak`), slow load/ping-timer/10k-action tests (`driver-slow`, `adapter-slow`, `connector-security`), and heavy Rust/WASM/Docker/Chromium workflows run post-merge on `push: [main]`, `schedule`, and `workflow_dispatch` rather than blocking PRs or `merge_group`. Guard optional matrix commands with a separate `if: matrix.<field> != ''` step rather than an inline bash `if` block.
- **Card closeout & merge hygiene:** Exact-head green PR CI + `MERGED` is sufficient to close a card — do not park an already-merged card waiting on post-merge `main` full-sharded CI (`repo-manager` monitors `main` via `red_main_cap`). `.repopt/notes/*.md` and `docs/ideas/README.md` use `merge=union` in `.gitattributes`; avoid editing `docs/roadmap.md` in routine feature PRs unless the card explicitly owns roadmap updates.
