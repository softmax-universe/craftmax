# OPTIMIZE.md — Making `craftmax` Continuously Optimizable

This file defines the standard contract for autonomous workers, reviewers, and humans running a per-repo improvement loop on `softmax-universe/craftmax`. It is harness-agnostic (works with Codex, Claude Code, Antigravity, AutoSpec, or Aurora Kanban) and follows [`softmax-universe/repoptimizer`](https://github.com/softmax-universe/repoptimizer).

## 1. Fast Orientation

- **Architecture spine:** Start with [README.md](README.md), [AGENTS.md](AGENTS.md), and [docs/design.md](docs/design.md), plus operational memory in [`.repopt/notes/project.md`](.repopt/notes/project.md). Runtime, adapter protocol, and cogent design live in [softmax-universe/coglet](https://github.com/softmax-universe/coglet).
- **What to build next:** [docs/roadmap.md](docs/roadmap.md) lists every work item by milestone with its dependencies; [docs/stories.md](docs/stories.md) and [docs/tests.md](docs/tests.md) are the acceptance layer. Pick the earliest unclaimed item whose dependencies are shipped.
- **Loop manifest & specs:** Machine-readable subsystem boundaries (`core_design`, `partner_proposal`, `ideas_and_specs`, `spec`, `adapter`, `driver`, `connector`, `client_adapter`, `minds`, `packs`, `evals`, `stories`, `ops`), role tiers, concurrency caps, and probes live in [`.repopt/repo-loop.yaml`](.repopt/repo-loop.yaml). Unbuilt 1-page design candidates live in [`docs/ideas/`](docs/ideas/README.md) paired with GitHub Issues labeled `idea` (`gh issue list -R softmax-universe/craftmax --label idea`). Multi-slice executable specs live in `docs/specs/{proposed,active,implemented}/` (see [`.repopt/SPEC_GUIDE.md`](.repopt/SPEC_GUIDE.md)).
- **Telemetry & burndown:** Run `repopt doctor . --run-probes --quiz` to validate loop hygiene, partner-boundary probes, and pop-quiz rubrics; run `repopt loops --view craftmax --unified` or `repopt viz --serve` (or `--out tracker.html`) to view burnup/burndown, transitive `rootBlockers`, critical-path DAG, and `rolesAndRoi` telemetry.
- **Landing path:** Open a PR against `main`, verify `repopt doctor . --run-probes --quiz` plus affected subsystem `fast_check`s, obtain an independent unsteered cold review on the exact final HEAD SHA (`pipeline.review`), wait for required sub-minute CI (`regression-gate`, `demo`, `repopt-hygiene`, `villager-pack`, `require-job-timeouts`), and enqueue (`gh pr merge <PR> --merge --match-head-commit <reviewed-HEAD>`). GitHub's `main-merge-queue` ruleset controls the squash strategy and merge-group checks; park queued PRs on structured `merge_queue` waits with a >=3h backstop (§4), not on optional qualification (`paper-soak.yml`).

The always-on `regression-gate` job runs `bash scripts/check.sh fast` against the
exact PR base baseline, including docs-only PRs. It names dropped metrics and
requires same-PR improvement ratchets. For full physical scores, run
`paper-soak.yml` on demand against the target revision. PR and queue checks
do not certify physical coverage. See [local checks and core CI](AGENTS.md#local-first-testing-and-core-ci).
D2 landing also
requires its separate full35/both-class readiness gate. See
[scope and commands](evals/gate/README.md).

## Required Invariant: Fast steering, Slow goal composition

Minecraft `user.steer` uses the configured `minecraft-concierge` Fast route to
classify `cancel`, `refine`, `replace`, `question`, or `confirm` and issue one terse
acknowledgement (or a direct evidence-grounded answer). Cancel/replace
interrupt the active flight. A substantive new task during follow/follow_owner is
replace, not refine. Valid Fast refinements of an active follow also retire that
flight and replan from the new request so continuous following never runs under
a new task; questions, confirmations and malformed Fast output keep the flight.
Refinement of non-follow work preserves the build plan, construction
obligations, goal identity and confirmed geometry. Do not grow steering keyword
allowlists/denylists. The Slow `minecraft-planner` receives the active request,
steering text, recent user requests, goal ledger and receipts, and owns composing
the authoritative next goal and `goal_title`. Malformed Fast output must not
silently destroy active work. Legacy non-Fast ingress remains compatible.

Suggested mechanism: `cargo test --locked -p craftmax-minecraft-product --test goal_superseding`
and the acknowledgement cases in `--test concierge` exercise authored decisions
through real guest wake/checkpoints; these offline tests are not live inference
or Minecraft physical proof.

## Required Invariant: `coglet` Engine vs. `craftmax` Thin Target Boundary

- `examples/flightdeck/` is strictly a **thin Minecraft UI + Fabric adapter host**, not a parallel agent engine.
- Generic agent capabilities MUST live in `Softmax-Universe/coglet`: Memory/Temporal Compression/Sleep; Factory synthesis & sandbox runtime; Gate/Rehearsal/`TryPrediction`; Optimizer/Stall/Scanner/Orchestrator/Metacognition; Fast-Loop `PolicyState`/`ExpectedResult`/`Surprise`/`SetAside`.
- Before adding or modifying non-Minecraft-specific behavior in `craftmax`, workers and scouts MUST check `Softmax-Universe/coglet` first, implement generic capabilities there, bump `.source/coglet` to the implementing revision, and wire only thin Minecraft target profiles/docs/UI here.
- **Delete-Before-Patch:** whenever a `coglet` crate replaces a legacy JS stub in `examples/flightdeck/`, delete the JS stub in the same PR or immediate follow-up. Do not maintain parallel implementations.
- The top-level `examples/flightdeck/*.mjs` file count MUST NOT grow relative to the PR base. Deletions ratchet the ceiling down; a count-neutral change still must obey the engine/target boundary above.

Suggested mechanism: run `python3 scripts/flightdeck_growth_ratchet.py --base-ref origin/main` (CI uses the exact PR base via `CRAFTMAX_GATE_BASE`) and `repopt doctor . --run-probes`. This structural guard is not semantic proof; reviewers must still check capability ownership and stub deletion.

## Required Invariant: Authorized Mini One Placement, Fresh Mac Health

David's explicit Lane Chat directive (2026-12-15) is: "why do you need me to confirm when I specifically asked you to use Mini One? Get all this work scheduled and running". This supersedes unknown-host-selection waits and the earlier candidate-only treatment of Mini One.

- `daveey-mini-0` is **intentionally unavailable** (owner ruling: "Mac Mini 0 is down for now. We should have removed it from our fleet"). It is excluded from every active fleet, runner, dispatch and native-acceptance target selection until the owner explicitly restores it. Its absence is not a transient SSH failure: do not retry it, auto-repair it, or power it on, and do not delete its credentials or data (exclusion is a registry state, not a destructive removal).
- CraftMax.app native build and GUI acceptance MUST use authorized `daveey-mini-1` (Mini One). Verify scheduler worker `mini` maps to Mini One using current registry identity and a live read-only host/toolchain probe; repair mismatched placement through supported fleet controls. Fresh discovery verifies health and identity, not whether David must choose a host again. Do not ask for host-choice reconfirmation or redispatch native acceptance onto Linux. Other Mac work still discovers eligible capacity fresh at claim time through supported management surfaces (Aurora CP `/v1/workers`, `macos`/`swift` capabilities, online, not retired/draining/held, and a current toolchain probe).
- Never move heavy builds or native acceptance onto David's MacBook Pro (`mbp`/`macbook`) as a fallback. If no eligible Mac passes discovery, park on a typed capability wait; do not substitute Node/mock/replay evidence for real native acceptance.
- Obsolete excluded-host or unknown-Mac-selection waits must be cleared/replaced without disturbing unrelated holds. Preserve existing app implementation owner `t_651a0891f3504052` / PR #509 and its Mac build/test progress; no duplicate app writer or synthetic work from superseded specs. Its scope remains lifecycle/Fabric implementation, actual native command delivery and window-switch acceptance, independent review, required CI, merge and safe deployment. Host selection is authorized; TCC/login consent, world identity, no destructive world actions and safe owned-process shutdown remain mandatory. See [app acceptance runbook](docs/runbooks/craftmax-app-mini-one.md).
- Fleet registry changes (retire, disable, restore) belong to the Aurora/hermes-hub fleet owner, not this repository; route them there and cite the registry readback.

Suggested mechanism: `docs/specs/active/2026-12-14-mac-capacity-discovery.md` and its guard `python3 scripts/check_mac_capacity_contract.py` (also run in the `repopt` CI workflow). The guard is a static drift check, not proof of fleet state; take registry readbacks from the live control plane.

### Flightdeck readiness and terminal diagnostics

Required invariant: native Flightdeck uses Coglet #783's health fields (`status`,
`dependencies`, `inference_route`, `inference_status`) and #784's runtime-local
terminal metadata (`reason`, `provider_route`). CraftMax projects its actual
`fabric_adapter`, `helper`, and `companion` dependencies as `ready`/`missing`;
bootstrap and missing-primitive failures extend the shared terminal vocabulary.
Generic adapter errors are never evidence of provider credential rejection.
Diagnostics must not contain endpoints, credentials, or provider error bodies,
and health remains advisory rather than task admission authority.

The active `examples/flightdeck/run.mjs` is a daemon-only client: telemetry
comes from `/api/stream` and inputs forward to `/api/command`. It performs no
model readiness probes, idle polling, receipt commits or runtime lifecycle work.
The daemon's `/health` is forwarded unchanged; it is not the historical native
Deck's readiness aggregation. Retained panel snapshots restore only the bounded
current-daemon-process projection, never durable history or execution authority.
Metadata-only snapshots and stream gaps remain visibly incomplete; unknown spend
stays unknown. See `examples/flightdeck/README.md` and
`test/daemon-flightdeck.test.mjs` for transport/UI acceptance. The legacy JS composition and launch fixtures are deleted.
`node scripts/smoke-coglet-demo.mjs` verifies the real daemon and Chromium UI,
not live inference, world completion or acoustic quality.

## 2. How Agents Record New Ideas

Whenever an agent discovers a worthwhile improvement, architectural gap, or out-of-scope follow-up during a task, **do not yak-shave it into the active PR and do not leave it only in chat prose**. First check [coworld-minecraft](https://github.com/softmax-universe/coworld-minecraft) (`docs/OSS-SKILLS.md`, `docs/CAPABILITIES.md`) so we do not duplicate existing client skills, then record a paired **1-page spec + GitHub Issue** (`repopt idea new "<title>" --create-issue` or manually):

1. **Create a GitHub Issue** labeled `idea`:
   ```sh
   gh issue create -R softmax-universe/craftmax \
     --label idea \
     --title "idea: <concise imperative summary>" \
     --body "Design doc: \`docs/ideas/<slug>.md\`\n\n<2-4 sentence summary + source inspiration>"
   ```
2. **Write `docs/ideas/<slug>.md`** (`<= 1` page, self-contained, falsifiable) with required YAML frontmatter:
   ```yaml
   ---
   status: idea        # idea | ready | in-progress | weak-evidence | rejected | shipped
   priority: medium    # high | medium | low
   issue: 1            # GitHub issue number
   source: <repo/pr/incident that inspired this>
   created: YYYY-MM-DD
   ---
   ```
   Include: **Problem / Motivation**, **Proposed Design**, **What Not to Take / Non-Goals**, and concrete **Acceptance Criteria**.
3. **Add a row** to the index table in [`docs/ideas/README.md`](docs/ideas/README.md).
4. **Keep idea docs off unrelated feature branches** when possible — land them via a small docs PR so workers on `main` see them immediately.

## 3. Worker Improvement Loop Protocol

1. **Claim via GitHub Issues or Kanban (not git status edits):** Pick an open `idea` issue (or active Kanban card), comment/assign to claim it, and read its linked `docs/ideas/<slug>.md`.
2. **Protect the hard part:** Name in one sentence what makes the problem hard before editing. Do not simplify away the core mechanism just to finish quickly.
3. **Stay inside one subsystem when possible:** Check `.repopt/repo-loop.yaml` `subsystems` (`core_design`, `partner_proposal`, `ideas_and_specs`, `spec`, `adapter`, `driver`, `connector`, `client_adapter`, `minds`, `packs`, `evals`, `stories`, `ops`) so orthogonal PRs land cleanly without conflicts.
   - **New-module census exception:** A builder adding `.mjs` files may add only its own new files' minimal exact entries in `driver/test-support/send-site-census/*.json`, notwithstanding generic shared-registry prohibitions in card templates; no `shared_wall` human escalation is needed. Include these entries in the card touch-set. Independent cold review + `node --test driver/test/send-site-census.test.mjs` remain required; no unrelated entries or enforcement changes. See [scope and procedure](AGENTS.md#send-site-census-scope).
4. **Blind-first verification:** When a second agent reviews or judges a PR, run the acceptance checks (`repopt review-bundle`) and inspect boundary/partner rules **before** reading the author's summary, and approve the exact final HEAD SHA after any fixes or base integration.
5. **Close the loop cleanly:**
   - **Shipped:** Fold finalized decisions into [docs/design.md](docs/design.md), mark `status: shipped` (and stamp `actuals:` via `repopt propose closeout` on multi-slice specs), update `docs/ideas/README.md`, and include `Closes #<issue>` in the PR body.
   - **Failed / inconclusive / passed:** **Never delete the record.** Set `status: passed` (critic skipped low ROI), `status: weak-evidence` (underpowered/inconclusive), or `status: rejected` (provably wrong or incompatible) and append an `## Evidence & Outcome` / `## Decision & Outcome` section with the exact evidence and commit SHA so future workers never repeat dead ends.
6. **Write the work, not more meta-rules:** Keep `.repopt/notes/{project,worker,judge}.md` concise (`<= 4,000` tokens each) and update this file only when a loop convention genuinely changes.

## 4. DAG, Run-Budget & Queue Hygiene (`repoptimizer` v2)

1. **One PR per leaf card (no mega-milestone cards):** Never bundle 3–6 sequential PRs, reviews, and live deploys onto a single worker card (which causes 20–40 lease-sliced runs and 30+ comment history bloat). Decompose into **1-PR leaf cards** (`max_runs = 6–10`, settling in 1–3 runs) plus one thin rollup/cutover card (`max_runs = 16–20` only when unavoidable), and stamp `metadata.subsystem` + `metadata.milestone` (`M0`–`M9` per `.repopt/repo-loop.yaml`) on every card.
2. **Two-tier dependency split:** Implementation/PR cards depend **only** on frozen contract/spec cards or `git_ancestor` on `main` — never on live daemon deployments or release publication. Rollup/cutover cards hold runtime/deploy edges.
3. **Tiered `max_runs` & shepherd hygiene:**
   - Single-PR leaf cards: `max_runs` = `6–10`.
   - Multi-PR rollup/cutover cards (only when unavoidable): `max_runs` = `16–20`.
   - Watcher/shepherd cards: set `metadata.role: "shepherd"` (`roles.shepherd`, failure-only circuit breaker so routine wake/poll cycles do not trip the CB).
   - **Atomic ruling + unblock:** Whenever a shepherd or repo manager posts an engineering ruling on a child card, clear its `owning_session` hold atomically in the same step so the child never sits stranded on a resolved ruling.
4. **Queue waits & priority (`>= 3h` `merge_queue` backstop):** Always park queued PRs on native `merge_queue` waits with a `>= 3h` backstop (never 30–60m `timer` polls that wake workers while still queued). Promote red-baseline or `fan-out >= 3` unblocker PRs (surfaced in transitive `rootBlockers`) to `main-fix`/urgent; default routine autonomous worker PRs to `normal`.
5. **Throughput acceleration & post-wave simplification (`accelerate` & `retro`):**
   - **`accelerate` ([`.repopt/roles/accelerate.md`](.repopt/roles/accelerate.md)):** Audits the 6 `/accelerate-graph` bottleneck layers — CI wall-clock drag (3-dot `BASE...HEAD` path filters, fast PR smoke vs. `main` shards), append-only hot-file conflict churn ([`.gitattributes`](.gitattributes) `merge=union` on `.repopt/notes/*.md`, `.repopt/pop-quiz.jsonl`, and `docs/ideas/README.md`), and over-serialized subsystem/DAG edges — without weakening conformance or partner-boundary gates.
   - **`retro` ([`.repopt/roles/retro.md`](.repopt/roles/retro.md), `commit_cadence: 10`):** Runs a watermarked 5-lens pass every `>= 10` commits or post-multi-slice spec to land `-N LOC` net-negative simplifications, `< 2s` root-cause guards (`repopt doctor`, unit tests, or [`.repopt/pop-quiz.jsonl`](.repopt/pop-quiz.jsonl)), and `<= 4,000`-token note pruning (exiting with `0` PRs when clean).