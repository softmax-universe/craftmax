---
status: shipped
priority: low
issue: 83
source: docs/roadmap.md (M8); docs/launch.md
created: 2026-12-04
---

# Write the on-call runbook and the incident process with the server operator

- **Tracking issue:** [#83](https://github.com/softmax-universe/craftmax/issues/83)
- **Milestone:** M8, server staging and launch ([roadmap](../roadmap.md))
- **Subsystem:** ops, partner_proposal
- **Depends on:** [metrics-and-alerts](metrics-and-alerts.md), [report-lookup](report-lookup.md)
- **Stories:** US-OPS-02, US-MOD-01 ([stories](../stories.md))
- **Tests it must make pass:** `T-OPS-drill` ([tests](../tests.md))

## Problem / Motivation

When the server operator flips the kill switch at 2 a.m. or helpers stop replying, both sides need to know who is told, what we check first and how players find out.

## Proposed Design

- A runbook per alert: what it means, first three checks, how to stop the bleeding, who to tell.
- The shared process, proposed in a standalone operator-facing document without internal names: contact path, what a kill-switch event triggers on our side, a status note. Existing integration.md remains unchanged pending agreement.
- A drill on the load rig for each scenario.

## What Not to Take / Non-Goals

- An SLA; deferred.

## Acceptance Criteria

- [x] Each alert in the metrics idea links to a runbook section.
- [x] `T-OPS-drill`: a kill-all drill is run and its notes committed. Reference-only two-helper movement load; not the joint the host server staging drill.
- [x] The operator-facing text passes the partner-boundary probe.

## Scope decision — 2026-12-06

David explicitly directed “Descope host-server boxes from #83” on card
`t_56af6ddf115e4279`. The shipped scope is the three acceptance boxes above:
runbooks, reference drill notes and partner-boundary validation. the host server contact/backup
agreement, staffed hours, acknowledgement/escalation/update cadence, private
moderation/report routing, communication ownership, kill/release/rollback authority,
authorized staging/test accounts and the joint rehearsal are removed from #83's
completion contract, not marked passed. The operator process remains an unagreed
proposal; no production acceptance, launch clearance or SLA is established.

Required invariant: reference evidence must never certify operator agreement or a production run.
Suggested mechanism for any future joint exercise: the routing sheet and rehearsal
sequence in the operator proposal and drill notes; those remain prerequisites to
an actual the host server exercise, not blockers for this reference-side deliverable.

## Evidence & Outcome

Builds on merged metrics #218 and report #248, not speculative interfaces.
[Internal runbook](../../ops/oncall/README.md) covers all nine generated alerts
(including exporter failure), three initial checks each, containment/escalation,
private report handling, fresh-state recovery and incident closure.
[Operator proposal](../oncall/operator-process.md) is explicitly unagreed; no SLA,
retention period, named contact, model/provider or production deployment is invented.
The three original acceptance boxes are retained. Implementation landed in #259
(`44c1b30b70544a8d4fab20cea411a70cb43eb2c3`); the owner-approved scope decision
above permits reference-side closeout without asserting partner agreement.

`node --test ops/oncall/docs.test.mjs` checks every generated alert's existing
metrics anchor and onward runbook link, all nine three-check/containment sections,
and the same forbidden-term boundary on the new operator text. The existing
`repopt doctor . --run-probes --quiz` still checks protected partner documents.
[Drill notes](../evidence/oncall/README.md) retain actual reference observations
and the still-unperformed the host server exercise prerequisites. #83 closes only the
reference-side scope; the historical measurements retain their original provenance.
