# BQ-4 run 33: authorized broker path exercised

Required invariant: calibration must pass before candidate worlds; partial reports never become quality/baseline/Elo evidence. Frozen v3 corpus, v2 scoring policy, labels, synonyms, rubric and renderer are unchanged. PR #335 remains draft and nightly remains disabled.

## Route and execution

Followed David's 2026-12-12 04:07 card ruling: use auto-tier anthropic.inference and openai.inference on the operator host within $15, not wait for subscription reauth. Scopes and pending requests were inspected first. Keys were injected only into wrapped process environments/HTTP headers, never argv, files or logs. CI remains recorded-only.

The existing live-paper-host uses the default Sonnet 4.5 + GPT 5.1 panel. First full nightly invocation (`run33/`) exited 3 in calibration after one attempted Sonnet call. No physical fixture was provisioned. Hard ledger conservatively charged its unknown cost reservation $0.6225 and stopped admission. Exact-model discovery returned Anthropic 404 for claude-sonnet-4-5-20250929, OpenAI 200 for gpt-5.1. Anthropic list discovery returned 200 and includes claude-sonnet-5-5, not the retired default model.

Added opt-in `broker-paper-host.mjs`: Sonnet 5.5 + GPT 5.1, with the existing GPT 4.1 mini helper. This is a distinct comparison cohort, not an alteration of default/subscription history. Added metered Sonnet 5.5 price and full-context reservation: 1M input tokens at $2/MTok plus at most 1500 output at $10/MTok. Source: https://platform.claude.com/docs/en/models/sonnet-5-5/overview (provider documentation read before execution). No new send path or helper behavior was added; host delegates existing owned Paper mechanics. Reviewed census delta is limited to fixture-only broker-host import/four calls, and the live-judge model constants (same 33 calls, same sends).

Second full nightly invocation (`run33b/`) used cap $14.3775 to preserve a combined $15 envelope after the first unknown-call charge. It also exited 3 at calibration after one attempted Sonnet call. Its unknown reservation charge is $2.015, not known actual provider billing. Both reports show zero coverage, no candidate worlds, no baseline, no quality or Elo, regression not evaluated. The combined conservative reservation charges are $2.6375. No unchanged full-run retry followed.

## Inference funding diagnosis

A fixed minimal request (only `Reply OK`, no images/player data) returned HTTP 400 for claude-sonnet-5-5. A second minimal diagnostic classified the sanitized provider error as `invalid_request_error` / `credit-balance`; raw error bodies were not printed or retained. Independently repeated once on the operator hub via `ssh -F ~/.ssh/config hub-admin`, with its own auto-tier broker scope: same HTTP 400 credit-balance. Thus model-discovery 200 and key vending do not establish viable inference. The local and operator-host credentials were never compared/exported.

`probe-broker-r33.mjs` reproduces read-only exact-model availability. `probe-inference-r33.py` classifies the fixed minimal inference error without retaining raw error text. The normal runner still never reads provider error bodies (`live-judge.mjs` rejects status before JSON). No paid top-up, support request, account reauthorization or key delivery was requested/performed. Previously diagnosed subscription ineligibility is preserved in run32; this run did not retry that broken route.

The frozen `house` vs `cottage`/`small house` recognition mismatch remains a separate known calibration miss from run29. `calibration.mjs:36` and `judge-policy.mjs:30` correctly enforce it. No preserving source defect was found and no change was made to that contract.

## Verification

- Declared connector/driver/minds/evals dependencies installed; no lockfile changes. Node22 vs AIDE>=24 and existing npm moderate findings remain warnings.
- Prior recorded failing command reproduced after install: recognition/pool/live-judge tests 9/9 pass.
- New broker-host + live-judge transport tests: 8/8 pass, zero skips. Initial new test used invalid PNG bytes; repaired the test signature, not production validation.
- Villager unit tests: 11/11 pass; evaluator: 166/166 cases pass.
- Ops aide-scale: 42 pass, 4 existing opt-in skips, zero failures.
- Census initially rejected the explicit source changes; reviewed fixture-only import/model constants and refreshed only the resulting two-module snapshot delta. No reachability classification or send-site exemption changed.
- Doctor initially rejected the expanded worker note at 4042 tokens; compacted its owned BQ pointer into NIGHTLY.md.
- Final census: 50/50 pass, no skips. Full evals: 999 pass, 2 existing skips, zero failures (1001 tests, 442.6s). That invocation began before broker-host.test.mjs was written; the new tests are covered separately by the 8/8 targeted run.
- Doctor still found the compact pointer one token over budget (4001); restored the original BQ pointer, keeping the expanded instructions in NIGHTLY.md. Final doctor rerun is recorded in the card handoff. These checks do not claim exact-head CI approval or merge.

Full live acceptance is still unmet. The preserved HTML files are diagnostic reports, not the requested complete nightly publication.
