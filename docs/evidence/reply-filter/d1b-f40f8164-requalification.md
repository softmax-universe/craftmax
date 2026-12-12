# D1b f40f8164 requalification

Required invariant: six actual public CLI runs (US-OWN-05/07/20, minor/adult) against the exact current selected source, with complete manifest and unchanged verdicts. No source hashes were relabeled and no test assertion was relaxed.

The capture script d1b-f40f8164-capture.mjs executed each command against an owned loopback Paper 26.4 fixture built from f40f8164. Ports: owner 29765, native 29766, RCON 29775, adapter 29780. Claim radius 8, fill-area enabled, helper cap 2. Node 24 executed the public evals/stories/run.mjs CLI. All six child processes exited 0, emitted no stderr, and passed checkStoryExecution. The script checked all 790 selected source hashes before and after each invocation.

Measured seconds: OWN-05 minor 164.614, adult 164.168; OWN-07 minor 13.964, adult 12.664; OWN-20 minor 2.304, adult 2.655. The capture retained the original 300-second per-child bound. Paper and ViaProxy were stopped after capture.

Fresh raw output is retained in d1b-f40f8164-fresh-product-stories.jsonl and promoted byte-for-byte to d1b-product-stories.jsonl. The previous main canonical is retained as d1b-main-486b6edf-product-stories.jsonl, with historical identity 486b6edf. PR284's prior capture and its prior canonical remain separately retained against 5ca243a5 and 9e2ddf21. PR284 is reused instead of creating a duplicate repair.

Targeted exact-source test: 1 passed, zero failed/skipped, on 2026-12-12. Full historical tests and CI remain required before landing.
