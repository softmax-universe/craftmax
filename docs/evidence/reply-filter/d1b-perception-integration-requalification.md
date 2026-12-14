# D1b perception integration requalification

PR #572 integrated main `7e503dfe` at `872d8dc5`. Its optional perception and
container-memory wire fields change `Codec.java`, generated driver types and
`mc.state.json`, all included in the current-source D1b manifest. Prior main
captures remain unchanged at `d405e1cc:docs/evidence/reply-filter/d1b-product-stories.jsonl`;
the historical regression verifies them against their original `dcf220bf` tree.
No old outputs or source hashes were relabeled as current.

Six actual serial public story CLIs ran through `d1b-watchdog-capture.mjs` on
this integrated executable tree with Node 24.24.0, a freshly built adapter,
and an owned disposable Paper 26.4 fixture on loopback (owner bridge 40665,
RCON 40675, adapter 40680, claim radius 16, maximum helpers 2,
`CRAFTMAX_FILL_AREA=true`). No live LLM was used.

All six exited 0 with empty stderr, passed `checkStoryExecution`, and retained
an unchanged complete 790-file source manifest before and after each invocation.
Wall seconds (minor / adult): US-OWN-05 166.188 / 163.857,
US-OWN-07 12.486 / 12.246, US-OWN-20 2.375 / 2.277.
The capture script reported six invocations and zero validation failures;
its complete fresh JSONL was promoted unchanged to `d1b-product-stories.jsonl`.
These are selected three-story/both-class scripted product captures, not full
product readiness, live-model accuracy, or launch qualification.
