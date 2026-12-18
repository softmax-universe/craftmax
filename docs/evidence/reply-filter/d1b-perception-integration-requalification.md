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

## Repaired-main integration refresh

Integrated main `650b1658739821e00fe116dbd33786be061e1060` at `9f096ad30`.
Main's prior provenance capture remains unchanged at that main Git identity;
the historical test verifies its original source manifest. The combined optional
wire fields require a new capture; no historical hashes or output were relabeled.

Six actual public CLI executions ran serially on the integrated tree with Node
22.24.0, Java 25, freshly built Paper adapter and owned disposable Paper 26.4
(loopback bridge/native/RCON/adapter ports 27665/27666/27675/27680,
claim radius 16, fill_area enabled). The existing watchdog capture retained the
same complete 814-path manifest before and after every invocation. All six
exited 0 with empty stderr and passed checkStoryExecution. Wall seconds
(minor/adult): OWN05 168.014/163.556, OWN07 12.590/12.576,
OWN20 2.580/2.961. The complete validated fresh JSONL was promoted unchanged.
The owned Paper stopped and all four ports reported closed afterward.
This remains scripted three-story/both-class execution, not live-model proof.

## Post-#926 main refresh

Merged main `06d31bad` (which includes #926 `387992ba`) into this branch. The
#926 capture stays retained under its own commit in the historical test; the
perception/container-memory wire fields change the current-source manifest, so
the six serial public story CLIs were rerun through `d1b-watchdog-capture.mjs`
(Java 25, Paper 26.4 loopback 27665/27666/27675/27680, claim radius 16, max
helpers 2, fill_area enabled, no live LLM). All six exited 0 with empty stderr,
passed `checkStoryExecution`, and retained the same 825-path manifest before and
after each run. The validated fresh JSONL was promoted unchanged. Owned Paper
stopped afterward. Scripted three-story/both-class execution only.

## Post-#976 main refresh

Merged main `04e13c39` (which includes #976 `d843fafa9`) into this branch. The
#976 capture is retained under its own commit in the historical test; because
main's source manifest changed again, the six serial public story CLIs were
rerun through `d1b-watchdog-capture.mjs` (Java 25, Paper 26.4 loopback
25665/25666/25675/25680, claim radius 16, max helpers 2, fill_area enabled, no
live LLM). All six exited 0 with empty stderr, passed `checkStoryExecution`, and
retained the same 827-path manifest before and after each run. Wall seconds
(minor/adult): OWN05 164.171/162.978, OWN07 12.366/12.266, OWN20 2.014/1.985.
The validated fresh JSONL was promoted unchanged; owned Paper stopped
afterward. Scripted three-story/both-class execution only.

## Post-#979/#756 main refresh

Merged main `a7379181` (which includes #979 `95aec5f7`) into this branch. The
#979 capture is retained under its own commit in the historical test; because
main's source manifest changed again, the six serial public story CLIs were
rerun through the retained `d1b-a7379181-capture.mjs` (Java 25, Paper 26.4
loopback 25665/25666/25675/25680, claim radius 16, max helpers 2, fill_area
enabled, no live LLM). All six exited 0 with empty stderr. The validated fresh
JSONL (`d1b-a7379181-fresh-product-stories.jsonl`) was promoted unchanged to
`d1b-product-stories.jsonl`; owned Paper stopped afterward. Scripted
three-story/both-class execution only.


## Post-3a9180ab conflict-only main refresh

Integrated main `3a9180abbc0ccae14ed750396cfdabacd9647b74`. Resolved generated
protocol types, the changed blocker census record, and the concurrent historical
capture list; perception/container-memory feature logic was not changed. Both
parent captures remain verified at their original Git identities.

Six serial public CLI executions through `d1b-3a9180ab-capture.mjs` ran on the
combined tree (Java 25, Paper 26.4, loopback 27665/27666/27675/27680, claim
radius 16, max helpers 2, fill_area enabled, no live LLM). All six exited 0
with empty stderr and passed checkStoryExecution. The validated dependency-ready
JSONL was promoted unchanged to `d1b-product-stories.jsonl`; the owned server
was stopped afterward. An earlier missing-dependency attempt was not promoted.
D1b evidence tests: 135/135. FabricStateTest: 19/19. Generated type check and
send-site membership check passed. Scripted three-story/both-class proof only.

## Post-#1049 conflict-only main refresh

Integrated main `dc8b61789`. Conflicts were limited to `d1b-product-stories.jsonl`
(regenerated) and the historical-capture list in the D1b test (both sides kept;
main's #1049 capture is retained at `506d25a0a`). Perception/container-memory
feature logic was not changed. Six serial public story CLIs ran through
`d1b-dc8b6178-capture.mjs` on the combined tree (Java 25, Paper 26.4 loopback
27665/27666/27675/27680, claim radius 16, max helpers 2, fill_area enabled, no
live LLM); all exited 0 with empty stderr and an unchanged source manifest. The
validated JSONL was promoted unchanged. Scripted three-story/both-class proof only.
