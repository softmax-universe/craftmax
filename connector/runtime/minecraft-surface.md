# Minecraft WorkRouter surface (Duplex Village Slice 1)

The product catalog and actuator live here, not in Coglet. `minecraft.catalog.v1.json`
is an ADR-0052 extension of the public canonical intent v1 catalog at Coglet
`abeac8bf5bf3289170d76f4d5ff3d33e44a7046e`. Its separately reviewed `.sha256`
selects exact bytes; incoming requests never install a catalog or choose a pin.
The native crate is pinned to that Coglet revision and commits its Cargo lockfile.

## Trusted provisioning

Use `minecraft-native::register` on BOTH origin and executor Stores, with an
existing enrolled WorkLink, the registrar's current `manage.write` Witness and
a separate retained consumer's current `hub.inbox` Witness. Each independent
body/target needs its own identity/link; helper links allow only the two helper
kinds, villager links only the four villager kinds. The immutable WorkLink pins
owner and executor. Map an owner Face only to its authenticated Paper owner bodies
in host provisioning, never by accepting an owner/body pair from guest JSON.
Existing/private/browser links cannot be upgraded.

Install `minecraft_native::runtime_catalog()` when constructing each runtime,
with separately provisioned intent operation grants. Store catalog registration
alone is not a runtime grant. Pass the original request/owner/executor/turn/call/
epoch/deadline tuple plus catalog/kind/body/target/payload through ordinary native
admission and authenticated peering.

`minecraft-native::execute` joins native authenticated `assign_for_sampled`, a
trusted actuator callback, and native durable completion. It holds no Store lock
while effects run and checks the original tuple again before completing. Its
callback must invoke `MinecraftSurface.executeAssigned` through the embedding
host's private inherited IPC (not a listening JSON endpoint). The JS class is a
trusted in-process host API, not a JSON authorization service or another router.
The Slice 3 launcher owns runtime enrollment/process supervision; this module
neither auto-enrolls identities nor grants itself permissions.

Use ONE `MinecraftVillageClient` per Paper endpoint shared by all body surfaces.
Opening one connection per helper would replace the previous connection. It
uses the normal product driver, schemas, pacing and mandatory text gate. Supply
host-authenticated current-body/session/owner/click/presence observations through
`current`, `contextFor` and `locate`; never derive them from work payloads. Use
its `speak` callback for speech. Only finite reviewed `village-director/dialogue.js`
lines obtain existing host provenance. Arbitrary model prose still fails closed;
Paper moderation remains mandatory. Raw fixture transports are not used.

The initial helper act payload is `{op, args}` for `mc.stop`, `mc.goto`, `mc.dig`;
query payload is `{what}` for the four existing wire queries. Villager payloads
are the existing wire args. Unknown operations/payload fields fail closed.
Adding an act means reviewing new schema bytes/pin and provisioning new links,
not widening an installed catalog at runtime.

## Events and custody

Subscribe trusted sibling/voice consumers with fresh host location callbacks.
Only confirmed, moderated ambient `villager.say_local` receipts generate
`villager.said` objects: speaker body, request ID, world, position, shown text and
moderation. Recipients must be in the same world within 12 blocks. Own executor,
distant consumers, local uncertainty, dropped moderation and private click
replies receive no broadcast. Per-recipient snapshots isolate mutation/errors.

Native assignment is at-most-once, including across Store reopen. An interrupted
or lost actuator/completion is unknown effect, never permission to retry. Keep
original request IDs; both local seen-set exhaustion and unknown pin/scope fail
closed. The origin must send ordinary cancel on turn/epoch/barge/revoke. The
embedding lifecycle must invalidate `current` before dispatch, cancel outstanding
native work, and stop/disconnect its actuator on lost authority; do not reuse a
session after cancellation or infer cancellation from a missing success report.
This is an adapter library and offline reference qualification, not a deployed
village, Wasm guest, live model or physical Paper movement proof.

## Verification

    npm --prefix driver ci
    npm --prefix connector ci
    node --test connector/test/minecraft-surface.test.mjs
    cargo fetch --locked --manifest-path connector/runtime/minecraft-native/Cargo.toml
    cargo test --offline --locked --manifest-path connector/runtime/minecraft-native/Cargo.toml

The native tests use actual on-disk Stores, enrolled signed Authority, loopback
iroh, the product catalog, and native assignment -> a Node Connector/loopback
adapter receipt -> native completion/report. Loopback adapter receipts are
synthetic, not a claim that Paper moved. JS tests additionally cover mixed helper
dispatch, per-body/owner isolation, moderated fan-out and the actual speech gate.
No live API keys or model calls are required.

Paper defaults `max-helpers-per-owner` to 1, counting persisted unloaded bodies
and deduplicating live IDs. `demo/village.sh` selects 3. For older two-helper
`spawn-team` fixture rehearsals, start the disposable server with
`CRAFTMAX_MAX_HELPERS_PER_OWNER=2 demo/server.sh up`; the alias no longer bypasses
the configured host cap. Existing helpers are not deleted when lowering the cap.
