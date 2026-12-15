# BQ-4 run71 bounded live acceptance

Required invariant: one bounded replacement live nightly, $15 cap, frozen scoring
and privacy policy, no restart-until-lucky calibration. David's 2026-12-15 00:40Z
instruction to finish the single bounded nightly is the execution authorization
for this replacement after run66 was lost. Historical run66 remains interrupted.

Source: PR #335 at 8f15b031ae3fba2cdec0a603bf323d33eaf58b25.
Run ID: bq4-subscription-r71. Sonnet5 / GPT6-astra panel; GPT6-luna helper.

Actual executable launched once in user systemd scope bq4-r71.scope with a five-hour
outer runtime limit. The Node PID's cgroup readback confirms membership in
/user.slice/user-1000.slice/user@1000.service/app.slice/bq4-r71.scope,
not the worker run's cgroup. Persistent checkout, private state, usage and temporary
worlds live under /home/ubuntu/bq4-r71, outside worker workspace cleanup. No key is
written into the checkout, invocation arguments or report. Incremental private
journals are diagnostic only until final completion; they are not published.

Adapter jar build: PASS. `repopt doctor . --run-probes --quiz`: PASS 165 checks.
Full subsystem tests and live run are in progress; no quality, coverage, baseline
eligibility or successful-nightly claim is made by this launch record.

PR exact-head evals-unit and regression-gate-physical passed. Driver-unit failed;
local reproduction is running. GitHub log retrieval returned API quota HTTP 403,
so no log-derived root cause is yet claimed. PR remains draft until live acceptance
and all required checks qualify.
