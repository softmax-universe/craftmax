# Run80 incomplete checkpoint

Required invariant: no D2/full35 acceptance or landing is claimed. Raw CLI results and failures are retained, not promoted to canonical proof. Baseline is unchanged. Independent pool-llm review requested changes; telemetry recorded. Reviewer saw HEAD change from79f550ed to7070db6d (note-only), so review is not final-head approval.

PR86 was published at7070db6d and remains conflicting; required contexts absent and Proof skipped are not green. Main2ba7df3c removes obsolete product runtime and independently requalifies canonical D1b. Merge probe was aborted rather than choose incompatible evidence.

Initial driver2063 pass/0fail/1skip, adapter test+jar rc0, D1b75 pass, doctor161 pass. Reviewer later observed resource failures; targeted rerun18 pass/2fail includes pthread_create resource unavailable. Retained failures are not waived. Suggested next mechanism: resolve integration against main in isolated checkout, preserving both D1b histories, then run source-pinned qualification in resource-bounded environment. Do not blindly replay all suites.
