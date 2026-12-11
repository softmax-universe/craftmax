# Run 26: native-image route qualification

Status: diagnostic only. Live acceptance remains incomplete; PR #335 stays draft.

Source: e7380731c2a15cef4b748f81ed9c1f9fb570ca50. Same frozen v2 fixtures,
rendering, rubric, policy, prompt set and panel IDs; no threshold changes.

Command: `node evals/build-quality/qualify-calibration.mjs docs/evidence/aide-scale/bq4-live-20261211/calibration-r26.json`.

Exit 3 after 67 subscription calls, $0 incremental of $15, zero unknown-cost
calls. Hard drift false, judge drift true, ungraded true. Seven of eleven
controls graded; four ungraded. No candidate world was admitted, and quality,
Elo and baseline remain absent. The raw diagnostic JSON preserves exact
bindings, replies and failure enums, not credentials or provider error bodies.

## New findings after the demonstrated route repair

- Cow now passes recognition and all visual cutoffs. Both models describe the
  black/white cow correctly; medians are 4.5/3.5/4.5/3.5/4.5/4. This confirms
  progress from the native Responses image repair, not full calibration success.
- Cottage is recognized by both models but materials median is 2.5, below 3.
  Both identify saturated magenta corner posts. The fixed scan uses `oak_log`.
  `minds/design/render.js:18-19` deliberately renders unmapped blocks magenta;
  the canonical BUILD_PALETTE has no `minecraft:oak_log`. A local capture
  reproduced the frozen image digest
  `sha256:885cd0bcf2e8b66e62d6fa2f29f38fc814dc13a09309adeb6b0988248055893f`.
  This is not a dropped-image hypothesis. Tree similarly receives materials 2.
  Correcting the shared renderer would change frozen images and requires a new
  approved calibration/render cohort, not an in-place golden refresh.
- Arch is visually passing but fails exact recognition matching. Claude says
  `stone arch`, `archway gate`, `small bridge`; GPT says `stepped archway`,
  `stone gateway`, `block-built doorway`. `judge-policy.mjs:30` intentionally
  uses exact labels/synonyms. Tree and front/top controls also miss exact
  recognition expectations. Adding these observed answers to synonyms would
  change the prompt set and cannot rescue this run.
- Cuboid, pig-as-cow, noise and half-built controls are ungraded because at
  least one Claude pairwise call remains `provider-unavailable` after the
  existing bounded retry. GPT pairwise calls graded. No provider bodies were
  logged and no scores were inferred for these controls.

## Verified acceptance checks

- `npm --prefix evals test`: 973 scheduled, 971 pass, 2 skipped, zero failures,
  Node 22.23.5, 405 seconds.
- `node --test evals/villager/*.test.mjs`: 11 pass.
- `node evals/villager/run.mjs`: 166/166 cases pass.
- `node --test ops/aide-scale/*.test.mjs`: 42 pass, 4 skipped, zero failures.
- `repopt doctor . --run-probes --quiz`: 161 checks passed.
- `node --test evals/build-quality/test/pool-host.test.mjs`: 1 pass.
- Pinned JDK adapter jar build: exit 0.

Branch protection still requires regression-gate, regression-gate-physical,
demo, repopt-hygiene, villager-pack and require-job-timeouts. Effective rulesets
returned an empty list. No missing check is treated as green.

## Required invariant and next decision

Invalid calibration yields no quality, Elo, baseline or promotion evidence.
Do not rerun unchanged calibration, lower cutoffs, append observed synonyms, or
refresh image digests to pass this result. The owning calibration/render scope
needs to decide a separately versioned repair for unmapped reference materials
and exact recognition expectations, then qualify it live before BQ-4 can run the
full scheduled set. This is independent of the now-demonstrated GPT image-route
repair. No paid-key top-up is justified; the subscription route is viable.
