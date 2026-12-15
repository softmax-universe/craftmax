# BQ-4 run 32: subscription routing and recognition diagnosis

Required invariant: invalid calibration admits no candidate work or quality result. Nightly stays disabled and PR #335 stays draft. No frozen fixture, label, synonym, policy, renderer, prompt or panel identity was changed. This run made zero inference calls: it used read-only discovery/health and existing logs, not another lucky calibration retry.

## Subscription route root cause

The deployed hub service is `hermes-llm`, not the retired pool wrapper. The checked-in service manifest is `hosts/hermes-hub/pool-llm/README.md` in the operator's hermes-state repo. `systemctl` on the hub confirms the process runs `/home/ubuntu/code/hermes-llm/.venv/bin/hermes-llm serve`, bound to private port 8765, importing the hub's existing auth store. The running checkout is clean at `b40e474873b70ef4881838a5fe1a4296467a4136`, repository `softmax-universe/daveey-hermes-llm`.

Authenticated GET `/v1/models` and `/v1/accounts/health` at 01:49 UTC produced `route-health-r32.json`; `collect-route-r32.py` reproduces these read-only calls and deliberately excludes account IDs, labels, credentials and chat payloads. All 10 Anthropic accounts are subscription-funded and `needs_reauth`; none is paused or on an active model cooldown. Nine even have positive cached quota headroom. Thus this is an authentication eligibility failure, not evidence that dollars, quota reset, a different spelling of Sonnet, or paid billing will repair it.

Deployed-source explanation (same SHA inspected locally):

- `src/hermes_llm/app.py:315-321` advertises models only for active providers. No active Anthropic provider means no Claude discovery entry.
- `src/hermes_llm/router.py:285-308,334-355` infers explicit Claude models as Anthropic and filters candidates via account eligibility; the existing configuration does not authorize cross-provider substitution.
- `src/hermes_llm/models.py:253-274` retains `needs_reauth` and denies that account before model admission.
- `src/hermes_llm/vault.py:449-464,475-505` uses the existing single-flight refresh path. Hub journal inspection since service start found six `OAuth refresh after 401 failed` messages, all HTTP 400 `invalid_grant`, description `Refresh token not found or invalid`. Account identifiers are intentionally omitted here. `upstream.py:387-388` is that diagnostic's writer.
- `src/hermes_llm/vault.py:816-819` deliberately skips already-imported credentials. Restarting or rerunning import does not replace invalid vault credentials. A metadata-only inspection of the source auth store found 10 OAuth entries, zero nonempty refresh tokens, and expired access-token deadlines. No credentials were printed or copied.

The CraftMax wrapper (`evals/build-quality/pool-paper-host.mjs:5,8,23`) points to the approved subscription endpoint and requests the exact frozen panel models. Its mocked native-image/binding transport test passes. The separate GPT Responses path is intentional because the old Chat-to-Codex translation stringifies image content. No local payload adjustment can make an account in `needs_reauth` eligible. No viable authorized Sonnet subscription route was found; Gemini or a second GPT is not a substitute for this frozen panel. No paid-key or top-up request, account resume, credential overwrite, token copying, support request, service restart or external auth flow was attempted.

Suggested mechanism, not an invariant: the existing credential/service owner restores at least one Anthropic subscription account through its supported authorization flow, then verifies exact-model native-image inference before BQ calibration. A health/status reset alone is not proof of restored access. This is an operator authentication step outside the owned CraftMax paths.

## Frozen front-only recognition

The mismatch is semantic, not malformed output or lost image transport. `judge.mjs:34` asks blind concise common nouns without a target vocabulary. The frozen prompt accepts `cottage` and `small house`; the run29 GPT reply `house` is valid JSON and schema-valid but is neither. `judge-policy.mjs:30` implements the frozen exact-trim-casefold matching; `calibration.mjs:36` correctly rejects this reply. Broadening `house`, retrying a valid nonmatch, changing the recognition prompt or suppressing this control would alter the measurement contract after seeing outcomes. No such adjustment was made. A valid calibration cannot be assembled by mixing prior diagnostic replies.

Added `test/recognition-contract.test.mjs` to pin both sides (house false; cottage and casefolded small house true) and demonstrate that schema-valid house performs one call, remains graded, and is not retried as malformed. This is offline regression evidence, not a new judge qualification. Remaining controls cannot be graded while Sonnet is ineligible. Restoring auth alone does not resolve this independent frozen recognition mismatch; any change requires owning-scope prospective cohort authorization, never retroactive passing scores.

## Verification

- Initial combined targeted run: new recognition tests 2/2 pass; pool-host import failed because this fresh checkout lacked `ws`.
- Installed declared connector, driver, minds and evals dependencies; no lockfile/source edits. npm warned about Node 22 vs the AIDE package's Node >=24 declaration and existing moderate audit findings; no automatic dependency updates were made.
- Repeated combined targeted run: 3/3 pass, zero skips or failures.
- `node --test evals/build-quality/test/judge.test.mjs evals/build-quality/test/recognition-contract.test.mjs evals/build-quality/test/pool-host.test.mjs`: 32/32 pass, zero failures/skips; 48.7 seconds.
- `repopt doctor . --run-probes --quiz`: PASS, 161 checks. No full eval-suite re-run or exact-head CI/merge is claimed by these targeted checks.

Full nightly acceptance remains unmet. No candidate world was provisioned, no quality/baseline/Elo was published, and no frozen failure was waived.
