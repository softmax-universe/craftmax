# Socket-fleet recovery fixture (Part of #80)

Required invariant: recovery means a NEW correlated `done/stopped` receipt for
EVERY expected helper after one shard disconnects and obtains fresh routes.
Hello/route readiness and the pre-disconnect uncertain probe are not completion.
Uncertain work must never be replayed to inflate the recovered population.

Suggested mechanism, from the repo root on Node22+:

    npm --prefix driver ci
    npm --prefix connector ci
    npm --prefix minds ci
    node --test ops/load/recovery.test.mjs
    node ops/load/recovery.mjs --size 300 --adapters 3 --timeout-ms 30000

This standalone runner does not alter `fleet.mjs`, shared metrics or soak
analysis. All sockets belong to the existing Connector test endpoint fixture,
listen only on127.0.0.1 at OS-assigned ports, and are cleaned up on success or
failure. There is no endpoint argument, production credential, provider/model,
mind, AIDE process, Paper server or physical helper. Default300 helpers share
three sockets (not300 sockets). Bounds:1..3000 helpers,1..16 adapters (no more
than helpers),1..120000ms total deadline, including startup and reconnect.
The deadline stops Connector and resolves outstanding actions locally; it does
not fabricate successful receipts. Cleanup adds a small scheduling overhead.

The fixture first discovers the exact expected population. It sends one stop
probe to shard0, waits until the endpoint actually applies it, withholds the
receipt, then terminates that socket. The resulting local `disconnected`
disposition remains uncertain, not definitely-unsent and not a completed probe.
It requires the lost routes to disappear and reappear in a newer authenticated
Connector generation. Other shards stay connected. An old receipt is injected
on the new socket as a stale-correlation control; it cannot finish fresh work.
Every helper, including unaffected shards, then gets exactly one NEW stop probe.
Each shard serializes probes against Connector's actual connection/body pacing
(1ms host minimum, unchanged negotiated reference limits). No refused probe or
uncertain action is retried. The runner observes another100ms after probes and
checks the retained endpoint application ledger through cleanup.

JSON reports wall/recovery duration, expected/completed/missing helper counts,
probe/failure counts, total/fresh applications, duplicate applications and
uncertain applications/replays. Completed counts historical fresh receipts; missing helpers counts the union of
uncompleted helpers and unavailable/current-generation-missing routes at the final
pre-cleanup snapshot. Recovery duration starts at disconnect and ends
after all receipts and the bounded observation, not at route readiness. On a
failure it reports elapsed recovery time when disconnect had started. A success
has `size` fresh applications and `size+1` total applications: the extra one is
the explicitly uncertain pre-disconnect probe, applied once with no receipt.
Duplicate IDs, unexpected/extra applications, missing helpers, unavailable
shards and failed receipts all prevent success. The report does not print helper
identities, credentials or arbitrary exceptions. This is an in-memory bounded
ledger, not a durable production replay audit or an indefinite no-replay proof.

CLI exits0 only for `passed-fixture-only`,1 for incomplete recovery,2 for invalid
arguments. Tests inject unavailable/missing routes, failed/stale receipts,
duplicate applications, an uncertain replay and deadline expiry; they exercise
actual loopback sockets and CLI exit codes, including non-root working dirs.

Scope is socket-fixture-only. This is NOT physical T-LOAD-recovery, runtime/server
restart, token rotation, kill-all/release, a five-wall-minute recorded-port outage,
24h soak, physical stop-to-halt, autonomous work or launch qualification. Original
#80 acceptance and David's unset recovery threshold remain unchanged. See
[the broader load scope](README.md#remaining-80-work-no-launch-gate-waived).
