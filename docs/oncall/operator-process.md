# Proposed shared helper incident process

Proposal only: not agreed, deployed or a service-level commitment. The server
operator owns the server, adapter, rules, moderation, kill controls and release
permission. The helper service runs outside the server process. No new plugin,
monitoring vendor, model selection or report retention period is proposed here.
The reference-server rehearsal is not a run on the operator's staging server.

## Contact and acknowledgement

Before staging, both parties must fill and privately confirm this routing sheet:

| Role | Required agreement | Current state |
| --- | --- | --- |
| Server incident lead | Primary contact, staffed hours and backup route | Unassigned; operator confirmation required |
| Helper-service responder | Primary contact, staffed hours and backup route | Unassigned; service team confirmation required |
| Moderation/safeguarding lead | Restricted reporting route and access approver | Unassigned; operator confirmation required |
| Player communication owner | Who can publish and where | Unassigned; operator confirmation required |
| Release authority | Server incident lead plus service responder approval | Proposed, not agreed |

The detector opens one incident record and attempts the primary contact. Record
UTC send time and acknowledgement, not merely successful message submission. If
unacknowledged, use the agreed backup route; the retry/escalation interval must
be agreed before staging. No automatic page delivery or response time is promised.
Until the routing sheet is confirmed, there is no staffed on-call claim and no
launch clearance. In a safety emergency, the operator contains with its existing
controls without waiting for service acknowledgement.

## Incident classes

- Safety: suspected inappropriate minor contact, private-data exposure, outside-
  claim mutation, ineffective kill, or activity after kill. Stop affected helpers
  immediately; if scope is uncertain, use the operator's global kill. Notify the
  server incident lead, service responder and restricted moderation lead.
- Availability: widespread stuck/refused/slow helpers, lost connection or missing
  telemetry. Notify server and service leads; pause affected work and new rollout.
  Promote to safety if containment or world integrity is uncertain.
- Budget/configuration: unexpected billed usage or policy/recording failures.
  Notify the service responder and server lead when players are affected; stop
  affected admissions rather than weakening rules or changing models.

## What a kill event triggers

1. Operator records UTC time, server scope, reason and incident ID, applies its
   own kill control, and checks independent server/player evidence of halt.
2. Service responder suspends affected dispatch and new admissions, preserves
   private evidence, cancels pending work, and does not resend uncertain actions
   or automatically release a killed helper. Missing notifications are not proof
   of halt. A failed halt check is an active safety incident.
3. Both leads reconcile the expected helper roster, in-flight results, inventories
   and any confirmed world changes. Record unknown helpers/outcomes explicitly.
4. Player communication owner publishes a privacy-safe note. The server's usual
   moderation remains authoritative. Rejected text and minor identities never go
   into status notes, alerts or public issue threads.

## Reports and updates

Request an authorized lookup using helper ID and a half-open UTC millisecond
window of at most one hour, or an operator report ID mapped by the operator to
those fields. Use the separately issued report credential through the approved
private route, never in a URL, message or status note. Unauthorized lookups are
refused and audited; unavailable audit storage prevents evidence release.
Snapshots cover only the selected captured sessions. Missing records or unavailable
confirmed lines are unknown, not evidence that nothing happened. Do not reconstruct
hashed text or claim a requested line was delivered. Access and retention handling
must follow the operator's approved policy; this proposal sets no retention period.

Status note template (issued only by the agreed communication owner):

    Incident <ID>, <UTC time>: Helpers in <non-identifying scope> are paused.
    Impact: <verified symptom; unknowns labelled>. Containment: <verified action>.
    Investigation is ongoing. Next update: <agreed UTC time or explicit pending>.

Record each update time and the next update owner. If a time is missed, post a
correction rather than silently extending it. Never claim resolved from an alert
clearing alone. Do not announce a guessed cause, completion time or unverified
"no data loss"/"no impact" statement.

## Release and closure

Release requires recorded approval from the operator's incident lead and the
service responder, plus moderation approval for safety incidents. Correct the
cause, verify kill/policy/credential fences, reconcile uncertain world/item state,
and test a separately authorized small cohort with fresh observed state and fresh
action IDs. Preserve individual kill latches. Release is not permission to resume
old jobs. Stop again if verification fails; do not weaken moderation, claim or
minor rules. The operator alone applies its server-side release control.

Close only after the agreed observation window, expected helper reconciliation,
player update and evidence review. Record impact, UTC timeline, detection,
containment, confirmed cause (or unknown), approvals, verification, remaining risks
and follow-up owners. Agree the review date; this text defines no SLA.

## Required joint staging rehearsal

Agree contacts/backup and update cadence, test accounts, safe isolated staging
scope, kill/release controls and rollback authority before scheduling. Exercise
alert -> acknowledgement -> active-work kill -> independently verified halt ->
private report -> status update -> explicitly approved release -> fresh work.
Include a missing acknowledgement and an unknown outcome. Record commands used
on that server, measured results, approvals and gaps. Do not run reference commands
on the operator's server or install the reference adapter there. Joint agreement
and this rehearsal remain pending.
