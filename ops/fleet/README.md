# Read-only helper fleet

This is a host-side monitor, built on the metrics boundary shipped in #218/#79.
No server plugin, runtime deployment, model/provider, new game action, or the host server
integration is added. The adapter and rules remain server-owned; the reference
adapter is only a fixture. No private player/helper identifiers reach this page.

## Run a real-socket simulated display

From the repository root, Node22+:

    npm --prefix driver ci
    npm --prefix connector ci
    FLEET_PORT=18777 node ops/fleet/demo.mjs

Open the printed loopback URL. Two fake-game WebSocket endpoints announce1,000
helpers (500 each); an explicitly synthetic host assigns100 each working,
waiting, stuck, away and killed per server. This is the fixture's authoritative
population, not a measurement of Paper/AIDE capacity or actual gameplay.
Send SIGUSR1 to the printed command's Node PID to terminate demo-east's actual
sockets. Its500 helpers become disconnected on the next page refresh; demo-west
is unchanged. SIGINT/SIGTERM shuts down all fixture sockets and HTTP listeners.
No controls, credentials or live model calls are involved.

Verification:

    node --test ops/fleet/*.test.mjs
    npm --prefix ops test

`T-VIZ-fleet` compares every rendered HTML server/state cell and every exported
helper gauge against the independent simulated endpoint/host roster, exactly
(error0%, stricter than1%). It terminates actual endpoint sockets, checks retained
population500 and unchanged survivor counts. A second real-socket test disables
peer pong replies with the maximum allowed watchdog settings (10s/1s), checking
detection plus the2s page refresh budget is below15s. No virtual-clock disconnect
or preplanted disconnected gauge. Browser verification additionally measures the
actual visible meta-refresh update (see the idea's evidence).

## Embed in an authenticated runtime host

Use the existing Connector and Metrics instances. The host, not browser input or
wire prose, owns the fixed infrastructure aliases and current job/policy state:

    import {Fleet,serveFleet} from './ops/fleet/fleet.mjs';
    import {Metrics,observeConnector} from './ops/metrics/metrics.mjs';

    // Construct Connector with silenceMs:10000,pingMs:1000 (or faster).
    // Credentials still come from the host's existing secret delivery, not UI.
    const metrics=new Metrics({servers:['east','west']});
    const observed=observeConnector(connector,
      id=>metrics.scope(id,'unknown'),{localScope:metrics.scope('east','unknown')});
    const fleet=new Fleet(connector,{servers:['east','west'],metrics});
    const http=await serveFleet(fleet,{metrics,refresh:()=>observed.refresh()});
    // Install before connector.start() to retain bodies after route deletion.
    connector.start();

    // At trusted event dispatch, capture the exact current route object.
    const route=connector.routes.get(memory.body);
    const run=fleet.step(reducer,()=>route);
    const output=run(event,memory);
    // Host auth/presence/kill policy may override the job projection:
    fleet.observe(memory.body,route,{state:'away'});
    // Dispatch game actions through observed.act(...) as documented in metrics/.
    // It preserves real adapter reject counts and correlated reply latency.

`fleet.step` calls the reducer exactly once and returns its exact output. The
route lookup is captured before reduction and guarded; observation failures latch
fleet unavailable but never prevent gameplay. Direct `observe` is a trusted-host
API: invalid state/configuration throws, while stale/missing route identity
returns false. Do not construct routes or substitute current routes for an old
async completion. Hosts must call their applicable authenticated policy override
after each reducer step (away/killed are not inferred from arbitrary job text).

`stateOf(memory)` maps needs-help/stop-failed to stuck; no job/terminal job,
material wait/recovery, model wait or stop acknowledgement to waiting; other
active job phases to working. Waiting is an activity state, not readiness or
spare capacity. A new appearance starts waiting until the host supplies its job
state. Job-specific hosts with different memory schemas should use `observe`
with their own checked projection instead of the core reducer wrapper.

Fleet owns `craftmax_helpers{server,kind="unknown",state}` for these server
aliases: server-wide counts across kinds. Do not enable another helpers producer
in these scopes or sum this aggregate with separate per-kind helper gauges.
Other metric signals may retain their existing per-kind scopes. As with #79,
server IDs used here must be operator-configured lower-case metric aliases.
`/metrics`, `/fleet.json` and `/` share the same refresh/snapshot and unavailable
state; a metric observer failure gives503, not a healthy partial page.

## Lifecycle, population and bounds

- Connection readiness comes from Connector health, not raw socket-open events.
  Construction refuses watchdog silence>10s or ping>1s: the old30s default cannot
  meet15s. Detection<=11s plus2s refresh leaves2s normal scheduling margin.
  Event-loop starvation/background-tab throttling is not a hard realtime promise.
- A bounded private last-known roster survives lost routes. Transport loss takes
  precedence over working/waiting/away/killed. Reappearance resets state and route
  identity; missing reannouncements remain disconnected, not guessed recovered.
  Migration updates one existing entry atomically; foreign old gone events cannot
  delete a helper now on another server. Gone removed/died deletes population.
- Real body.gone killed/switched_off is a killed tombstone in that connection
  generation, even though Connector removes its route. A down or replacement
  session makes it disconnected until a fresh appearance confirms its state.
- Default max10,000 retained bodies (including disconnected/tombstones), max64
  server aliases, max128 policy markers and at most61 one-second rate snapshots.
  Overflow latches the fleet unavailable, never silently evicts/drops counts or
  disconnects gameplay. Rebuild the observer from an authoritative population to
  recover. There is no unbounded per-job history or automatic expiry of lost bodies.
- Membership is fixed for this observer. Removed endpoints retain a last-known
  disconnected row; adding an unconfigured server fails the view closed. Recreate
  the observer with a reconciled authoritative roster for deliberate membership
  changes. An observer installed late cannot reconstruct already-lost bodies;
  process restart begins a new explicitly last-known roster, not durable custody.
- `close()` unregisters only its own listener and invalidates snapshots. Shut down
  the HTTP listener, fleet, metrics decorator and Connector on host exit.

## Read-only page and signal meaning

The server binds only127.0.0.1. Exposing it remotely requires the deployment's
existing authenticated proxy; no auth bypass or public listener is included.
GET `/` renders a semantic table, auto-refreshing every2s without JavaScript,
CDNs or external assets; horizontal scrolling contains the table on narrow
screens. GET `/fleet.json` supplies the same aggregate projection. Other verbs
return405; unknown paths404; failed observations503 with no-store headers.
No player/helper IDs, owner names, raw errors or text are exposed. CSP disallows
scripts/frames/forms and all outside resources; infrastructure aliases and marker
fields are validated and HTML escaped.

Reject-code rates use the existing adapter rejected counters over the observed
window (up to60s); the first sample/counter reset is unknown, not fabricated0.
Reply latency is explicitly the cumulative mean of successfully observed owner
and villager replies, not p95 or a per-window launch gate. Missing replies are
unknown. Use #79 PromQL/dashboard for surface-preserving p95 alert/gate decisions.
The triage link opens an aggregate stuck-by-server summary here; individual
helper timelines and replay/cause queues remain the separate #75 item.

Trusted hosts call `fleet.mark({server,type:'kill-switch',value:'on'})` (on/off)
or `type:'staged-opening'` (none/list/share/all) after authenticated policy changes.
This records a display event only and cannot change server policy. No wire event
or action is invented. No marker means unknown policy history, not "no changes".
