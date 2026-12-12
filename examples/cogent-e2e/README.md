# Cogent skill synthesis demo

This example runs the in-repo `skills/cogent/` policy through CraftMax's actual
Connector and AIDE 2 bridge. The local backend peer is a bounded WebSocket relay,
not a hosted service or a replacement policy. Both modes use the same policy,
recall library, sandbox, simulator verifier, hot-loader and persistent tickets.

## Install and offline smoke

Node 22+ and this CraftMax checkout:

```sh
npm --prefix driver ci
npm --prefix connector ci
npm --prefix minds ci --ignore-scripts
node examples/cogent-e2e/run.mjs --offline
```

Imports resolve relative to this repository, not the working directory or a
sibling checkout. No external API key, JVM or network service is needed offline
(only local WebSocket/HTTP sockets).
`--out PATH` retains checkpoints, generated JS, `tickets.jsonl`, alias mapping and
`report.json`; use a fresh private directory. Without it a temporary directory is
printed. Exactly one mode (`--offline` or `--disposable`) is required; ambiguous
or missing mode selection fails before any output is created. These files can
contain player requests: do not publish them unreviewed.

The scripted sequence proves:

1. `go to 2 78 0`: existing `go-to` skill; no generation.
2. `visit both demo markers`: a deterministic generation provider returns new
   request-specific pure JS composing two `mc.goto` actions. The in-repo pack
   statically sandboxes it and runs its offline simulator with an objective check,
   publishes it and hot-loads it. A second ask recalls it without generation.
3. `gather wood 1`: `mc.collect` is initially absent. Coglet files a deduplicated
   ticket, replies in-world, and resolves/notifies when registration refresh
   advertises `mc.collect`. Refresh never retries the old command: ask again.

The generation hook is deliberately recorded/deterministic in BOTH modes. This
proves live synthesis admission/publication/execution, not an inference provider
or a claim that a live model invented the source. Replace `provider` in `run.mjs`
with `createLLMProvider({generate})` from `skills/cogent/synthesizer.mjs` to use an authenticated host client;
never put credentials or host IO in generated JS. The marker tour keeps the
example independent of optional torch/build capabilities and inventory setup.

## Real Paper 1.21.8

Only an owned disposable loopback world is supported. The example clears a small
plot, claims it for `CogentDemo`, spawns Pip, and restarts Paper once to enable the
optional collect operation. It does not fabricate a villager trading capability.
Do not run another adapter connector against the same server.

```sh
export CRAFTMAX_STATE="$PWD/.demo-cogent-server" CRAFTMAX_COLLECT=false
export JAVA_HOME="$(demo/jdk.sh home)"
(cd adapter && ./gradlew --no-daemon test jar)
demo/server.sh up
eval "$(demo/server.sh env)"
node examples/cogent-e2e/run.mjs --disposable
# Interactive owner chat or CLI (same policy; /refresh and /quit controls):
node examples/cogent-e2e/run.mjs --disposable --interactive
demo/server.sh down
```

Start with `CRAFTMAX_COLLECT=false`; a completed scripted run leaves it enabled.
Stop and start with the false setting before another run. The scripted owner is a
real vanilla-protocol client. During refresh the fixture stops adapter discovery
until that owner has rejoined, so the new catalog cannot wake ticket chat while
its recipient is offline. A failed rejoin stays stopped; rejected chat is never
retried. This is fixture sequencing, not a production reconnect guarantee.
Helper actions use only the bridge/Connector, while
RCON is confined to disposable setup and independent observations. Interactive
CLI lines are sent as this owner in-world, not injected as privileged policy tasks.
The demo selects adult blocklist moderation for its disposable owner; it does not
relax minor policy or bypass adapter moderation.

## Ticket adapter and safety boundaries

The policy uses `connector/ticket-sink.mjs` directly with its strict ticket and
`{ticket_id,url,status}` receipt. A loopback webhook calls the same real file sink
and aliases only the returned ID for safe demo chat. A private report maps a letters-only
`factory-...` chat alias to the exact UUID/file receipt. URLs, diagnostic op names
and arbitrary prose are not sent in chat. The receipt must prove the exact rendered
line was shown; replacement/moderation is a failure, not an in-world success.
For webhook/GitHub delivery, replace the `createTicketSink({kind:'file',...})`
configuration using `connector/README.md`; never retry uncertain POSTs.

Required invariants: unchanged registration does not churn, only advertised acts
execute, simulation precedes publication, actions need real terminal receipts,
tickets persist and dedupe, and refresh cannot replay uncertain or old work.
Suggested mechanisms here: private create-only output, a local backend projection
of subscribed `mc_state` as Coglet's pull interface, and serialized fixture tasks.
This is a reference demo, not a production hosted runtime or recovery protocol.

CI runs the same offline sequence plus pack, Connector and demo tests, and
retains `report.json` as `cogent-e2e-offline`. It does not start Paper or call a
model. Separate physical observations and their source revision are recorded in
[EVIDENCE.md](EVIDENCE.md); task completion alone remains unverified where the
policy has no host-owned world postcondition.
