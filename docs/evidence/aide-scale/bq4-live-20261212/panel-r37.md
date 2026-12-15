# Prospective replacement panel, run37

Authorization: David's `Answer: panel` on card t_51476c608ab84612 (2026-12-12). One new capped subscription run is permitted, with replacement Sonnet/GPT identities and all current scoring/control expectations retained. Run34/run36 remain unchanged.

Frozen before inference:

- Primary `claude-sonnet-5` (Anthropic); second `gpt-6-astra` (OpenAI).
- Helper `gpt-6-luna`, no critic: disjoint from both judges. No helper changes.
- Cohort `sha256:d8b7d6e42db400ca79ac7e7684ee47353f6d8e3bfb4693d8d9b0f71352f3cdaa`.
- Prompt1.1/policy3/rubric1/corpus4, scans, labels, cutoffs, transport, retries and expectations unchanged. No authored tape regeneration required: live panel is independent of default-panel offline tapes.
- Fresh isolated state; cap $15; exactly one live nightly invocation. Calibration first; failure remains diagnostic and starts no worlds. No cross-cohort scores or historical baseline reuse.

Read-only discovery: subscription `/v1/models` advertises GPT astra and Sonnet5.5 (only the default models are enumerated). Router source permits explicit provider model IDs. Anthropic `/v1/models` independently advertises `claude-sonnet-5`; `has_more:false`. Subscription `/v1/router/explain` admits exact `claude-sonnet-5` through anthropic and `gpt-6-astra` through openai-codex; eligible subscription accounts exist. Discovery/admission is not successful inference proof; the single live invocation must establish that or fail honestly. No paid inference or top-up requested.

Pre-inference targeted tests: panel/cohort/native-image/schema boundary suites 6/6 pass. Test pins the previous cohort hash, confirms a different replacement cohort and rejects collisions with either new judge.
