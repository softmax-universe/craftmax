# Session gotchas: bounded scout, 2026-12-06

## Required invariants

- Kit packaging succeeds from tracked source before SDK prepare. Canonical inputs are root `spec/v0.1/` and `LICENSE`; ignored `sdk/js/spec`/license outputs are not prerequisites. The same ENOENT occurred in main demo runs [47644763542](https://github.com/softmax-universe/craftmax/actions/runs/47644763542) and [47647984114](https://github.com/softmax-universe/craftmax/actions/runs/47647984114). [PR4](https://github.com/softmax-universe/craftmax/pull/4) already fixes this; do not propose it again.
- Physical setup must establish the actual owner XYZ/helper initial state before effects, and restore the caller's physics policy on success and failure. Do not enlarge deadlines or count unadmitted jobs as passes. The earlier elevated-spawn failures in `docs/ideas/counterfactual-helper-evals.md` recur in PR4's controlled 600ms mine-column reproduction; these are fixture setup failures, not evidence of a replay regression.
- Approval binds the final exact head, including documentation fixes and necessary base integration. Provider refusal is no verdict. Read live branch protection; historical strict-base wording is not current policy. Integrate when conflicts or actual protection require it, not merely because main advanced; changed heads still need fresh approval/checks. Never weaken protection to avoid churn.
- The current public target is `softmax-universe/craftmax`. A repository name/old PR number alone does not establish identity after replacement. Re-read repository metadata and the exact PR head/base before writes. Public availability is not permission to publish private predecessor work. Existing human holds remain authoritative; no unarchive, visibility change, private-history/tape copy, or automatic port.
- Diagnose cancelled lanes separately from preceding failures. PR4 records four lanes whose check annotations explicitly say maximum execution time 15m0s, also on the earlier base. A green PR gate does not prove the full main matrix green; do not invent a cancellation dependency or rerun-as-fix.

## Suggested mechanisms (not new required gates)

Reuse existing deterministic regressions rather than duplicate features/proposals:

- `node --test --test-name-pattern='builder works from tracked source' driver/test/kit.test.mjs` exercises clean packaging with no SDK prepare (1/1 pass, 0.589s wall on this worker).
- `node --test evals/test/spawn-position.test.mjs` checks XYZ convergence and policy restoration (6/6 pass, 0.803s wall). These existing guards met the <2s budget here; real delayed Paper qualification is separate and is not a sub-2s guard.
- Candidate local exact-head preflight: `test -n "$REVIEWED_HEAD" && test "$(git rev-parse HEAD)" = "$REVIEWED_HEAD"`, where `REVIEWED_HEAD` comes from independent approval, not the author. This detects only stale binding, not approval authenticity, live protection or CI success. No pipeline/config change is proposed in this scout.

Repository metadata lookup and hosted checks are network-bound: no sub-2s claim. Read current requirements and every required context on the exact head before landing. Postmerge-main obligations explicitly assigned to another card remain with that owner.

## Deduplication and evidence boundary

Scanned all 84 current idea/spec Markdown files, including terminal statuses. Kit and spawn guards already exist; exact-head review already has a quiz row. Keep recurring quiz misses instead of deleting frequency evidence. Consolidate repeated worker text to stay below 4000 estimated tokens per note.

Recent worker/tool transcripts and failure handoffs were inspected read-only; only generalized rules and already-public CI/source references are recorded here. No private transcript text, paths, card identifiers, archive content or tapes are included. No runtime, workflow, protected manifest or publication changes.
