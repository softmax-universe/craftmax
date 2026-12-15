# Authorized v6 live run: interrupted, not a quality result

The owner authorized one capped prospective v6 acceptance invocation. It used the frozen source commit `7015185143e2aa87b35e04fd15db3295c5799eb1`, run ID `bq4-subscription-r73`, $15 cap, Sonnet5/GPT6-astra panel and disjoint GPT6-luna helper. The initial missing-connector dependency was repaired before provisioning or inference; the ensuing invocation made real subscription calls.

Observed on recovery in worker run 74:

- The private usage ledger contains 54 completed judge calls: 29 Claude Sonnet 5 and 25 GPT6-astra. Last timestamp: `2026-12-15T01:28:25.530Z`. Incremental subscription USD is 0; this does not mean no model work occurred.
- The recovery journal retains all 90 scheduled samples and zero completed samples. Calibration has no final verdict. The journal's last checkpoint says `running`; that is stale process state, not liveness or success.
- There is no final calibration.json, summary.json, report.html, history entry or baseline. The empty public sheets directory contains no candidate captures. Quality and Elo remain null. No calibration outcome may be inferred from partial judge calls.
- The host journal records SIGTERM to the previous worker slot at `2026-12-15T01:28:25Z` and exit/accounting of the separately named `bq4-r73.scope` at `01:28:28Z`. The scope and nightly process are absent on recovery. Thus the separate scope did not provide the claimed worker-teardown survival. Persistent state survived; inference did not. The exact termination mechanism beyond that observed timing is not established.

Private evidence remains under `/home/ubuntu/bq4-r73` (source, state, report directory, temporary fixture files and nightly.log). It is intentionally not committed: journals may contain server/world details. No raw provider replies, credentials or player data are published here.

Required invariant: preserve the interrupted record, do not treat it as a completed nightly, do not reuse its run ID, rescore it or automatically retry inference. No scoring thresholds, corpus, panel or renderer were changed in run 74. Acceptance remains unmet and PR #335 must not land on this evidence. Another invocation requires owner authorization under the existing one-run ruling. Before an authorized rerun, verify a supported launch path actually survives worker release; a distinct scope name alone is not that proof.
