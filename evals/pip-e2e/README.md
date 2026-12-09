# Pip end-to-end benchmark

Required invariant: natural-language requests enter the real AIDE 2 app bridge;
only actual Paper observations and adapter receipts are world evidence. A fixture
run is explicitly synthetic and can never pass live acceptance or file tickets.
The benchmark diagnoses failures; it does not autonomously edit or deploy Pip.

## Run

Node 22+, Git, npm, Java 21 and the repository's Paper build prerequisites are
required. From the CraftMax root:

    npm --prefix driver ci
    npm --prefix connector ci
    node --test evals/test/pip-e2e*.test.mjs
    node evals/pip-e2e/run.mjs --fixture --output /absolute/private/fixture.json

The six IDs in scenarios.json are the fixed suite. Fixture mode executes the
same sequencing/diff capture logic, including a deliberate ground-damage
negative control; its preselected effects are NOT model or Minecraft results.

For live execution, the host must provision a fresh disposable AIDE workspace
for each scenario. No universal workspace-creation API exists in this repository;
the supported Command Deck interface is Aide2Bridge's authenticated AIDE 2
WebSocket app protocol, not an invented HTTP /command endpoint.

Set PIP_AIDE_HOST_MODULE to an absolute trusted .mjs module exporting:

    async provision({directory, scenario, signal})

Required return fields: platformURL (relay origin), workspaceId, tokenFile
(absolute path to a private app credential), and async close(). Optional async
usage() returns {tokens, usd}, the measured total for this one newly provisioned
workspace/scenario. Missing values are null, NOT zero, and prevent acceptance.

Host module requirements:

- Create a NEW workspace beneath directory; no reuse of a personal/production
  workspace, old conversation, shared lifecycle or authorization grant.
- Start the full configured AIDE 2 speaker/builder stack, not the fast-loop
  protocol stub. Authorize only this runner's Connector/app.
- Return only after the relay can register the app. Keep credentials in private
  files; do not log them. Provision via existing host APIs/subscription routes.
- close() cancels/reaps the entire owned AIDE workspace, including on setup
  failure. Honor AbortSignal. The host owns any provisioning-specific cleanup.
- usage() reads authoritative cumulative token/USD telemetry for this workspace,
  including builder work. Do not estimate missing billing or read another run's
  global ledger. Judge invocation spend is separate from Pip workload spend.

Suggested mechanism: embed the host's existing workspace launcher in that module.
The module is host configuration, not provider credentials to copy into Actions.
The harness creates its own Paper state, chooses three free loopback ports, pins
this checkout's plugin jar, and ignores inherited server/mesh paths. It resets
only that disposable arena with RCON. Optional clear/fill/blueprint capabilities
are enabled and advertised for this benchmark; this is not survival-material
qualification. EULA acceptance is explicit:

    EULA=TRUE PIP_AIDE_HOST_MODULE=/absolute/private/host.mjs \
      node evals/pip-e2e/run.mjs --output /absolute/private/live.json

No configured host causes an actionable startup failure, not fixture fallback.
Each scenario has fresh Paper/AIDE state to avoid conversational leakage. Teardown
cancels chat, stops the exclusive bridge/Connector, then waits for server-thread
RCON `helper status` to report connected=false and tasks=0 before sampling the
final volume. A fixed delay alone is not writer quiescence; barrier timeout
invalidates evidence. Paper shutdown is retried once and all owned ports must be closed.

Suggested mechanism for the separate Paper-only barrier/property smoke: start a
fresh owned `demo/server.sh` fixture, evaluate its `env` exports, then run
`PIP_E2E_PAPER=1 node --test evals/test/pip-e2e-voxel.test.mjs` and shut it down.
This checks an active follow task across Connector closure and door/stair state
mismatch controls; it does NOT qualify natural-language AIDE behavior.

## Evidence and interpretation

- before/after contain every sampled voxel in the 17x17x12 arena, encoded
  losslessly as sparse-air: omitted cells INSIDE bounds are sampled air;
  capturedCells records full coverage. Outside bounds are unknown.
- diff includes block names and property changes (doors/stairs), including ground.
  Mineflayer reads actual chunks, refuses unloaded cells, and RCON independently
  verifies each changed cell's final block name AND all sampled properties after
  the writer is stopped. Property-only door/stair changes are corroborated too.
- trace includes actual adapter action requests/receipts, body state, owner chat,
  chat/HUD notifications and observed transport disconnects. Intentional teardown
  is not a measured disconnect. Action receipts are not fabricated completion.
- HUD latency is worst prompt-to-first busy transition, not an acknowledgement
  round trip; missing transitions are null. Completion requires busy then idle
  after the latest prompt. This does not replace geometric/goal judging.
- Metrics record Pip workload tokens/USD from the host telemetry only. A source
  error, timeout, incomplete capture or missing telemetry cannot pass.

The judge assesses supported structures, joined corners, complete roofs,
accessible doors, ground preservation, owner-follow motion, actual shown chat,
and goal pivots against each explicit rubric. HUD traces and receipts are
necessary evidence but are not by themselves task success.

## Claude judge

    PIP_JUDGE_BIN=/absolute/path/hermes-pool-llm \
      node evals/pip-e2e/judge.mjs --input /absolute/private/live.json \
      --output /absolute/private/scorecard.json

Default routing: anthropic / claude-haiku-5-5, through hermes-pool-llm or pool-llm.
PIP_JUDGE_MODEL can explicitly select another Claude model. No provider fallback
or local fake grading is allowed. Prompts/layout/trace are untrusted model data.
Output must contain all unique scenario IDs, 0..5 scores for structural_coherence,
groundedness, responsiveness, zero_disconnects and goal_adherence, and failure
classes with nonempty reasons and existing scenario JSON Pointer citations.
Deterministic gates override optimistic model scores. JSON and sibling Markdown
are written exclusively; existing evidence is never overwritten. Exit 0 = pass,
1 = a valid written failing verdict, 2 = provider/schema/operational failure.

## Latest-main self-improvement pass

    EULA=TRUE PIP_AIDE_HOST_MODULE=/absolute/private/host.mjs \
      node evals/pip-e2e/loop.mjs --output-dir /absolute/private/results --file-issues

Live loop fetches current origin/main into a detached disposable worktree and
installs transport dependencies there, without resetting the caller checkout.
Compare prior live-previous.json by scenario ID AND failure class. An output-dir
lock prevents overlapping passes. Reuse existing GitHub issues (all pages, open
and closed); comment only on regression/new evidence, reopen a recurring issue,
and verify mutations. Fixture runs use current source, never modify the live
baseline and reject --file-issues. A provider/process/feedback failure preserves
the previous baseline for reconciliation.

Root classes: spatial_planning, creative_support, ws_disconnect, hud_latency,
goal_reconciliation, missing_skill. Citation pointers are resolved against the
actual captured observations before hashing; model paraphrases, timestamps and
run-local request/body identity renaming alone are not new evidence. Causal
request/receipt/task relationships are preserved by consistent normalization.
Evidence and loop scorecards must contain exactly all six fixed scenario IDs. A goal pivot is qualified only after a matching
clear/dig task is observed in flight, not after a fixed sleep. Interruptions
preserve completed/interrupted traces and mark unstarted scenarios explicitly.
Public tickets contain scores and evidence
digests only: private model reasons/transcripts stay in owner-readable local
files. Engineering can reproduce using the scenario/commit and retrieve private
evidence from the operator. No automatic fixing of source or provider settings.

.github/workflows/pip-e2e.yml schedules a daily pass and supports manual dispatch.
It is disabled until PIP_E2E_ENABLED=true and PIP_E2E_EULA=TRUE repository variables
and a dedicated Linux x64 self-hosted runner labelled pip-e2e exist. Provision the
host module, Java/assets and pool CLI outside Actions. No inference keys are
exported into repository secrets. Cache/upload only digest-projected baseline
and sanitized-summary.json; raw evidence remains private under RUNNER_TEMP and
requires operator retention/cleanup. The scheduled harness is not itself proof
that live Pip works; retain a complete actual live scorecard before claiming it.
