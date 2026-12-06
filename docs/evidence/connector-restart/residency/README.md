# Disposable dual-Paper fixture residency regression

This is a current-main fixture repair, not a reopening of #41-C or an expansion
of #41-A/#41-D. The original capture and its acceptance remain unchanged.

## Reproduced failure

Main c104cee19e7ee5c6beb8cdca9491822650cf7e5c failed in demo run47482380905,
job145556308699, at restart.mjs:143:66 !==100. Its original raw artifact is
15916582907 (connector-restart-evidence). All100 identities spawned and99 normal
three-view checks passed, but restart-1 emitted34 body.gone(reason=removed)
notifications in connection generation1 before restart. There was no lost
connection or physical placement refusal.

An unchanged fresh checkout of main64707b55d2c500e472bc0334eb6815100ebc0e9f
reproduced exactly100 identities/34 unload removals/66 routes, not a timeout.
`baseline/` retains that failed raw journal and both Paper logs.

HelperBodies.unloaded handles EntitiesUnloadEvent by cancelling/untracking the
loaded body and publishing body.gone while preserving its entity and index.
Away-work defaults off, so logging out the sequential owners correctly releases
plugin chunk tickets. The distant test plots then unload while the other server
is being exercised. Persistent identity does not imply a loaded advertised body;
the connector is correct to remove these routes. Changing production custody,
away policy, route generations, deadlines or accepted counts is not the repair.

## Focused change and actual acceptance

The harness now executes and checks `forceload add 0 0 191 95` on each freshly
owned disposable world before creating its50 helpers. This pins exactly72 chunks
covering the grid's complete x=0..186,z=0..83 physical footprint, below the vanilla
force-load cap. The world-owned tickets persist through the server restart.
No production server, adapter policy, connector binding or transport is changed.
The tickets are confined to the throwaway worlds; ordinary server shutdown still
occurs in finally. No test deadline or count is raised or relaxed.

The patched physical run completed at2026-12-05T07:33:50.415Z:

-100 unique actual helpers,50 per disposable Paper server;100 recovered routes.
-50 fresh-generation restarted routes; the other endpoint's generation unchanged.
-Maximum observed recovery2806.537841796875ms from independent RCON return,
 retaining the original10000ms bound (not a worst-case SLA).
-200 unique physical place IDs and200 authoritative single-change audit rows;
 zero outbound replay, dirt conservation2→1→0, owner-client/RCON/wire observations.
-One actually applied receipt held across restart, returned locally disconnected;
 its persisted world effect is observed, never replayed as a fresh request.
-No pre-restart body.gone notifications. Both RCON pin responses report72 chunks.

`fixed/` retains the raw journal, audit rows, Paper logs and summary. The first
raw event pins the executed source hashes and adapter jar. Its sourceRevision is
64707b5 because this capture ran with the fixture patch in the working tree before
committing evidence/tests/documentation; it is NOT a clean64707b5 capture or a
claim that subsequent documentation was executed. Only restart.mjs changed in the
physical execution path. Original #41-C artifacts are not relabelled or replaced.
`manifest.json` pins compressed and uncompressed raw bytes for both attempts.

    node connector/paper/verify-restart.mjs docs/evidence/connector-restart/residency/fixed
    npm --prefix connector test

The additional offline tests pin both captures, preserve the exact failed case,
and run the unchanged original verifier on the fixed100-helper capture. They are
historical evidence tests, not substitutes for the physical run. Current local
gates: connector61/61, driver739/739, doctor --run-probes --quiz96PASS. The adapter
jar was freshly built from main without test exclusions other than the build's
standard `jar -x test`; no adapter source changed. Runtime conformance and the
actual one-hour limits process remain separately owned; no full #41 closure or
postmerge main-soak claim is made here.
