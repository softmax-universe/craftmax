# BQ-2 vision judge port

Gate (offline; also included in `npm --prefix evals test`):

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/build-quality/test/judge.test.mjs

Required invariants

- `scoring-policy.json` v3 (blind-common-nouns-v2) and `rubric.json` v1 are frozen inputs. Prompt set 1.1 and calibration corpus v4 prospectively revise cottage vocabulary and the rotated control; supported authored scan materials stay unchanged. See `docs/evidence/aide-scale/bq4-live-20261212/cohort-v4.md`. Six rubric
  dimensions each require an inclusive median >=3. Recognition is exact,
  trimmed, case-insensitive label/synonym matching, with up to three guesses;
  both judges must recognize a closed-label target. A disagreement fails,
  not an omitted sample. Open-ended prompts skip recognition, never the rubric.
  Every BQ-1 hard check must pass. Samples aggregate by median; a case passes
  only if every scheduled sample passes. Threshold changes start a new cohort.
- `judgeCase` takes BQ-1 `captureScan` images and `checkCapture` results, never
  a preview/design file. BQ-3 owns proof that these came from the same final
  quiescent world capture. It validates the exact frozen case and helper/critic
  inventory before any provider call. Empty helper inventory, duplicate judges,
  Gemini/Google judges and any helper/critic/panel model collision are ungraded.
  Default panel: Claude Sonnet primary and GPT second, exact IDs in
  `judge-policy.mjs`. Pluggable panels still require >=2 distinct model IDs.
- Recognition is a separate context-free call containing only the image and
  blind instruction/output contract. Rubric/pairwise add the owner's request
  and frozen rubric. Local case IDs, labels, synonyms, receipts, helper/critic
  IDs, scan geometry, player identity and chat never enter the provider request.
  The binding contains ordered PNG digests, request digest (null when blind),
  rubric version/content digest, scoring-policy digest and exact judge model ID.
  All returned fields are strictly validated and binding equality is mandatory.
- `askJudge` retries malformed JSON/schema/binding once; two failures are
  ungraded. Provider failure is ungraded without leaking error text. A timeout
  (30s default, 120s maximum) also bounds uncooperative ports, aborts the signal,
  and discards late output. No model reply can execute Minecraft work.
- Pairwise requests use both image orders for each judge, randomizing which is
  first. Results are normalized back to candidate-win=1, loss=0, tie=.5, then
  median across orders/judges. Each row's `baselineIdentity` names `runId`,
  `runContentDigest` (the exact selected baseline report's `contentDigest`, a
  `sha256:` digest), `caseId`, `cohort`, `imageDigest` and `complete: true`.
  The image must be the selected opponent capture for that scheduled case/sample.
  All rows in a pairwise report must use the same complete opponent run/content.
  Missing/mismatched identity suppresses Elo, not independent rubric quality.
  Elo initializes at 1000, K=32,
  logistic scale=400, symmetric updates; sample updates have equal weight within
  case, case aggregates have equal weight. No implicit baseline selection.
- `summarize` takes the full scheduled inventory; errors/ungraded/missing rows
  are counted, never passes or a smaller denominator. Partial/stopped runs are
  diagnostic, have no aggregate quality/Elo and cannot become baselines.
  Quality-only complete runs can seed a first baseline but cannot support a
  regression comparison. Reports retain candidate image digests and per-sample
  opponent bindings in `samples`, covered by `contentDigest`; report-level
  `baselineIdentity` projects the common opponent run/content (or is null).
  `compareRuns` requires complete same-cohort and identical scheduled inventory,
  a common opponent run/content across both reports, and identical opponent PNG
  bindings per scheduled sample. Comparing independently initialized Elo against
  different opponents is not meaningful. An aggregate Elo drop strictly greater
  than 30 alerts. Cohorts hash full
  prompt set, hard policy, rubric, scoring policy and panel/model identities.
- `calibrate` grades the fixed scans first. The manifest pins scans, image
  digests, frozen policies and expected outcomes per layer. All five categories
  have positives; negatives include cuboid, noise, pig-as-cow, recognizable
  half-build, front-only cottage and a rotated/top-only cottage. Hard-check
  assertions are separate from judge drift. A correct expected hard failure is
  not drift. Recognition/visual expectation violations or any wrong ordered
  comparison invalidate calibration. Missing provider replies invalidate without
  claiming drift. `judgeRun` makes no candidate calls after invalid calibration.

Recorded evidence versus live evidence

`calibration/judge-replies.json` is an authored scripted reply tape, explicitly
not observed provider responses, live judge stability evidence or Paper proof.
It exercises the same private request/binding/validation/scoring port as an
external judge. Recordings key the complete projected request, including image
bytes and exact model ID. Tests never refresh recordings or fixture hashes.
`calibration/generate-judge.mjs` is an explicit authoring tool for deliberate
versioned corpus edits only; never run it to conceal render or judge drift.

Port contract and BQ-4 handoff

A port implements `complete(request, {signal}) -> reply` (object or JSON text).
It must honor the exact `request.modelId` / `provider`, use independent fresh
contexts, translate `images` (`mimeType`, base64 `data`) into vision inputs, and
send `prompt` and the binding/output contract only. `recordedJudgePort` is the
shipped offline implementation. No live inference, provider SDK, credential
lookup or provider choice is performed automatically by BQ-2.

BQ-4 owns live Claude/GPT transport, broker-only credentials, existing
`minds/model-port/USAGE.md` accounting before JSON parsing (including invalid
replies), hard dollar reservations/cap and per-call timeout. Do not use
`connector/model-stream.mjs` as an unmodified vision adapter: its text stream
currently drops images. Do not reuse CB-4's prompt: it includes design geometry.
Live calibration must call the real external port, never the scripted tape.
Only rendered images, request and rubric may leave the host. CI remains offline.
