# Colympics catalog (catalog slice of #130)

Run `node evals/colympics/run.mjs --list` from any directory using the script's
absolute path. Exactly 12 source events are listed with a 600-second episode
limit. Briefs, families and five earning descriptions are ported verbatim from
the revision recorded in `events.json`; the limit comes from upstream `Match.LIMIT`.
Earning descriptions are design metadata, not scores or an implemented grader.

All 12 events are currently deferred. There is no event runner in this slice,
no reference-fixture completion claim and no offline or physical score claim.
`--list` is the only supported invocation: execution, server, model, seed and
output arguments fail before any work. No server, credentials or model is used.
Paired reset evidence (#130's other slice / PR516), village plots and arena
grades (PR515) are separate work and do not establish event readiness here.

Required invariant: runnable means a code-owned event executor, independent
RCON grader, versioned starting-world snapshot/reset implementation, qualified
event-specific capabilities and every required body act exist. Act schema
membership alone proves only vocabulary, not implementation or body support.
`catalog.mjs` rejects unknown acts, dangling prerequisite references, duplicate
or unknown events and malformed definitions. Missing future mechanics such as
jumping and boat steering are explicit capability prerequisites, not invented
`mc.*` acts. `requiredActs` names the minimum intended CraftMax wire vocabulary;
capabilities identify the additional event semantics that vocabulary cannot prove.

Suggested mechanism for future ports: replace the named prerequisite's missing
reason with an actual code-owned binding in `implementations.mjs`, preserve its
catalog reference, qualify its body `supportedActs` Set, and add event-specific
executor/grader/reset/capability acceptance tests. Do not turn JSON flags, a
placeholder function or an unrelated arena grader into readiness evidence.
The empty shipped binding registry intentionally yields no runnable events.

Test: `node --test evals/test/colympics-catalog.test.mjs`.
