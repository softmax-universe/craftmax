# BQ-4 run 34: refreshed subscription route, frozen calibration verdict

Required invariant: calibration must pass before candidate worlds; invalid/partial runs never provide quality, baseline, Elo or promotion evidence. No frozen case, synonym, control expectation, rubric, score threshold or panel ID changed in this run.

## Live execution

David's refreshed-subscription instruction was exercised using `pool-paper-host.mjs` from source commit `7782f23962901c27228f4b2894ef851ec32b6d0f`, not the zero-balance metered broker keys. The injected pool credential stayed in process environment and HTTP headers; it was not copied to files, argv or CI. Read-only discovery advertised the exact panel. Account health showed ten active/healthy Anthropic accounts, all subscription-funded.

    CRAFTMAX_BQ_HOST_MODULE="$PWD/evals/build-quality/pool-paper-host.mjs" \
    CRAFTMAX_BQ_STATE="$PWD/.craftmax/bq34-state" \
    node evals/build-quality/nightly.mjs --cap-usd 15 \
      --run-id bq4-subscription-r34 \
      --out-dir docs/evidence/aide-scale/bq4-live-20261212/run34

The run completed all eleven calibration controls and exited 3. Both providers performed real native-image inference: 66 calls logged successful usage, 462582 prompt tokens and 32289 completion tokens, $0 incremental subscription USD, no unknown-cost calls, cap $15, not spend-stopped. Panel: `claude-sonnet-5-5`, `gpt-6.1-sol`; candidate helper identity: `gpt-6-luna` (not called, because calibration failed). Cohort: `sha256:3af2407976edd73ec2704e932bb4d607e98bfaeb1d115cf6872c061e9d02e650`.

Published diagnostic files: [HTML report](run34/report.html), [summary](run34/summary.json), [full calibration verdicts and reasons](run34/calibration.json), [alert](run34/alert.json). These contain no credentials or player/server identity. The report has no candidate sheets because no candidate world was admitted.

## Calibration failure is not an authentication failure

`calibration.mjs:36-43` evaluates frozen recognition, visual and pairwise outcomes independently. `judge.mjs:52-62` retries malformed replies once, not valid semantic mismatches. The frozen manifest expects recognition=true for reference-cottage, front-only and top-only (`calibration/judge-manifest.json:48,216,237`).

- Reference cottage: Sonnet guesses house/cottage/cabin; GPT guesses only house. Frozen exact-match vocabulary is cottage/small house, so GPT's schema-valid reply fails recognition.
- Front-only: Sonnet guesses house/cottage/hut; GPT guesses only house. The same frozen recognition mismatch applies. Both judges correctly prefer the complete cottage in both pairwise orders; the negative visual verdict is correct.
- Top-only rotated cottage: Sonnet guesses window/theater/cabinet; GPT guesses head/mask/puppet. Both miss the frozen required cottage recognition. Both correctly prefer the upright cottage in both orders and fail the rotated build visually.
- Noise: Sonnet's recognition reply fails schema validation after its one allowed retry (`recognitionReason: invalid-reply`), making this control ungraded. GPT grades it negative and prefers the positive cow in both orders. Raw rejected text is not retained, so no particular malformed payload shape is asserted.
- Other seven controls meet all frozen expectations, including correct recognition of the half-built cow with negative visual/hard verdict and both-order loss to its positive.
- All eleven deterministic control assertions match (`hardDrift:false`). Overall `judgeDrift:true`, `ungraded:true`, `valid:false`.

The scheduled denominator remains 90: 30 prompts × 3 samples. Graded 0, ungraded 90, coverage 0, no candidate worlds, null quality/pass rate/Elo, no baseline seeded, alert not-evaluated. This is not full nightly acceptance and cannot support merging PR #335 as delivered. The nightly remains disabled and PR remains draft.

## Scope and next decision

Authentication restoration is proven by actual inference; no paid top-up, support request or further authentication repair is needed. Repeating unchanged calibration until lucky would not repair the frozen measurement. Broadening synonyms, changing rotated-control expectations or prompting to a target vocabulary after these observations would change the measurement contract. Any prospective calibration/prompt policy revision needs owning-scope authorization, a new comparison cohort and independent boundary fixtures, not retroactive passing scores. No such revision or repeated live attempt was performed.

Suggested mechanism: the calibration owner reviews whether the prospective recognition contract should distinguish narrow cottage-vs-house naming from category recognition, and whether the rotated control must be recognized or merely lose its frozen visual/quality comparisons. Retain all current failures as historical diagnostics either way. Required invariant: never waive or relabel run34 as qualified.

## Verification

- Declared connector/driver/minds/evals dependencies installed; existing npm engine/audit warnings were not fixed by unrelated dependency changes.
- Java 21 downloaded by the repository launcher; `adapter/gradlew --no-daemon jar` passed. No Paper candidate worlds started.
- Pool/recognition targeted tests: 3/3 pass, zero skips.
- Doctor initially lacked origin/main in fresh single-branch clone; after fetching it, `repopt doctor . --run-probes --quiz`: PASS161.
- Villager tests: 11/11; runner: 166/166. Ops: 42 pass, 4 skip, no failures.
- First full eval run failed (989 pass, 12 fail, 2 skip) because the fresh clone lacked archived historical Git objects used by D1b evidence checks. A second run after fetching six objects reached 996 pass, 5 fail, 2 skip; all five remaining failures named additional absent archived Git objects. Fetched those five too and ran the full suite again, without source/recording edits.
- An initial separate nightly-test command exceeded its enclosing 120-second terminal limit. It is not counted as passing; rerun uses a tracked background process.
- Final full `npm --prefix evals test`: 1001 pass, 2 skip, 0 fail (1003 tests, 525268ms). Separate nightly/live-judge rerun: 15/15 pass, no skips (267013ms). Final doctor: PASS161; `git diff --check` passes. No exact-head hosted CI approval or merge is claimed.
