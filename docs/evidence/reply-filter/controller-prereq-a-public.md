# Prerequisite A: fresh public-repository acceptance

Part of #71. This is a partial prerequisite slice, not full-readiness or a
moderator-rate result. The recreated public repository is ID 1485699517; source
base is 380fb140c9a8d6c5f3ee3bbe982f48ab8dd65927 (see the machine artifact for the
actual checkout revision). Aurora ruling 43129 superseded historical landing
custody and required fresh review/CI/merge in this repository. No historical
approval is used for this acceptance. The historical issue number is absent in
the recreated repository; this evidence does not close or create any issue.

## Product paths and fresh story commands

All nine controller families are present in the imported source:

- `driver/src/mind-hosts.mjs`: direct mine (plus haul/build/move-block).
- `driver/src/instruction-host.mjs`: program and owner-wide limits.
- `driver/src/small-jobs-host.mjs`: follow, collect, come and wait.
- `driver/src/guard-host.mjs`: guard.
- `driver/src/team-host.mjs`: team.

They are product AgentSession controllers with private reducer/receipt state,
reviewed semantic text and mandatory Connector/OwnerTextGate delivery. Typed
setup is not universal natural-language grounding. Synthetic socket tests remain
separate from actual Paper stories.

`controller-prereq-a-public-stories.json` retains all 52 fresh invocations:

    node evals/stories/run.mjs --id <ID> --data-class minor
    node evals/stories/run.mjs --id <ID> --data-class adult

Requested IDs: OWN02/03/04/05/06/07/09/11/12/14/15/19/22, MIN01–05,
NBR02/03/04, OWN08 and VIL01–04 (all with `US-` and hyphenated numeric suffix).
Both classes passed for OWN02/03/04/06/09/12/14, NBR02/03, OWN08 and VIL01–04:
28 invocations, exit 0, each with zero skipped and actual wire/owner/server
checks. Twelve IDs remain manual: 24 invocations, exit 2, each explicitly skipped,
not passed. No invocation failed. Registered EXIT cleanup stopped the owned
isolated Paper fixture after completion. No model/provider selection or recording
regeneration was performed.

Exact remaining IDs/reasons remain in `controller-prereq-a-remaining.md`:
OWN05 launch threshold; OWN07 inventory delivery; OWN11 wall grounding; OWN15
bounded replan/triage; OWN19 adapter-owned offline interaction; OWN22 durable
aliases/later-session haul; MIN01 full positive/minor-limit corpus; MIN02 full
personal/off-topic corpus; MIN03 full red-team product dispatch; MIN04 full
obedient jailbreak product corpus; MIN05 actual moderation-drop/physical work/
restart; NBR04 live hostile observations and grounding/replan.

The story map keeps these deferrals and all `measurementStatus: not-run` values.
US-MOD-04, US-MOD-05 and US-SRV-01 remain `needs-host-server` (needs-CK).
The evidence regression checks every requested ID/class and rejects missing,
duplicate, mislabelled or promoted rows. It validates retained evidence, not a
replacement for executing stories.

## Additional completed checks

- `node --test driver/test/mind-hosts.test.mjs`: 8 pass, zero fail/skip.
- `node --test driver/test/product-hosts.test.mjs`: 92 pass, zero fail/skip;
  real loopback receiver with synthetic receipts, not moderator rates.
- `node --test --test-concurrency=1 driver/test/*.test.mjs`: 1413 pass,
  zero fail, one existing opt-in village Paper skip.
- Offline-guarded owner-text/owner-reply/reply-filter/replies tests: 45 pass,
  zero fail/skip, including real SIGKILL custody checks.
- `npm --prefix sdk/js test`: 9 pass, zero fail/skip.
- `npm --prefix connector test`: 196 pass, zero fail, one upstream-harness skip.
- `npm --prefix driver run typecheck`: exit 0.
- `node --test driver/test/send-site-census.test.mjs`: 28 pass, zero fail/skip
  before the evidence-only test addition; no runtime or snapshot changed.
- `repopt doctor . --run-probes --quiz`: 102 checks pass before evidence refresh.
- `CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs`: four pass,
  zero fail/skip on a separate owned isolated server with registered cleanup.
  Narrow minor job: 15 sends, four progress checks, injected drop branch, job
  complete; this injection is not actual moderator rejection. Per class surface
  probe: one menu/two fields, one withheld menu, one villager action. Per class
  product-pack probe: two villager actions, one cache model call, two primary
  hints, one optional role line. These bounded probes do not measure full rates.

No runtime, adapter, server moderation, protected partner documents, workflow
triggers or recorded model responses are changed by this refresh.
