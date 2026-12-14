# BQ prospective cohort v5

Authorization: card t_5147...4612 human answer `authorize_contract_change` (2026-12-14), following review-r39 Proposal A. Prospective only; run34/36/37 and their invalid verdicts are unchanged.

Change: calibration corpus/manifest 5.0.0 sets `recognition: null` (unscored) for `judge-half-built`. The spec says incomplete models *may* be recognized; the control still must fail hard/completeness checks, fail visual cutoffs and lose both pairwise orders to the matching positive (all unchanged). `judge-front-only` keeps `recognition: true` as the spec's recognized-incomplete example.

Unchanged: prompt set 1.1.0, scoring policy 3.0.0, rubric 1.0.0, scan/image bytes, panel (claude-sonnet-5 / gpt-6-astra, helper gpt-6-luna), one schema retry, all cutoffs. New corpus digest creates a new comparison cohort; no cross-cohort comparison or baseline reuse.
Offline: judge/cohort/diagnostics/calibration-cohort suites pass (47/47 after test updates).
