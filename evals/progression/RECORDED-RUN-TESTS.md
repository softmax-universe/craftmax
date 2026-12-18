# Offline recorded-run scorer contract

`recorded-run.test.mjs` exercises the serialized input interface of `score.mjs`
from slice 1 (PR #507). The JSON cases in `fixtures/recorded-runs.json` are
hand-authored test data, not Paper captures, model replies or evidence that a
baseline obtained any item. No model or server is called.

Run after slice 1 is available:

    node --test evals/progression/recorded-run.test.mjs
    npm --prefix evals test

Slice 1 adds `progression/*.test.mjs` to the evals npm test command, so the
existing evals-unit CI job will discover these tests without workflow changes.
This follow-up deliberately does not modify any file owned by that PR. PR #507
has landed; these tests are rebased onto its shipped scorer and use the same
progression test glob for local and CI verification.

Cases cover mind-only claims and forged cached scores, unordered/duplicate
RCON evidence, first passing tick and retained proof, failed responses,
wrong-body/item commands, serialized replay determinism and input immutability.
They also retain the distinction in slice 1 between the literal numeric score
and authoritative ladder ordering: at a 24000-tick budget the raw bonus can
cross a rung boundary, so comparisons must use `rankEpisodes`, not raw score.
No Paper runner, frozen seed sweep, live baseline comparison or Crafter score
acceptance is claimed by this tests-only slice.
