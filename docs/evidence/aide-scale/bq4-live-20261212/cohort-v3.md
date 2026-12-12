# Approved BQ-4 revised calibration cohort

Authorization: card t_51476c608ab84612 human answer `revise_cohort`, 2026-12-12: approved revision of the BQ-4 calibration fixture cohort.

Frozen before live qualification:

- Calibration corpus/manifests v3.0.0. Hand-authored reference cottage posts, tree wood and cozy chair feet use brown wool instead of unsupported oak log. Geometry is unchanged. Derived deterministic negative controls retain the same transformations and expected outcomes. This changes actual authored scans/receipts, never substitutes blocks in captured world images. The shared CB-1 renderer is unchanged.
- Scoring policy v2.0.0 adds blind-common-nouns-v2 protocol identity. The generic blind question asks for common object/category nouns without material/colour/size/style adjectives. It supplies no target labels, synonyms, vocabulary, request or transcript. Exact trim/casefold matching, unanimity, three guesses maximum and all six >=3 rubric cutoffs remain unchanged. No observed synonyms were appended.
- Prompt set, hard policy, rubric, Elo, regression threshold and negative expected outcomes remain unchanged. Offline authored judge replies are regenerated only to bind the new images/protocol, not claimed as observed live replies.
- Corpus and policy hashes start a new comparison cohort. Prior invalid runs stay invalid. No cross-cohort baseline/Elo comparison is permitted.

Required invariant: calibration must be valid before any candidate world or quality result; all scheduled cases remain in coverage. No weakening after observing candidate scores.

Verification before live qualification: 70/70 capture, judge and cohort tests pass, zero failures/skips (Node 22.23.5).
