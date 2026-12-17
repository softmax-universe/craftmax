# Issue 925: first-action latency investigation (incomplete)

Status: diagnosis only. No product fix or live acceptance is claimed.

## Verified evidence

- Reported CraftMax revision: `6a00fdd4681fe84787b612d3fb8b4c933b0b6f39`.
- Training run: `2026-12-17T19-24-33.192Z`, adaptive suite, flat world;
  training revision `624f9f05ffb3b0b8b64cc2910c0ea80dd1dcc730`.
- Dashboard run record for `stone-fountain` reports first reply at 177 ms
  and first action at 20,392 ms. The action budget is 20,000 ms.
- Condensed trace records prompt submission at `1797535664879`, admission at
  `1797535665052`, and first action (`mc.fill_area`) at `1797535685271`.
  Their prompt-to-action difference is 20,392 ms.
- The later out-of-reach placement retries occur after the first action;
  they cannot explain the initial first-action delay.
- The existing test `gaze_grounded_small_builds_skip_planning_before_first_action`
  passes at the reported revision. It asserts prompt guidance, not wall-clock
  inference latency or physical execution. Thus it does not reproduce this bug.

## Local verification

`cargo test -p craftmax-minecraft-product --test build_speed gaze_grounded_small_builds_skip_planning_before_first_action`

Result: 1 passed, 0 failed. Existing unused-import warning in `src/lib.rs`.
Local Java is unavailable (`java: command not found`); no headless Fabric run
has been launched in this workspace.

## Required next evidence

1. Obtain the full native model/query trace between admission and first action
   (the condensed dashboard trace omits these rows). Determine whether the
   delay is one inference, repeated queries/planning, transport, or dispatch.
2. Reproduce using an owned isolated Fabric 26.4 + Flightdeck environment and
   preserve observer scorecard plus full trace. Do not interrupt shared runs.
3. Tie a regression test to the demonstrated cause before changing product
   behavior. Prompt-contract tests alone are not live latency acceptance.
4. Preserve the current latency gate. Do not raise budgets or treat the
   392 ms overrun as measurement noise without evidence.
5. Land only after independent review and exact-head required CI pass.

No cause has yet been established. The planner batching path is a hypothesis,
not a verified defect. No PR, independent review, or landing exists.
