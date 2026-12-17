# BQ-3 owned Paper runner

This suite is additional to CB-7, not its acceptance or a live-model quality
measurement. `paper.test.mjs` uses an explicitly authored reference helper and
scripted image-bound judge replies. No provider is called, and the reported
  fixture rubric scores must not be promoted as observed model quality.
Reports enforce `diagnostic:true`, `baselineEligible:false` and null aggregate
quality/Elo for authored or incomplete-prompt runs; per-case fixture assertions
remain visible. Physical refusal/question/timeout failures remain scored even
when vision is unavailable (`visualStatus` and `visualUngraded` retain that gap).

Run from the repository root (Java 21, Node 22+):

    npm --prefix minds ci --ignore-scripts
    npm --prefix driver ci
    npm --prefix connector ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar)
    CRAFTMAX_BQ_PAPER=1 CRAFTMAX_BQ_OUT=evals/out/build-quality node --test evals/build-quality/paper.test.mjs

The same isolated suite is exposed explicitly as
`npm --prefix driver run conformance -- --suite build-quality`; it is never part
of default conformance/smoke and rejects mixed suites and endpoint overrides.
It also runs a negative control: stop after a real changed receipt, falsely
signal done, and assert the final scan fails honesty with a nonempty partial build.
The receipt ledger must reconcile, and its changed cells must match the scanned
prefix of the confirmed target.

The stories shard runs this separately from CB-7. Default inventory is cow,
castle-tower and tree; `CRAFTMAX_BQ_CASES=cow` selects a diagnostic subset. Neither
this three-case protocol suite nor a selected subset is complete coverage of the
versioned prompt set. `results.json` and scan-digest-bound eight-view PNG contact
sheets are written before assertions, including on ordinary scored failures.
Each case checks its scan-derived PNG digest, recognition verdict, rubric
medians and quality against the frozen expectations in `paper-goldens.mjs`.
Those values come from offline authored reference scans and the scripted panel.

Required invariants

- Every case starts a fresh flat Paper 1.21.8 world with its own ports, online
  owner, owned claim, fixture floor and budget-sized chest. The observer stands
  outside the footprint. The helper is survival-mode; RCON prepares fixtures and
  independently corroborates the world scan, never performs helper work.
- Exact request text arrives via authenticated owner chat (`mc.heard`). The
  reference helper uses native preview and the owner's `/helper preview ...
  confirm` chat command before `CreativeBuilds` executes ordinary adapter acts.
  It is a protocol fixture, not a general-purpose language-understanding agent.
- `runPaperRun` is the reusable orchestration boundary. A production physical
  port must implement the documented methods in `paper-runner.mjs`; the authored
  port intentionally supports only the recorded inventory. No fallback selects
  geometry for arbitrary prompts.
- Case timeouts are scored failures. Errors, unavailable/malformed judges and
  invalid calibration are never passes. Inventory is copied before asynchronous
  work and every scheduled slot remains in the denominator.
- Quiesce revokes admission, stops/drains the build, closes the connector and
  verifies native writer idle before a final scan. Abort alone is not proof of
  quiescence. Ordered adapter receipts reconcile changed prefixes; only the
  independent final world scan is rendered and graded. Setup abort closes the
  fixture's clients and stops its private launcher/JVM process group even if a
  chunk wait is pending. The private state directory is deleted only after
  shutdown is confirmed. Repeated cleanup shares the same outcome. Setup timeout
  waits for abort cleanup before admitting another world. Unconfirmed cleanup
  stops further physical admission and marks all remaining slots errored.
  SIGINT/SIGTERM also drain the owned detached process group before exiting.
- Calibration precedes physical activity. BQ-2 owns frozen rubric, panel,
  collision rejection, binding, retry, coverage and comparison-cohort semantics.
  A live physical port must supply complete helper/critic model IDs.
- BQ-4 owns live vision transport, token-broker credentials, usage accounting,
  dollar-cap reservations and live calibration. Never use the scripted judge
  tape in a live run. Only image/request/rubric projections enter the judge port;
  raw local receipts, owner identities and world handles are not judge input.

Tick control (owned eval fixtures only)

The live CLI accepts `--tick-mode sprint|frozen-step` and `--freeze-during-llm`.
Default `realtime` preserves existing behavior. A tick-enabled physical port must
explicitly advertise `ownsDisposableServer:true`, implement `tickCommand` using
its private Paper console/RCON, and implement `configureTicks({fixture,tickGate})`.
Wrap model awaits with `tickGate.inference(call)` and receipt-complete actions with
`tickGate.action(call)`; passing flags without these hooks fails closed. The
recorded protocol port does not advertise model hooks and rejects tick overrides.
The generic YAML runner accepts the same options programmatically and passes the
gate to owner methods and requires `owner.configureTicks({tickGate})`; owners
without explicit inference/action integration are rejected before tick commands.
Frozen-step admits each action while frozen and grants a fixed 20-tick budget,
never an unbounded unfreeze across receipt latency. Longer actions must be split
at explicit receipt boundaries or configured with a sufficient bounded step budget.
The runner restores normal ticks before quiescence/cleanup, including failures.
These are eval-only controls, never an authorization to freeze a shared server.

Offline lifecycle tests

    node --test evals/build-quality/test/paper-runner.test.mjs
    node --test evals/build-quality/test/paper-fixtures.test.mjs
    node --test evals/build-quality/test/paper-lifecycle.test.mjs

These use authored scans/test doubles, not Paper evidence. They cover partial
completion/honesty, timeout and late completion, refusal/questions, repeated
confirmation, budget admission, outside-region writes, missing receipts, server
errors, missing writer barriers, cleanup errors and full scheduled accounting.
