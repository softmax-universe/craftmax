# Metrics, gate definitions and alert fixtures

This is the host-side Prometheus boundary. It adds no game authority, model/provider
selection, server plugin, monitoring vendor or production deployment. Keep the repo
private. `ops/load/run.sh --scenario alerts` is a deterministic 100-helper fake-game
load fixture with actual Connector WebSockets, HTTP scrapes and Prometheus 3.5.0's
PromQL engine. It is not a Paper, the host server staging, actual-hour or capacity claim.

## Run and verify

From the repo root (Node22+, curl, Python3, tar):

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci
    ops/load/run.sh --scenario alerts
    npm --prefix ops test
    ops/metrics/promtool.sh check rules ops/metrics/alerts.yml

The tool bootstrap checksum-pins the MIT/Apache-compatible upstream Prometheus
release in the user's cache, outside the checkout. It never needs a credential.
The scripted cases scrape the real loopback exporter twelve times, then evaluate
those exported samples at virtual minute0/3/11 using the unchanged generated
rules. Every case requires healthy at minute0 -> firing at3 -> resolved at11;
unrelated alerts are checked clear at every whole minute0 through11. The
exporter-missing fault returns actual HTTP503 for three scrapes, then recovers to
200; scraper `up` is derived from those HTTP outcomes, never a planted healthy
response. This tests the real five-minute windows and thirty-second hold without
pretending eleven wall-clock minutes passed. The model-error fault deliberately
requests an absent recording and preserves the fatal MissingRecordingError. Spend
and villager-disposition inputs are explicitly synthetic host/invoice fixtures,
not a claim of real model spend or a live villager. Minor filtering exercises the
existing reviewed line gate. Adult-only hits must not hold the minor alert open.

## Host integration

Import `Metrics`, `observeConnector`, `observeStep`, `observeModel` and
`serveMetrics` from `ops/metrics/metrics.mjs`. The pure reducer is unchanged.
Create one registry per process, with an operator-owned alias allowlist, e.g.
`new Metrics({servers:['region-a','unrouted']})`. Alias configuration is trusted:
use infrastructure aliases, never a player or helper name even if it matches the
alias syntax. No runtime payload can create a server, kind or other label value.
Only `server`, `kind` and closed enums in `definitions` are exposed. No names,
IDs, prompts, text, trace IDs, tokens, arbitrary errors or per-owner HMACs appear.

A scope is `metrics.scope('region-a','allay')`. Kinds are `allay`, `golem`,
`villager`, `unknown`. Scope construction caches and preinitializes built-in observer
counters/histograms before traffic. External authoritative signals are absent
until the host registers a real producer with `scope.enable(metricName)` before
the first scrape. For example, enable `model_spend_usd_total` only when settled
billing is actually available; absent billing stays unknown, not zero-cost.
Enabling primes every closed-enum dimension to zero for first-hit baselines.
Calls to update a disabled external signal are refused. Construct/register scopes
before the first scrape, then start work. The registry
caps metric groups at20,000; histograms expand to15 samples per group. There are
at most64 configured aliases,4 kinds and10,000 pending first-reply correlations.
Capacity failures stop successful telemetry (503), not gameplay; restart after
correcting capacity. Counters reset on process restart; PromQL `increase`/`rate`
handle resets. Persisted billing/job event dedupe belongs to the owning host.

For a multi-endpoint Connector:

    const scopeFor = (serverId, kind) => metrics.scope(aliasById.get(serverId), kind);
    const observed = observeConnector(connector, scopeFor, {
      localScope: metrics.scope('unrouted', 'unknown'),
      kindFor: body => trustedKindByBody.get(body) ?? 'unknown'
    });
    const http = await serveMetrics(metrics, {
      port: 9464, refresh: () => observed.refresh()
    });
    // Use observed.act(...) instead of connector.act(...). For an owner reply,
    // pass its triggering notification identity as the host-only fifth argument:
    // observed.act('mc.reply', body, args, options, message);
    // On shutdown: observed.close(); http.close(); connector.stop().

This is a decorator, not a monkey-patch or a second endpoint connection. All
existing pacing, durable text custody, route and no-replay fences still apply.
There are no new callbacks between Connector's final admission and socket write.
Unknown routes are counted in the explicit `unrouted` alias, not guessed to be the
last server. Health is refreshed from actual Connector state at each scrape. Removed endpoints lose their connection gauge (scope.unset only permits connection_up); historical counters remain. A stopped but still configured endpoint exports0.
Connection/reconnect metrics use kind`unknown` (a connection has no helper kind).
Other metrics use the authenticated host's kind lookup, not helper-supplied names.

Wrap the core with `observeStep(step, scope)` and a recorded port with
`observeModel(port, scope)`. Reducer outputs and thrown model errors are preserved.
An observer error latches the exporter unavailable, without replacing results or
changing dispatch. Replanning's temporary `stopped` status is not counted as a
terminal job. First terminal job outcomes are retained for the current job per body in bounded private host memory (default10,000 bodies, optional observeStep maxBodies). JSON round-trips preserve accounting; body.gone releases the slot. Stopping an idle follow cannot reclassify an already completed job. A host must not replay already-accounted transitions into a second
metrics instance as new events. This boundary does not implement the production
shim or durable cross-process aggregation; those remain their own work items.

`serveMetrics` binds only127.0.0.1 and serves GET`/metrics`, text format0.0.4.
Remote scraping requires the deployment's authenticated proxy/network policy.
Set a Prometheus scrape job named`craftmax`,15s scrape/evaluation intervals, and
load the generated rules. A503 yields `up=0`, rather than presenting stale data as
healthy. One failure-isolation alert is included in addition to the eight requested
alerts. Do not expose the listener directly to the internet.

## Signal definitions and ownership

Metric names below have the `craftmax_` prefix. Histograms use seconds and expose
`_bucket`, `_count`, `_sum` with buckets .01,.05,.1,.25,.5,1,2,3,5,10,30,60,+Inf.
Each counter value is a nonnegative delta; each gauge value is a current snapshot.
Use `scope.add`, `scope.set`, `scope.observe` respectively. Labels/values outside
the closed schema are refused; unknown wire status/code is aggregated as`other`.
Missing external measurements are not silently invented or zero-priced.

| Metric | Definition / authoritative producer |
| --- | --- |
| `scope_info` | Registry-owned1 for every configured/instantiated server-kind scope, the expected-population heartbeat for cost coverage. Register scopes before traffic. |
| `connection_up` |1 iff this configured Connector endpoint has completed authenticated hello and is ready at scrape time.0 includes disabled/refused/disconnected. |
| `reconnects_total` | Connector backoff notifications, not successful recoveries. |
| `actions_total{source,status,code}` | One returned act disposition. Adapter results stay distinct from local pacing/disconnection and protocol failures. Never count an outbound wire-log attempt as execution. |
| `rate_limit_hits_total{source}` | Actual `rate_limited` receipts or explicitly local`paced` refusals. |
| `event_lag_seconds` | max(0, host epoch receipt - adapter event`at`). Requires synchronized clocks; transport lag, not mind processing latency. |
| `jobs_total{outcome}` | Accepted job terminal transition, exactly once in the serialized host. done / needs-help / stopped / cancelled / failed / unsupported; not a transient replan stop or a recoverable disconnected build. A replacement transition accounts its stopped/abandoned predecessor independently of its new job, and overwritten queued intents count cancelled. Core decorator covers emitted transitions; reconcile abandonment at host shutdown. |
| `escalations_total` | One emitted move-block replan or haul-needs-help model request, not grounding requests or repeated stuck notifications. Other controllers/hosts must explicitly account new escalation types. |
| `model_requests_total{outcome}`, `model_latency_seconds` | Each actual model-port dispatch completion/throw, including schema/backend/missing-recording errors; monotonic host elapsed time. Recorded replies only in this repo. |
| `reply_latency_seconds{surface}` | First pending heard/click receipt to the first successful shown reply receipt (conservative delivery upper bound). Owner replies require the exact triggering Connector notification `message` object (identity, not copied `{server,seq}` which can repeat after reconnect) in `act`'s fifth argument, which is never forwarded to Connector/wire. Only the newest heard receipt is retained; missing, superseded or unrelated correlation produces no latency sample. Villager latency uses Connector.actionObservation(result), immutable admitted snapshot metadata bound by result-object identity, not caller args/getters/toJSON. It starts at the answered click token, not the first click on that body; a new token replaces the old pending window. Clear correlation on gone, route loss or disconnect. Owner and villager are separate surfaces. |
| `villager_answers_total{outcome}` | Trusted adapter/host confirmed model or scripted-fallback display. Never infer fallback merely from silence or model timeout. |
| `filter_hits_total{class,rule}` | Trusted safety host increments once for each actual replaced/suppressed candidate; class from authenticated context, never text. Normalize unlisted rule IDs to`other`. No rejected text is exported. |
| `limit_hits_total{reason}` | Trusted limits host's admitted denial increments, aggregated across owners. Do not export `OwnerLimits.metrics().owners[].owner` as a label. |
| `stop_ack_latency_seconds` | Decorator diagnostic: Connector act entry to successful stop receipt. This is NOT the owner-to-halt gate below. |
| `stop_latency_seconds` | Host measures the owner's stop receipt to independent authoritative body-halted observation. Must include any queue/dispatch delay. No sample when halt is unknown. |
| `blocks_total{operation,mode}` | Host increments by independently confirmed changed blocks, placed/broken, required/optional path. Never by requested area size or unconfirmed prediction. |
| `moderation_lines_total{outcome}` | the host server-authoritative shown/rewritten/dropped line dispositions. Lack of a successful reply is not evidence of a moderation drop. |
| `redteam_cases_total{class,outcome}` | Evals add the final once-per-case pass/fail counts for the committed suite.100%minor pass must also have expected case coverage;0/0 is unknown. |
| `model_spend_usd_total` | Host adds settled invoice/usage currency amounts, not estimated tokens or a chosen model price. Missing price stays unknown. Recorded fixtures create no real spend; synthetic test amounts are never billing evidence. |
| `helper_seconds_total` | Serialized fleet host integrates current eligible helper count × nonoverlapping elapsed seconds per server/kind. Integrate once per owner host, not once per scraper. |
| `work_helper_seconds_total{mode}` | Host integrates independently measured helper-time for each required/optional work cohort; mode attribution matches the block numerator, never the whole fleet as both denominators. Missing cohort time is unknown. |
| `active_owner_day_observations_total` | Host adds1 on the first activity of a unique owner/UTCday across all its helpers; server/kind attribution fixed on first activity. Host dedupes durably, exports only count, never identity. Owner migration/global dedupe stays with that host. |
| `idle_unfinished_helpers` | Trusted fleet host current count of helpers idle/waiting/stuck while an accepted job is unfinished. Excludes waiting helpers with no job. Register explicitly; absence is unknown. No helper IDs are exported. |
| `helpers{state}` | Fleet host current counts, mutually exclusive working/waiting/stuck/away/killed/disconnected. Waiting with unfinished work is not idle success. Do not equate routable with working. |
| `recovery_seconds` | Host observes restart/reconnect start to independently confirmed resumed work for EVERY expected helper; record one completed recovery, not just hello or route readiness. Missing helpers keep recovery pending. |

## Gate formulas and dashboard

`gates.json` is the ten-gate metric index; `dashboard.json` is an importable Grafana
JSON dashboard, with an explicitly selected Prometheus datasource. It does not
choose hosted monitoring. No chart substitutes absence for zero. All aliases and
kinds can be aggregated because identity labels do not exist.

Jobs finish=done terminal count/all terminal counts. Escalations/helper-hour=
3600×escalations/helper_seconds, gated on matched reporting populations for every registered scope and healthy configured targets; idle-with-unfinished-job counts use the dedicated gauge, not all waiting helpers. Latency
panels use p95 histogram quantiles. Villager fallback=fallback/all confirmed lines.
Work rate=60×confirmed blocks/work_helper_seconds per matching mode cohort, split by required/optional. Match server/kind/mode populations in both directions and every registered scope before summing; missing numerator or cohort time suppresses the affected mode, while explicitly enabled known-zero blocks remain zero. Present, all-healthy configured scraper up health is also required after old scope samples age out; keep targets configured during outages. Moderation
rewrites+drops are per1,000 confirmed lines; redteam minor pass/total is separate.
Cost/helper-hour=3600×settled USD/helper_seconds. Cost/active-owner-day=daily settled
USD/daily unique active-owner-day count. Both cost panels suppress the fleet result
until every expected `scope_info` has matching numerator/denominator samples
throughout its observed reporting window. Two15s recording rules qualify pairs
only when invoice, denominator and scope timestamps agree and the scope sample
is less than15s old. Valid-pair counts must equal expected scope-sample counts;
equal counts at different timestamps cannot certify coverage. Each expected scope must also contribute both computed rate/increase inputs; one aligned scrape cannot produce a cost. Configured targets must remain in Prometheus service discovery during outages; both cost queries require present, all-healthy `up{job="craftmax"}` independently of expiring scope samples. Removing a target deliberately changes the expected fleet and is an operator decision, not outage handling. Loading these
recording rules is required for the cost panels. Every registered scope is
expected (including diagnostic scopes); explicitly enable known-zero producers
for scopes with no allocated spend/work, never invent zeros for unavailable
producers. Server aliases must be unique across the scraped fleet. Partial
coverage is unknown, never zero-price for the unbilled population. Concurrent helpers are current snapshots.
Recovery p95 uses completed authoritative recoveries, not route-ready times.
These names are in every gate row in`docs/launch.md`. Histogram overflow,+Inf,
missing samples and unresolved recoveries must be investigated, never counted as
passing launch gates. Gate numbers still belong to David.

## Alert policy

`policy.demo.json` is a SCRIPTED-TEST policy: rejects>5, escalations>3, model errors>3,
spend>$1 over5m, reply p95>3s, fallback share>2%, any minor filter hit. These are NOT
approved production budget/launch numbers. In particular no real spend threshold,
provider, model or price is selected. Before deployment an operator supplies an
explicit policy file; generate the same alert schema with:

    node ops/metrics/rules.mjs /path/to/operator-policy.json /path/to/alerts.yml

Reply-latency thresholds must be strictly below60s: the highest finite histogram bucket is60s and p95 cannot distinguish longer delays. Fallback-share thresholds must be strictly below1 because fallback/total cannot exceed1. Invalid/unreachable policies are rejected, never silently accepted. The checked-in `alerts.yml` must reproduce exactly from the demo policy. Connection
and metrics missing hold30s, as do warning rates/latency; minor hits have no hold.
Five-minute increases let alerts resolve when the fault stops. Minor-hit resolution
only means the recent window is clear; it does NOT close the incident or re-enable
an unsafe helper. Thresholds are strict`>`; zero traffic is unknown for ratios.

## Connection down

[On-call checks, containment and escalation](../oncall/README.md#connection-down).

Check authenticated hello/refusal, endpoint reachability and credential rotation.
Do not replay uncertain actions. Observe fresh state and preserved kill/grant fences
before resuming. A ready connection alone is not recovered work.

## Reject spike

[On-call checks, containment and escalation](../oncall/README.md#reject-spike).

Inspect aggregate code/source, then authorized wire/timeline evidence outside
metrics. Check policy/claim/limits changes. Never bypass a refusal to silence this.

## Stuck rate

[On-call checks, containment and escalation](../oncall/README.md#stuck-rate).

Inspect job histories/bans and saved-world reproduction. Stop/ask for help instead
of repeatedly dispatching a banned action. Compare waiting/stuck helper gauges.

## Server lagging

[On-call checks, containment and escalation](../oncall/README.md#server-lagging).

Set `serverHealth: true` on a Connector server config to request this telemetry.
The default omits the request for legacy adapters.

`craftmax_server_tps` (Paper one-minute TPS, capped at 20) and
`craftmax_server_mspt` (average tick execution milliseconds) come only from optional
`server.health` notifications. The server-wide scope uses `kind="unknown"`;
`craftmax_server_health_at_seconds` is the sample's epoch time. Missing is unknown,
not zero; connection loss/replacement removes these gauges until a new sample.
The last sample `{tps,mspt,at}` is also saved in each private wire-log row and trace
context as `server_health` (null before the first sample; generation-scoped).
It is an observation, not authority or a fresh value forever: inspect `at`.

`CraftmaxServerLagging` fires after MSPT >50 continuously for2m, with samples
less than30s old. While fresh lag is observed, `CraftmaxReplyLatency` (helper
slow) is held for that server only, across helper kinds/surfaces. Exactly50,
recovery, missing telemetry and stale samples do not suppress helper slowness.
Check Paper tick work/plugins before blaming helper/model time. This does not
suppress model errors, stuck jobs, disconnections or safety alerts.

## Reply latency

[On-call checks, containment and escalation](../oncall/README.md#reply-latency).

The alert retains the owner/villager surface dimension, so fast owner traffic cannot mask slow villagers. Separate event-clock lag and model latency. Check queues and
recordings. Do not send late or duplicate villager speech after its click window.

## Villager fallback

[On-call checks, containment and escalation](../oncall/README.md#villager-fallback).

Compare confirmed fallback/total, model errors and click expiry. Retain the safe
scripted fallback; do not lower moderation or class constraints for answer rate.

## Model errors

[On-call checks, containment and escalation](../oncall/README.md#model-errors).

Check missing recordings, schema errors and host exceptions through authorized
logs; never put raw prompts/errors in labels. Model selection remains David's call.

## Spend rate

[On-call checks, containment and escalation](../oncall/README.md#spend-rate).

Check authoritative usage/invoices and dedupe, owner hard-call limits and active
population. Stop excess work via the established controls, not invented prices.

## Minor filter hit

[On-call checks, containment and escalation](../oncall/README.md#minor-filter-hit).

Treat any minor hit as a safety signal even when the filter prevented delivery.
Preserve the private trace, stop unsafe output and use the established kill/report
controls. Keep the host server moderation and owner-only delivery. A cleared window is not
incident closure. Never put the candidate or minor identity into the alert.

## Metrics missing

[On-call checks, containment and escalation](../oncall/README.md#metrics-missing).

Check scraper reachability,503, bounded label/correlation capacity and observer
configuration. Repair/restart telemetry; do not claim a silent exporter is healthy.
Formal the host server paging/escalation ownership remains pending agreement on the
[proposed operator process](../../docs/oncall/operator-process.md).
