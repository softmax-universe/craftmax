# Recorded-hour first-reply remediation: bounded Paper smoke

This is NOT a completed hour or a replacement for `verify-hour.mjs` acceptance.
Capture owner must run a fresh durable detached 3,600-second capture after this fix;
ship owner retains gates, independent review, CI, PR and squash ownership.

## Diagnosis and required invariant

The failed actual Paper capture at `e1bf2cbac86b481ffc1a3220ed64c4e5bd469b12`
(`../20261205-41d-durable/`) returned local `text_suppressed` before its first
recorded reply. `hour.mjs` omitted the newly mandatory host `textSafety` options.
Its old three prose lines also were not in the current `answerApproved` vocabulary
and would be redirected, not shown verbatim, even with valid host context.
This was fixture/contract incompatibility, not an infrastructure cutoff.
That failed evidence is preserved unchanged.

Required invariant: deliberately authored recorded replies pass the unchanged
production Connector/OwnerTextGate with legitimate owner/config authority and are
shown to that owner as intended. No raw/template privilege, relaxed filter,
regenerated model output, provider/model choice, clock acceleration or uncertainty
retry is introduced.

The fixture now supplies a private world-wide owner ledger and binds permission to
its expected body/owner, current authenticated announcement's class/online status,
route server/generation, and the real owner's live protocol client. Permission to
reply is explicit fixture configuration, not supplied by action args. The two
recorded lines are the two pre-existing reviewed answer lines from
`minds/reply-filter/rules.json`; this is a fixture corpus correction, not a claim
about model quality. Production `connector/index.mjs`, the filter/rules and the
full-hour verifier are unchanged. The synthetic verifier control now reads the
current corpus rather than hardcoding an obsolete line; no assertion was relaxed.

## Suggested mechanism and observed result

Source: `20e6043d380a0b002bb9ffc119cf372d01ec7521`, clean tracked checkout.
Command: `CRAFTMAX_HOUR_SMOKE_OUT=OUT npm --prefix connector run paper:hour-smoke`.
This separate bounded script uses the exact shared `recordedHourConnector`
configuration as the full hour; it cannot select a shortened hour duration.

Real disposable Paper, isolated ports 29765/29775/29785. The fixture driver is
closed before the production Connector starts. Operator setup sets the owner to
minor; current authenticated `body.appeared` confirms that class and identity.
First adapter reply returned `shown` at 2026-12-05T10:51:23.053Z; the independent
owner-client message was confirmed at 10:51:23.105Z. Both recorded lines were
shown unchanged. A separate unsafe input was redirected to the reviewed answer,
never echoed to the owner or sent as unsafe text to Paper. All three actions have
one matching authoritative audit row and real adapter receipt, with zero
`rate_limited`. The capture exited 0 and stopped only its own Paper instance.

Raw counts: 31 event rows, 3 authoritative action rows, 2 recorded replies,
1 unsafe redirect, 3 independently confirmed owner messages. These are smoke
counts, not sustained traffic or full-hour evidence. `manifest.json` pins raw file,
source and executed adapter JAR hashes. No token or RCON-secret file is included.

## Checks

- `npm --prefix connector test`: 100 passed, 0 failed/skipped.
- Five added hour-configuration regressions use actual production Connector/gate
  over real sockets with explicitly synthetic endpoint receipts: unchanged corpus
  across two cycles, wrong owner, offline owner, unsafe/obsolete prose redirect,
  and moderation-drop custody. Existing missing-context, uncertainty, reentrant
  revocation, menu and villager negative controls remain intact.
- `repopt doctor . --run-probes --quiz`: 97 checks passed.
- Worker-note estimate: 3,756 tokens using `(len(text)+3)//4`, under 4,000.
- Adapter `./gradlew --no-daemon jar`: successful before physical capture.
- `connector-tests-initial-stale-fixture.tap` retains the initial 99/100 run:
  only the synthetic verifier positive control still hardcoded the removed prose.
  `connector-tests.tap` is the green run after correcting that test fixture.

No hour command was launched here. No PR was opened. The old failed capture is
not relabelled as successful, and no full-hour acceptance criterion is marked done.
