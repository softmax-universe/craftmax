# On-call runbook (#83, reference-side scope)

Internal responder guide built on merged metrics #218 and report lookup #248.
The [operator process](../../docs/oncall/operator-process.md) is a proposal, not
operator agreement or a staffed paging integration. the host server owns server/adapter/rules and
kill/release authority; the reference adapter is only a disposable test fixture.
Models and launch numbers remain David's decisions. No SLA is set here.

## First response and escalation

1. Open a private incident record: UTC detection time, alert name, infrastructure
   alias/kind/surface, affected roster/unknowns, last good revision, owner of next
   action and evidence pointers. Labels contain no player/helper names. Confirm
   the active policy: `policy.demo.json` thresholds are synthetic tests, NOT
   approved production thresholds. Alertmanager/paging deployment is not shipped.
2. Use the agreed private contact sheet. Safety/uncertain containment is immediate
   containment plus server incident lead, service responder and restricted
   moderation lead. Availability is server+service leads; budget/recording errors
   go to service responder, adding server lead if players are affected. These are
   roles, not invented named contacts. If no acknowledgement, follow the agreed
   backup; contacts/cadence remain an M8 precondition, never assume a page worked.
3. Preserve the server kill fence and stop affected service dispatch/admissions
   through the deployment owner's existing controls. No universal runtime stop
   CLI is implemented here. If scope is unknown or harm may continue, ask the host server to
   apply its global kill and independently verify halt; do not wait for diagnosis.
   Do not bypass refusals, restart to clear a kill, resend uncertain work, or
   restart the host server's server. Release is a separate two-party decision below.

## Alert index

Generated rules still link the stable metrics README anchors; each of those
anchors links here. For every row, execute checks 1–3 in order. Do containment
first for safety.

| Alert | Runbook |
| --- | --- |
| CraftmaxConnectionDown | [Connection down](#connection-down) |
| CraftmaxRejectSpike | [Reject spike](#reject-spike) |
| CraftmaxStuckRate | [Stuck rate](#stuck-rate) |
| CraftmaxServerLagging | [Server lagging](#server-lagging) |
| CraftmaxReplyLatency | [Reply latency](#reply-latency) |
| CraftmaxVillagerFallback | [Villager fallback](#villager-fallback) |
| CraftmaxModelErrors | [Model errors](#model-errors) |
| CraftmaxSpendRate | [Spend rate](#spend-rate) |
| CraftmaxMinorFilterHit | [Minor filter hit](#minor-filter-hit) |
| CraftmaxMetricsMissing | [Metrics missing](#metrics-missing) |

## Connection down

Meaning: configured endpoint is not authenticated/ready for at least 30s.

1. Check the affected alias's `craftmax_connection_up`, scraper `up` and last
   successful hello; distinguish refused credentials, transport loss and disabled
   endpoint. Metrics missing is not connection success.
2. Check endpoint reachability/TLS and approved credential rotation with the
   deployment owner. Never paste tokens, remove a target to hide an outage, or
   open a second adapter connection (it replaces the first).
3. Inspect private logs for pending IDs and generation changes; use fresh
   observations and inventory/world reconciliation, not replay of old dispatches.

Contain: pause affected admissions/rollout. Tell server+service leads; escalate
uncertain mutation/ineffective kill to safety. Recover only after fresh hello,
current policy/kill/grant fences and independently observed fresh canary work;
connection readiness alone is not recovered work.

## Reject spike

Meaning: adapter-rejected results exceed the configured five-minute threshold;
local pacing is a different source, never proof of an adapter mutation.

1. Break down `craftmax_actions_total{source="adapter",status="rejected"}` by code
   and compare local `paced`, rate-limit signals and the last policy/release change.
2. Retrieve an authorized helper/time report and actual receipts; check claim,
   capability, hand/target state and kill/refusal scope. Requested action is not
   execution evidence.
3. Check limits and any repeated/stale plan or deployment change. Retain actual
   no_item/target_changed/unsupported distinctions, not a guessed common cause.

Contain: stop looping work, preserve bans and ask for corrected state/materials.
Tell service responder and server lead if policy/player impact; notify moderation
for unsafe requests. Never lower limits/claim checks or retry a rejected unsafe
line to clear the alert. Verify a fresh corrected case with no unexpected rejection.

## Stuck rate

Meaning: emitted move-block replans or haul-needs-help requests exceed policy;
it is not a count of all grounding requests or every unfinished job.

1. Check `craftmax_escalations_total`, `idle_unfinished_helpers` and helper states;
   missing population coverage is unknown, not zero stuck helpers.
2. Inspect authorized job history, current plan, banned actions, claim boundary,
   target/obstacles and available materials. Do not repeatedly dispatch a ban.
3. Reproduce the exact observed failure on an owned saved world; compare the
   recent mind/config revision and independent body/world state.

Contain: stop affected jobs or ask owners for help, pause expansion. Tell service
responder, server lead for world/claim issues. Recovery needs independently
confirmed completion/progress for every expected canary, not just idle or routed.

## Server lagging

Meaning: average tick execution exceeds 50 ms for two minutes with fresh samples.
Helper reply latency alerts are held for the affected server while lag is fresh.

1. Check `craftmax_server_mspt`, `craftmax_server_tps` and the sample timestamp.
2. Inspect Paper tick workload and recent plugin or world activity changes.
3. Confirm that fresh samples have recovered to 50 ms or below and check reply
   latency again once suppression clears.

Contain: pause new load on the affected server. Tell the server lead and notify
the service responder if players or helper jobs are affected.

## Reply latency

Meaning: p95 first correlated heard/click -> successful shown receipt exceeds
policy; owner and villager surface remain separate. Silence yields no latency
sample and cannot be treated as fast replies.

1. Inspect `reply_latency_seconds{surface}` and sample counts, event-clock lag and
   model latency separately; check clock sync before interpreting event lag.
2. Check host queue/correlation lifecycle and current route/owner/click validity;
   a superseded click or lost connection must not authorize a late reply.
3. Check recorded model misses/errors and confirmed moderation dispositions;
   use report's actual shown line if available, not the requested candidate.

Contain: pause slow work, retain safe fallback/silence. Tell service responder
and server lead if player-facing. Never send expired, duplicate or unmoderated
speech to meet a latency target. Verify fresh owner and villager cases separately.

## Villager fallback

Meaning: confirmed scripted fallback / all confirmed answers exceeds policy;
0/0 or absent authoritative producer is unknown, not healthy.

1. Check `craftmax_villager_answers_total{outcome}` and click/answer population.
2. Compare model errors/latency with click expiry, current knowledge pack/class
   and the last configuration revision; do not expand the data class.
3. Inspect an authorized current-click trace for confirmed shown fallback versus
   lost/expired requests. Silence alone cannot prove a fallback was displayed.

Contain: retain safe scripted fallback; pause new cohort growth. Tell service
responder and server lead; add moderation lead for suspect content. Restore only
with valid current-click safe answers, never by disabling fallback/moderation.

## Model errors

Meaning: actual model-port errors exceed policy, including missing recordings,
schema errors and host exceptions.

1. Compare `craftmax_model_requests_total{outcome="error"}` and latency/queue depth.
2. Inspect private error category and requested recording/schema revision. Do not
   export prompts/errors into labels or manufacture a replacement recording.
3. Compare the deployed revision with the last verified artifact and test the
   exact failing input offline with the recorded model port.

Contain: pause failing admissions; retain safe fallback/silence and hard call
limits. Tell service responder, adding server lead if players are affected.
Model/provider choice is David's, not an incident workaround. Deployment owner
may restore an approved known-good artifact after reconciliation; no generic
rollback CLI/production image is shipped by this runbook.

## Spend rate

Meaning: settled currency increments exceed configured policy, not a token-price
estimate. The demo's synthetic $1 policy is not a production budget.

1. Check authoritative billing producer freshness/dedupe and invoice intervals;
   missing numerator/denominator/population coverage is unknown, never zero cost.
2. Compare eligible helper-time and active-owner-day coverage, real request volume,
   hard call limits and last deployment; avoid multiplying rates by guessed prices.
3. Ask the billing owner to reconcile duplicate settlements and actual charges.
   Do not choose a cheaper model/provider or increase budget without authorization.

Contain: stop excess admissions/calls using existing limits/kill controls. Tell
service and billing owners, server lead for paused players. Resume only with an
explicit approved budget/policy and verified usage, not just a cleared window.

## Minor filter hit

Meaning: at least one minor candidate was replaced/suppressed. It is a safety
signal even when filtering prevented delivery, NOT proof the line reached a minor.

1. Contain suspected unsafe output; notify server/service/restricted moderation
   leads immediately. Preserve current kill latches if scope is uncertain.
2. Check trusted class/rule counts and private helper/time receipts and confirmed
   owner lines. Do not put rejected content or minor identity in alerts/status.
3. Review authorization, filtering/moderation/class fences and the exact recorded
   repro with restricted access. Distinguish blocked candidate from shown harm.

Contain: the host server's existing scoped/global kill plus service dispatch suspension; never
weaken moderation or age rules. Require moderation and both incident leads'
approvals plus regression evidence before a small authorized release. No repeat
of the same unsafe candidate. A five-minute clear is not safety closure.

## Metrics missing

Meaning: configured scrape target `up{job="craftmax"}=0` for 30s. Total loss of
Prometheus, rules or paging is NOT detected by this rule; the deployment owner
must provide an independent dead-man/monitoring check before launch.

1. Check monitoring/rule evaluation freshness and scrape HTTP/reachability;
   a 503 exporter failure is not a healthy empty metric set.
2. Check exporter bounded label/correlation capacity, observer error latch and
   registration of authoritative external producers. Keep missing signals unknown.
3. Check deployment/process changes and private diagnostic logs. Keep targets in
   discovery during outages; removed series must not certify full-fleet health.

Contain: freeze rollout and risky work while blind; use the host server's independent server
view/kill when halt or safety is unknown. Tell service and server leads. Correct
configuration/capacity then deployment-owner restart of telemetry is allowed;
verify fresh scrape AND expected populations, other alerts, and actual canary
work. Restoring a 200 alone does not release a kill.

## Evidence and status handling

Use [report startup/query](../report/README.md#start-and-query): closed version-1
wire and existing owner-confirmed journal snapshots, separate 0600 report token,
loopback/private authenticated transport, fsynced audit before evidence release.
Lookups take helper ID plus `[from,to)` UTC milliseconds (maximum one hour).
Preserve source session/server/generation/action identity and `complete`/line
availability. Empty/incomplete evidence does not certify no activity or no harm.
Never reconstruct hashed text, add new collection, promise retention, or paste
real reports into this private repo's PRs. Access handling follows operator agreement.

Use the operator process's status template; the communication owner states only
verified impact/containment and labelled unknowns. Record UTC acknowledgements,
next update time/owner, decisions and evidence pointers. Issue tracker metadata
may contain a redacted summary, not player/minor identities, credentials or text.

## Recovery, rollback and closure

Release authority is proposed as the host server incident lead + service responder (and the host server
moderation for safety). Get actual agreement; no automatic time-based release.
The deployment owner freezes rollout, records current and known-good artifact
IDs, preserves kill latches and private evidence, and may roll back only to an
approved artifact with compatible state. An arbitrary restart is not rollback;
world/item uncertainty must be reconciled before fresh work. Existing rollout
implementation/deployment remains separate (#82/#46).

Operator confirms the original cause is contained; verify independent body halt,
policy and grant/credential fences, current owner/claim/inventory/world state,
and all expected helpers, not just those that reappeared. Re-enable an explicitly
authorized small cohort, issue NEW job/action IDs from fresh observations, watch
an agreed observation window, then expand only by operator decision. Failure ->
stop again. Preserve independent per-helper kills when global kill is released.
Alert resolution alone never closes an incident.

Close the record with UTC timeline, actual impact/unknowns, detection/acknowledgement,
containment measurements, confirmed cause or unknown, release approvals, fresh
work proof, player update and follow-up owners/review date. No SLA or unapproved
launch gate number is implied by the reference drill.

## Reference rehearsal

The [committed notes](../../docs/evidence/oncall/README.md) distinguish reference
proof from pending the host server staging/agreement. All controls below are destructive TEST
scaffolding, never a production recipe. Do not point at the host server infrastructure.

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    export CRAFTMAX_STATE="$PWD/.local-oncall-paper"
    export MC_HOST=127.0.0.1 BIND=127.0.0.1
    export MC_PORT=29865 RCON_PORT=29875 ADAPTER_PORT=29880
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_ONCALL_PAPER=1 node --test ops/oncall/kill-all.test.mjs
    # Existing single-helper, persistence and independent-latch checks:
    node --test driver/conformance/kill.test.mjs
    demo/server.sh down
    # Separate synthetic100-helper socket/HTTP/actual-PromQL fire/clear rig:
    ops/load/run.sh --scenario alerts
    node --test ops/oncall/docs.test.mjs

Register `trap 'demo/server.sh down' EXIT` before starting a script-owned server.
Kill-all drill exercises two actually moving reference helpers, six intentional
killed probes, explicit release, no old-task resumption and fresh work. It does
not prove a production mind stops dispatching, a 100-helper physical load, the host server
notification routing or a live operator acknowledgement. Script cleanup releases
TEST latches; real incidents NEVER automatically release. Production commands,
contacts, cadence, release authority and joint staging drill need the host server confirmation.
