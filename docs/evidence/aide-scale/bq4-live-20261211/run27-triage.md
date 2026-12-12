# Run 27: bounded frozen-contract triage

Status: no compliant in-scope scoring/render correction identified. No live
provider calls, new calibration, or candidate runs were made. Run 26 remains
invalid and diagnostic only; PR #335 remains draft.

Source inspected: d2b59ca8cf3cf6c6073316c77445a842eae1cca5.

## Required invariant

Invalid calibration yields no quality result or candidate admission
(`docs/specs/active/2026-12-09-build-quality-evals.md:119-127,155-163`).
This triage preserves the existing scans, images, synonyms, matching policy,
cutoffs and calibration outcomes. It does not relabel run 26 as passing.

## Descriptive arch recognition

The executable frozen policy is explicit, not ambiguous:

- `evals/build-quality/scoring-policy.json:5`: `exact-trim-casefold`, unanimous.
- `evals/build-quality/judge-policy.mjs:30`: exact comparison after trim/casefold.
- `evals/build-quality/test/judge.test.mjs:38-43`: exact synonyms, not substring
  or prose, with disagreement rejected.
- Spec lines 97-99 permit the label or listed synonyms, not arbitrary descriptions;
  lines 61-63 require case changes to bump the prompt-set version.

A local direct probe confirmed the arch label `arch` and sole synonym `archway`:
`arch` and `archway` match; `stone arch` and `stepped archway` do not.
Thus the implementation is faithful to the frozen contract. Stripping adjectives,
substring matching, selecting a different guess after observing the outcome, or
appending the observed answers is a policy/prompt change, not a BQ-4 bug fix.
Changing the blind instruction would also change the measurement protocol and
request bindings; it is not an unchanged-cohort rescue.

## Oak-log reference materials

- `evals/build-quality/calibration/reference-shapes.mjs:21,25-27` deliberately
  authors oak-log cottage posts and tree branches/trunk.
- `minds/design/render.js:15-19` extends the fixed swatches from BUILD_PALETTE
  and paints unknown blocks `[255,0,255]`.
- `minds/core/build-palette.js:3-5` loads the canonical JSON table; a direct
  `Object.hasOwn(BUILD_PALETTE,'minecraft:oak_log')` probe returned false.
- `evals/build-quality/capture.mjs:17-20` passes scanned block identities to the
  CB-1 renderer without material substitution; lines 30-32 content-address images.
- Spec lines 78-83 require actual scanned builds and the CB-1 deterministic
  renderer, not a separate eval-only material rendition.

Reproduced unchanged captures:

- Cottage: 16 oak-log cells;
  `sha256:885cd0bcf2e8b66e62d6fa2f29f38fc814dc13a09309adeb6b0988248055893f`.
- Tree: 30 oak-log cells;
  `sha256:44549c6bb682aa6cd670cc5c8bb8dd614135e52abe73b581135f74b246745451`.
- Both report render version `cb1-bq-eight-v1`.

Substituting brown wool/planks only while capturing would misrepresent scan
materials. Reauthoring the references with those materials would change frozen
controls and digests. Lowering the materials cutoff or expected visual verdict
would weaken controls. The real fix belongs in the shared CB-1 material palette
or renderer, outside this card's evals/ops/evidence ownership, and must establish
new render/calibration identity before scores count. No such fix was applied.

## Executed verification

`node --test evals/build-quality/test/judge.test.mjs`: 29 tests passed, zero
failures/skips, Node v22.23.5, approximately 51 seconds. Includes exact recognition,
cutoff boundaries, calibration drift suppression, rejection of weakened manifests,
and same-cohort comparison controls. Direct probes above completed successfully.
These are offline contract checks, not evidence of live judge stability.

## Remaining blocker and suggested mechanism

Required: an owning-scope ruling/implementation for a separately versioned
recognition policy and shared CB-1 oak-log support (or an explicitly approved new
reference corpus), preserving negative controls and no-quality-on-invalid behavior.
The existing exact policy cannot accept the recorded descriptive guesses.
Run 26 also contains four ungraded Claude pairwise controls; material/recognition
repair alone does not prove provider availability or calibration validity.

Suggested mechanism: approve/freeze the revised measurement cohort, implement
its boundaries and deterministic render fixtures, then run one bounded live
calibration before any full nightly. This is a proposed path, not authorization
to alter the current policy, weaken controls, or retry unchanged calibration.
No paid top-up is requested; the prior subscription image route remains viable.
