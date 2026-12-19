# One home for Minecraft: move coglet, aide-harness and gateway Minecraft code into CraftMax

- **Status:** active
- **Created:** 2026-12-09
- **Idea doc:** [docs/ideas/minecraft-consolidation.md](../../ideas/minecraft-consolidation.md)
- **Owner directive (David):** CraftMax is the single home for Minecraft. `coglet` must contain no
  Minecraft-specific code or docs. The Minecraft parts of `aide-harness` move too.
- **Subsystems:** `skills` (new), `examples` (new), `connector`, `driver`, `ideas_and_specs`
- **Sibling repos changed:** `softmax-universe/coglet`, `softmax-universe/aide-harness`,
  `softmax-universe/coworld-minecraft-api`
- **Licensing:** not a concern. The owner ruled that all `softmax-universe` code is internal and
  may be copied between our repos, including the GPL Pomme fork and the unlicensed `aide-harness`.
  Keep existing `LICENSE`/`THIRD_PARTY_NOTICES.md` files (for example the vendored acorn) with the
  code they cover; do not add licence review steps to any slice.

Source commits checked while writing this spec: coglet `06372d3`, aide-harness `d947394`,
coworld-minecraft-api `5d9b89d`, coworld-minecraft `f4af939`, craftmax `5215f53`.

## 1. Problem & Measurable Target

Minecraft code is spread over four repos, and CraftMax's own demos only work with a sibling
checkout of another repo beside them.

| Where | What is there today | Problem |
|---|---|---|
| `coglet/skills/minecraft/` (`@coglet/minecraft-skills`) | 37 JS/MJS files (1,830 lines, plus 17 test files and a vendored acorn): 20 strategy skills (`go-to`, `delve`, `unstick`, `gather-wood`, `build-shelter`, `scout-stash`, `haul`, `craft-tools`, `mine-stone`, `mine-iron`, `mine-down-safely`, `tech-tree`, `prepare-for-night`, `eat-when-hungry`, `get-food`, `fight-hostile`, `flee-and-return`, `guard-friend`, `follow-friend`, `seal_lava`); helpers `_toolbox.js`, `survival-toolbox.js`, `skill-recall.js`, `intent.mjs`; runtime `runner.mjs`, `adapter.mjs`, `aide-cli.mjs`, `capabilities.mjs`, `policy.mjs`, `config.example.json`; synthesis `gap-classifier.mjs`, `synthesizer.mjs`, `skill-sandbox.mjs`, `library.mjs`, `simulation.mjs`; `factory-ticket.mjs`; `schema.mjs`, `survival-contract.mjs` and `contracts/craftmax/**` | A generic agent runtime repo carries a Minecraft product. `contracts/craftmax/` is a stale, drifted copy of CraftMax `spec/v0.1` (for example its `mc.goto` has no `delegation` field; whole events such as `body.appeared` are missing). `factory-ticket.mjs` duplicates `connector/ticket-sink.mjs`. No generic coglet code imports the pack. 22 further coglet files mention Minecraft/CraftMax/golems/villagers. |
| CraftMax `examples/cogent-e2e/` and `examples/aide-fast-loop/` | `run.mjs:17-19`, `demo.test.mjs:17-18`, `live.mjs`, `start.mjs:11,33`, `policy.mjs:8-9`, `worker.mjs`, `bench.mjs` load `../coglet/skills/minecraft` via `--coglet-dir`/`COGLET_DIR`; `.github/workflows/cogent-e2e.yml` and `aide-fast-loop.yml` check out coglet at pinned commits (`5bd57a9`, README pins `cc69c8b`) | CraftMax CI and demos depend on an old commit of another repo. |
| `aide-harness/policies/minecraft-fast-loop.js` (226 lines) + `MINECRAFT_FAST_LOOP.md`, `scripts/verify-minecraft-bridge.mjs`, `tests/minecraft-{contract,daemon,fast-loop}.test.js`, `tests/fixtures/craftmax/**` (copied `defs.json` and three op schemas) | Model-free daemon: subscribes to `mc_state` every 100 ms, strict grammar (`follow me`, `stop`, `dig X Y Z`, optional `Pip …` address), pins body and owner, fails closed on stale state, never replays, asks the builder only for `missing_skill`/`missing_capability` | A generic harness embeds a Minecraft workflow, which CraftMax's own [low-latency spec](2026-12-06-low-latency-fast-loop-aide.md) §4 forbids. CraftMax `examples/aide-fast-loop/benchmark.mjs:16` pins `HARNESS_PIN = d9473946…` and `launch.mjs:48-53` fetches the harness to run it. |
| `coworld-minecraft-api/server/craftmax-gateway/` (`gateway.mjs` 456 lines, `cogent.mjs` 244, tests) | Multi-owner host: one Connector on the adapter, one AIDE 2 link per owner (`OwnerView`), `PUT /v1/link` with an OAuth bearer, a `Links` store, `ownerId = HMAC(offline UUID, player-key)`, `classIn` from `classes.yml` (default `minor`) | It runs CraftMax source from commit `f132a14`, fetched as a tarball by `server/fetch-gateway.sh`, which hand-copies `spec/v0.1` into `sdk/js` and symlinks `@softmax/craftmax-client`. CraftMax cannot test the gateway against its own changes. `docs/helper.md` (the cogent's guide) restates `connector/aide2.mjs` guide strings (lines ~18-34) and can drift from them. |
| CraftMax `driver/test/fixtures/coworld-act-kinds.mjs` | Pinned to coworld-minecraft `5effc0c`, 19 commits / 43 files behind | Stale; coworld-minecraft's `docs/CRAFTMAX-MIGRATION.md` already retires its `bot/` in favour of CraftMax. |

**Target (all must hold after the last slice merges):**

1. CraftMax holds the only copy of the cogent skill pack, the fast-loop daemon and the gateway,
   and its demos and CI need no sibling checkout of coglet or aide-harness.
   Before: 2 workflows and 8 example files load `../coglet`; 1 file pins `HARNESS_PIN`. After: 0.
2. `coglet` has no Minecraft code or docs. Before: `skills/minecraft/` plus 22 other files match
   the word list in §3. After: only the allowlisted pointer lines.
3. `aide-harness` has no Minecraft workflow. Before: 22 files match the §3 pattern (including the
   copied fixtures). After: only the allowlisted
   platform files in §3.
4. `coworld-minecraft-api` runs a released `craftmax-connector` tarball. Before: source tarball of
   `f132a14` plus `fetch-gateway.sh`. After: a versioned release asset with a SHA-256 pin.
5. The offline cogent end-to-end demo passes from a clean CraftMax checkout alone.

## 2. Black-Box Behavioral Contract & Edge Cases

### 2.1 Cogent skill pack in CraftMax (`skills/cogent/`)

- `skills/cogent/` contains the coglet pack's skills, helpers, runtime, synthesis files, vendored
  acorn with its notice, and its 17 test files. Package name becomes `@craftmax/cogent-skills`.
- Behaviour is unchanged. All 17 imported test files pass unmodified except for import paths.
  The runner rules stay: re-check the live registration before every act, write a checkpoint
  before dispatch, never replay an act after a lost receipt or a restart. `intent.mjs` still
  refuses questions, negations and compound requests.
- `contracts/craftmax/**` is deleted. `schema.mjs` and `survival-contract.mjs` read `spec/v0.1/`
  directly, so the pack always validates against the contract CraftMax ships. Edge case: a test
  that relied on the stale copy (for example `mc.goto` without `delegation`) is fixed to the real
  schema, not given a local copy.
- `factory-ticket.mjs` is deleted. `policy.mjs` files gaps through
  `createTicketSink(config)` from `connector/ticket-sink.mjs`. Any behaviour only the old file had
  (the `craftmax:gap:<slug>` dedupe key, the in-world reply text with the ticket ID/URL) moves into
  `ticket-sink.mjs` or the policy, with a test. Same request twice gives one ticket and
  `status: "duplicate"`.
- Synthesized skills default to a CraftMax-named directory
  (`~/.local/share/craftmax/skills/cogent/`), not a coglet one.
- `skills/cogent/` is not a coglet Wasm guest and is not placed under `coglets/` (that directory
  holds guests built against the coglet runtime). The pack runs on the cogent side of AIDE 2.

### 2.2 Examples use the in-repo pack

- `examples/cogent-e2e/run.mjs`, `demo.test.mjs`, `live.mjs`, `examples/aide-fast-loop/start.mjs`,
  `policy.mjs`, `worker.mjs`, `bench.mjs` import from `skills/cogent/` by a path relative to the
  repo root.
- `--coglet-dir` and `COGLET_DIR` are removed. Passing `--coglet-dir` exits non-zero with the usage
  line; it is not silently ignored. The old "Clone … coglet" error message is gone.
- Workflows `cogent-e2e.yml` and `aide-fast-loop.yml` no longer check out coglet.
- READMEs and `examples/cogent-e2e/EVIDENCE.md` show the new commands. Past evidence keeps its
  recorded coglet commit and is labelled as run against that commit.

### 2.3 Fast-loop daemon in CraftMax (`examples/aide-fast-loop/`)

- The harness daemon moves to `examples/aide-fast-loop/daemon.mjs` with its doc
  (`DAEMON.md`), bridge verifier and three test files. The copied `tests/fixtures/craftmax/` is not
  moved: tests read `spec/v0.1/` directly.
- The daemon talks to a harness only over the harness's existing HTTP policy API, as today.
  It imports nothing from aide-harness.
- `benchmark.mjs` and `launch.mjs` run the in-repo daemon. `HARNESS_PIN`, `AIDE_HARNESS_REPO`
  fetching and the "policy must be unmodified" check against a harness checkout are removed;
  the report records the daemon's SHA-256 from this repo instead.
- Guarantees kept and tested: commands come only from the strict grammar; body, owner and app come
  from host config, never from chat; stale, offline or missing state sends nothing (except `stop`,
  which works on stale state); no act is replayed; only `missing_skill` and `missing_capability`
  wake the builder.
- Guarantees that must be present and tested in the moved copy (they exist at harness `d947394`
  but CraftMax has never tested them):
  - identical missing-skill/capability requests are merged for 60 s, and at most 32 distinct gap
    requests are sent per daemon run;
  - freshness comes from each body's own `seq`/`at`, not from when an enclosing multi-body
    snapshot arrived; future or malformed timestamps fail closed;
  - distinct commands to one body are spaced: at most one act in flight per body; a second
    command while one is in flight is refused with a clear note, not queued.
- One command owner per body: the daemon and `policy.mjs` must not both dispatch the same user
  command. The README says which one a given launch mode uses.
- aide-harness keeps `agent-token.js` and its test (a platform concern: game servers recognising
  agent players), and its generic Speaker prompt with Minecraft wording removed.

### 2.4 Gateway and cogent guide in CraftMax (`connector/gateway/`)

- `gateway.mjs`, `cogent.mjs` and their tests move to `connector/gateway/`. Imports of
  `upstream/connector/*` and `upstream/driver/src/schema.mjs` become normal relative imports.
  Importing the module has no side effects; it starts only when run as a program.
- Behaviour kept and tested: per-owner `OwnerView` (each cogent sees only its owner's helpers),
  `PUT /v1/link` with an OAuth bearer checked with Softmax before anything is stored, the `Links`
  store (`links.json`, mode 0600), `ownerId = HMAC(offline UUID, player-key)`, `classIn` default
  `minor`, cogent replies passing through the Connector's text filter.
- `docs/cogent-guide.md` replaces coworld-minecraft-api `docs/helper.md`. The guide strings in
  `connector/aide2.mjs` are exported, and a test fails if any of them is missing from the guide.
  The guide is not a partner doc; the partner-doc leak check (`docs/integration.md`,
  `docs/interface.md`, `docs/demo/wire.md`) is unchanged.
- `.github/workflows/release.yml` also builds and uploads `craftmax-connector-<version>.tgz` and its
  `.sha256`. The tarball keeps the relative layout the connector needs (`connector/`,
  `driver/src/`, the used `minds/` modules, `spec/v0.1/`, `sdk/js`) so no hand copying or symlinks
  are needed. It has a `bin` entry for the gateway.
- coworld-minecraft-api installs that tarball by URL and SHA-256 in `server/versions.env` (same
  pattern as the adapter jar), runs the gateway from it, and deletes `server/fetch-gateway.sh`,
  `server/craftmax-gateway/` and the `CRAFTMAX_SOURCE_*` pins. Its README/AGENTS link to
  CraftMax's `docs/cogent-guide.md`. A checksum mismatch stops install.

### 2.5 Coworld act-kinds fixture

- `driver/test/fixtures/coworld-act-kinds.mjs` is regenerated from coworld-minecraft `main` with
  the same method as its header describes, and `UPSTREAM_SHA` updated. Its header records that
  coworld-minecraft's `bot/` is retired in favour of CraftMax (its `docs/CRAFTMAX-MIGRATION.md`),
  so this is a frozen naming reference, not a dependency to keep tracking.
- S8 capture: regenerated at coworld-minecraft `main` commit
  `f4af93966fa0dd5254a7bec93654a860419f3905`; the evaluated base and ordered skill
  kind lists are unchanged. `bot/` is retired for server-hosted worlds in favour
  of CraftMax, as recorded in upstream `docs/CRAFTMAX-MIGRATION.md` §4. This
  fixture is now frozen; retiring or deleting upstream code is not part of S8.

### 2.6 Non-Goals

- No behaviour changes to skills, runner, daemon or gateway beyond what §2 lists. This is a move.
- No change to `adapter/`, `spec/v0.1` content, or the Paper/Fabric 26.4 upgrade
  (kanban `t_d514c88af16d4d84`, `t_e6dbca12e1a14263`, PR #114), `mc_recipe` (PR #118) or atomic
  crafting/smelting (PR #119). Slices rebase over them; they do not redo them.
- Not removing CraftMax's dependency on the generic coglet runtime
  (`connector/runtime/guest-fixture` uses `coglet/crates/*`; `coglets/minecraft-villager` builds
  against coglet). CraftMax depending on coglet is the right direction; coglet depending on
  Minecraft is not.
- Not moving aide-harness's `agent-token.js`, or anything in `aide-harness-v4`.
- Not deleting coworld-minecraft's `game-pack/skills/` copy or its `bot/`; that is that repo's
  own follow-up. Not changing `coworld-minecraft-api`'s Paper server, plugins or Docker setup
  beyond how the gateway is installed.
- Git history import from coglet is optional (`git subtree`/`filter-repo` if cheap; otherwise a
  plain copy whose PR body names the source commit).
- No publishing to the public npm registry; the tarball is a GitHub release asset.

## 3. Executable Acceptance / Blind-Check Command

Note: under `set -e`, a command negated with `!` never aborts the script, so every negated check
ends in `|| exit 1`. Run from a directory holding clean checkouts of `craftmax`, `coglet`, `aide-harness` and
`coworld-minecraft-api` side by side, each on `main` after all slices merge. Each block exits 0 iff
its part of the contract holds. The CraftMax block must also pass with no siblings present.

```bash
set -euo pipefail
WORDS='minecraft|craftmax|mineflayer|villagers?|golems?|allay'

# CraftMax: one home, no sibling checkout needed
( cd craftmax
  npm --prefix driver ci --no-audit --no-fund && npm --prefix connector ci --no-audit --no-fund \
    && npm --prefix minds ci --ignore-scripts --no-audit --no-fund
  ! git grep -nE 'coglet/skills|skills/minecraft|COGLET_DIR|--coglet-dir|cogletDir|HARNESS_PIN|AIDE_HARNESS_REPO|policies/minecraft-fast-loop' -- . \
      ':!docs/specs/active/2026-12-09-minecraft-consolidation.md' ':!docs/ideas/minecraft-consolidation.md' ':!docs/specs/implemented/' || exit 1
  test -f skills/cogent/runner.mjs && test ! -e skills/cogent/contracts && test ! -e skills/cogent/factory-ticket.mjs
  node --test skills/cogent/tests/*.test.mjs
  node --test examples/cogent-e2e/demo.test.mjs examples/aide-fast-loop/*.test.mjs
  out="$(mktemp -d)"; node examples/cogent-e2e/run.mjs --offline --out "$out/run"
  ! node examples/cogent-e2e/run.mjs --offline --coglet-dir ../coglet --out "$out/bad" 2>/dev/null || exit 1
  npm --prefix connector test
  grep -q 'skills:' .repopt/repo-loop.yaml && grep -q 'examples:' .repopt/repo-loop.yaml
  # released connector installs and imports with no sibling checkout
  node scripts/pack-connector.mjs --out "$out/pkg" && cd "$out/pkg" && npm init -y >/dev/null \
    && npm i --no-audit --no-fund ./craftmax-connector-*.tgz \
    && node --input-type=module -e "await import('craftmax-connector/gateway')" )

# coglet: no Minecraft. At most one pointer line each in skills/README.md and docs/ideas/README.md
( cd coglet
  test ! -e skills/minecraft
  { git grep -iwE "$WORDS" -- . || true; } | awk -F: 'NF{c[$1]++} END{for(f in c) if(!(f=="skills/README.md"||f=="docs/ideas/README.md")||c[f]>1){print "leak: " f; bad=1} exit bad}' )

# aide-harness: no Minecraft workflow; only platform agent-token files and the history log remain
( cd aide-harness
  test ! -e policies/minecraft-fast-loop.js && test ! -e policies/MINECRAFT_FAST_LOOP.md
  test ! -e scripts/verify-minecraft-bridge.mjs && test ! -d tests/fixtures/craftmax
  ! ls tests/minecraft-*.test.js 2>/dev/null || exit 1
  { git grep -liwE 'minecraft|craftmax|mc_[a-z_]+' -- . || true; } | grep -vxE 'agent-token\.js|tests/agent-token\.test\.js|server\.js|docs/MODEL_FLAWS\.md|README\.md' && exit 1
  test "$(git grep -ciwE 'minecraft|craftmax' -- README.md || echo README.md:0)" = "README.md:1"
  npm ci --no-audit --no-fund && npm test )

# coworld-minecraft-api: consumes the released package
( cd coworld-minecraft-api
  test ! -e server/fetch-gateway.sh && test ! -d server/craftmax-gateway
  grep -qE '^CRAFTMAX_CONNECTOR_URL=https://github.com/softmax-universe/craftmax/releases/download/' server/versions.env
  grep -qE '^CRAFTMAX_CONNECTOR_SHA256=[0-9a-f]{64}$' server/versions.env
  ! git grep -nE 'CRAFTMAX_SOURCE_|craftmax-client|fetch-gateway' -- server local .github || exit 1 )
```

Per-slice checks are listed in §5. The live Paper run of `examples/cogent-e2e/run.mjs --disposable`
stays the manual proof it is today, now without `--coglet-dir`.

## 4. Subsystem Touch-Set

| Subsystem (`.repopt/repo-loop.yaml`) | Paths | Slices |
|---|---|---|
| `skills` (**new**, added in S1 with `fast_check: "node --test skills/cogent/tests/*.test.mjs"`) | `skills/` | S1 |
| `examples` (**new**, added in S1 with `fast_check: "node --test examples/cogent-e2e/demo.test.mjs examples/aide-fast-loop/*.test.mjs"`) | `examples/`, `.github/workflows/cogent-e2e.yml`, `.github/workflows/aide-fast-loop.yml` | S1, S4 |
| `connector` | `connector/ticket-sink.mjs`, `connector/gateway/`, `connector/aide2.mjs` (export guide strings), `connector/package.json` | S1, S6 |
| `driver` | `driver/test/fixtures/coworld-act-kinds.mjs` (S8); `driver/test-support/send-site-census.mjs`, its reviewed snapshot and `driver/test/send-site-census.test.mjs` (S1: inventory the newly in-repo import closure, retain dependency-edge fences and hash vendored parser bytes) | S1, S8 |
| `ideas_and_specs` | `.repopt/repo-loop.yaml` (S1), the two cogent-skill-synthesis docs and the low-latency spec header (S2) | S1, S2 |
| outside current subsystems | `docs/cogent-guide.md`, `scripts/pack-connector.mjs`, `.github/workflows/release.yml` | S6 |

Sibling repos: `coglet` (S3), `aide-harness` (S5), `coworld-minecraft-api` (S7). `adapter/` and
`spec/` are not touched.

## 5. Decomposition Slices

Each slice is one PR. S1, S2, S4, S6 and S8 can start in parallel; S3, S5 and S7 wait for their
CraftMax slice to merge (S3 after S1 merged; S5 after S4 merged). S7 requires S6
to be released, not merely merged. S4 has no hard dependency on S1: if both edit
`start.mjs`, rebase over S1 before landing. The dependency cells below contain only
slice IDs; these technical prerequisites remain binding.

This is the original delivery plan, not authorization to spawn replacement work.
CraftMax deliveries already on main include S1 (#159), S2 (#157), S4 (#158),
S6 (#161; published asset verification #179) and S8 (#160). Historical source
pins and evidence above remain unchanged. Decomposition is an offline validation
unless explicitly posted; do not post these delivered slices again.

| ID | Title | Repo | Depends on | Work | Acceptance |
|---|---|---|---|---|---|
| S1 | Import skill pack | craftmax | — | Copy coglet `skills/minecraft/` (at its latest `main`) to `skills/cogent/`; rename package; delete `contracts/`; point `schema.mjs`/`survival-contract.mjs` at `spec/v0.1`; delete `factory-ticket.mjs` and move its unique behaviour into `connector/ticket-sink.mjs` + `policy.mjs`; repoint every example file in §2.2; drop `--coglet-dir`/`COGLET_DIR`; remove coglet checkout from both workflows and run the pack tests in CI; add `skills` and `examples` subsystems to `.repopt/repo-loop.yaml`; update example READMEs/EVIDENCE. | `node --test skills/cogent/tests/*.test.mjs && npm --prefix connector test && node --test examples/cogent-e2e/demo.test.mjs examples/aide-fast-loop/*.test.mjs && node examples/cogent-e2e/run.mjs --offline --out "$(mktemp -d)/run"` with no `../coglet` present, plus the CraftMax `git grep` line from §3 (minus `HARNESS_PIN`/`AIDE_HARNESS_REPO`). |
| S2 | Merge synthesis docs | craftmax | — | Fold coglet `docs/ideas/minecraft-skill-synthesis-factory-loop.md` and `docs/specs/active/2026-12-06-minecraft-skill-synthesis-factory-loop.md` (gap classifier, sandboxed synthesizer, hot-reload, ticket filing) into [`cogent-skill-synthesis-loop`](2026-12-06-cogent-skill-synthesis-loop.md) idea + spec; change their paths to `skills/cogent/` and drop the "sibling repo" lines; fix the low-latency spec's "Sibling repos" header. | The repopt workflow's ideas/spec check passes; `! git grep -nE 'coglet/skills|skills/minecraft|--coglet-dir' -- docs/specs/active docs/ideas ':!*minecraft-consolidation.md'`. |
| S3 | Clean coglet | coglet | S1 | Delete `skills/minecraft/`; replace the `skills/README.md` row with one pointer line; drop the synthesis idea/spec and its `docs/ideas/README.md` row; leave at most one pointer line in `docs/ideas/README.md`; switch `speaker-builder-policy-wakes-pattern.md` to a neutral mock world; give `docs/cogent-design/` (README, `app-integration.md` incl. `MinecraftCoglet` and the adapter table, `diagrams.py`) a neutral example and regenerate `adapters.svg`, `cogent.svg` and the rendered HTML; remove golem/villager/CraftMax wording from `memory-recall-and-forgetting`, `think-scheduling-and-prefix-cache`, `watches-and-pinned-laws`, `agent-dev-control-and-ai-log`, `arc-plan-programs`, `aide-rust-relay-adapter`, `per-step-cost-and-snapshot-start`; fix `2026-12-07-checkout-health-and-architecture-orientation.md`, `2026-12-07-measure-first-runtime-step-cost.md` and the `.repopt/repo-loop.yaml` skill-pack title. | The coglet block in §3; the repo's own checks (`docs.yml`, `check_structure.py`) pass; re-running `diagrams.py` produces no diff. |
| S4 | Import fast-loop daemon | craftmax | — | Move harness `policies/minecraft-fast-loop.js` → `examples/aide-fast-loop/daemon.mjs`, its doc → `DAEMON.md`, verifier and three tests; tests read `spec/v0.1`; remove `HARNESS_PIN` and harness fetching from `benchmark.mjs`/`launch.mjs`; add tests for the 60 s / 32 gap merge, per-body `seq`/`at` freshness and one-in-flight spacing; state the one-command-owner rule in the README. | `node --test examples/aide-fast-loop/*.test.mjs && node examples/aide-fast-loop/bench.mjs --offline --output "$(mktemp -d)/o.json"` and `! git grep -nE 'HARNESS_PIN|AIDE_HARNESS_REPO|policies/minecraft-fast-loop' -- examples`. |
| S5 | Clean aide-harness | aide-harness | S4 | Delete the daemon, its doc, verifier, three tests and `tests/fixtures/craftmax/`; reduce README to one pointer line to CraftMax; make `prompts/speaker.md` generic ("subscribed fast-loop policy"); switch `tests/app-tools.test.js` and `image/system_tests/unknown-wake-coworld.js` to neutral app/coworld names; keep `agent-token.js`, its test, the `server.js` comment and `docs/MODEL_FLAWS.md`. | The aide-harness block in §3, including `npm test`. |
| S6 | Gateway, guide, release | craftmax | — | Move `gateway.mjs`, `cogent.mjs` and tests to `connector/gateway/` with relative imports; add ajv and `@softmax-universe/aide` (pinned v0.6.0 tarball) to the connector package; write `docs/cogent-guide.md` from coworld-minecraft-api `docs/helper.md`; export the `aide2.mjs` guide strings and add the guide sync test; add `scripts/pack-connector.mjs` and a release step uploading `craftmax-connector-<version>.tgz` + `.sha256`. | `npm --prefix connector test` (includes gateway and guide-sync tests) and the pack/install/import lines from §3; a `release.yml` dry run (`workflow_dispatch`, `dry_run: true`) builds the tarball. |
| S7 | Consume the package | coworld-minecraft-api | S6 | Pin `CRAFTMAX_CONNECTOR_URL`/`_SHA256` in `server/versions.env`; install and run the gateway from the tarball in `install.sh`, `local/Dockerfile`, `local/compose.yaml`, the systemd unit and `eval-image.yml`; delete `fetch-gateway.sh`, `server/craftmax-gateway/` and `CRAFTMAX_SOURCE_*`; point docs at CraftMax's cogent guide; update `RUNBOOK.md`. | The coworld-minecraft-api block in §3; local compose starts the gateway and `PUT /v1/link` with a bad bearer is refused. |
| S8 | Refresh act-kinds fixture | craftmax | — | Regenerate `driver/test/fixtures/coworld-act-kinds.mjs` from coworld-minecraft `main`; update `UPSTREAM_SHA`; record in the header that coworld `bot/` is retired in favour of CraftMax and the fixture is now frozen. | `node --test driver/test/names.test.mjs` and `UPSTREAM_SHA` equals coworld-minecraft `main` at merge time. |
