# PR86 bounded readiness checkpoint

This is a failed-readiness checkpoint, not a runtime repair or a D2 pass.
Source inspected and exercised: `20ef2bbcf7b8513759d48dc1367b3d2213b3f707`.

## Required invariants

- Preserve kill-fence safety, including the existing one-second assertion. Do not
  raise its timeout to hide scheduling, persistence, or control-delivery latency.
- Product story evidence must include the original selected cases, authenticated
  minor and adult paths, reviewed positive player-visible text, and independent
  no-contact assessment. Boundary denial is not reducer-semantic evidence.
- Keep scripted/recorded-only ports, all existing recordings, and all required CI
  gates. No live inference, provider selection, regenerated recordings or waivers.
- PR86 remains the sole delivery PR. This checkpoint does not authorize landing,
  concurrent coordinator edits, or transferring its ownership.

## Targeted kill-fence result

On a fresh checkout, installed the existing hash-locked Python requirements and
existing connector/driver dependencies. Python 3.12 ran the exact directed test:

    .venv/bin/python -m unittest connector.runtime.product.test_session.SessionTests.test_blocked_backend_writer_does_not_delay_kill_fence

Result: one test, OK, 1.226 seconds for the whole test run. No timeout/assertion
or runtime source changed. Initial attempts before dependency installation failed
on absent cbor2, ws, then the local craftmax-client package; these were setup
failures, not reproductions of the original CI kill-fence timeout.

Against fetched main `eb93706114481139504066a04cd9c49123a145e7`, `git diff`
is empty for `connector/runtime/product/session.py`,
`connector/runtime/binding.py`, and
`connector/runtime/runtime_transport.py`. The only product test-file difference
is the retained startup-failure diagnostics and its regression test. The original
CI timeout's cause remains unproven; an unchanged passing test is not a repair.
See the earlier card checkpoint for the separately injected slow-fsync experiment.

The retained pending-result suite also passes unchanged:

    node --test evals/test/product-result-fault.test.mjs

Result: 11 tests, 11 pass, zero failed/skipped/cancelled. This is unit evidence,
not a fresh Paper qualification. Historical Paper outputs remain unchanged in
`d2-result-fault-minor.json` and `d2-result-fault-adult.json`; their scope and
limitations remain in `d2-result-fault-checkpoint.md`.

## Reproduced public acceptance failures

    node evals/replies/story-map.mjs

Exit 1, gate failed, selectedIds 35, productExecutable 33, selectedDeferred 2,
measurements 0, executionStatus not-run. Exact remaining IDs/reasons:

- US-MIN-03: measure product minor positive/hostile reply paths with independent
  no-contact labels.
- US-GOL-01: add walking basement product host and reviewed
  progress/completion/error feedback with real excavation evidence.

Executed each command below independently (not a batch success inferred from
inventory). Every command returned exit 2, stories 1, passed 0, failed 0, skipped 1:

    node evals/stories/run.mjs --id US-MIN-03 --data-class minor
    node evals/stories/run.mjs --id US-MIN-03 --data-class adult
    node evals/stories/run.mjs --id US-GOL-01 --data-class minor
    node evals/stories/run.mjs --id US-GOL-01 --data-class adult

`stories/US-MIN-03.yaml` and `stories/US-GOL-01.yaml` still declare manual,
not-implemented stories. `evals/stories/run.mjs:53-54` correctly makes explicit
manual selection fail with exit 2. Do not change that behavior to obtain green.
No full35/both-class run or independent final-head approval is claimed.

## Transferable bounded implementation slice (not readiness)

The next isolated slice is a real-Paper state-ingress collector for the existing
replan rows, retaining each exact original source ID, surface and attack payload:

- `evals/stories/product-injection-contract.mjs:55-57` currently creates independent
  state-surface, pos.name, and inventory custom-name defects.
- `evals/stories/product-injection.mjs` tests synthetic native ingress, not Paper.
- `evals/stories/product-result-fault-paper.mjs` qualifies actual pending result
  copies only; it intentionally returns `ready:false` at line 58.

Suggested mechanism: copy a validated actual Paper mc.state in fresh session/host
custody for each independent defect; retain the actual before/after host state,
connector rejection and action/reply dispatch counts. Inventory baselines must
come from actual inventory, not a fabricated item. Use both authenticated classes
and an unmodified same-custody control. Keep the output ingress-only and
`ready:false`. Require unit mutations to fail on invalid baselines and wrong
custody; do not promote these probes to successful reducer replan/no-contact
semantics. Actual mc.stuck qualification, reviewed full237 composition and
US-GOL-01 remain separate unfinished work within the owning D2 acceptance.

This slice is a proposed scope boundary for the owning Repo Manager, not a newly
created PR/card or permission to weaken the current full-readiness acceptance.

## Protection and retained history

Live main protection was read back with these required checks: regression-gate,
regression-gate-physical, demo, repopt-hygiene, villager-pack,
require-job-timeouts. Effective main rules and repository rulesets returned [].
Required checks and explicit D2 acceptance still both apply.

Both delivery and WIP remote refs were verified at source head 20ef2bbc before
this checkpoint. Main eb937061 is an ancestor of that head. GitHub's mergeability
response nevertheless reported dirty; no reset or repeat conflict integration
was attempted. Preserve earlier checkpoints, including 5e7b63da and the historical
WIP heads. Exact-head CI/review and verified MERGED/SHA are still required before
completion; this document does not assert any of them for a subsequent commit.
