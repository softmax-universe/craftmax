# Opt-in independent dig confirmation

Required invariant: local predicted air is not independent world evidence. Existing
reach/visible target, observed-effect receipt, released input, explicit local air
and exact inventory/drop checks still apply. An independent view adds evidence;
it never grants permission, changes the wire, retries an uncertain dig, or places
or breaks another cell.

Suggested mechanism: pass `secondView: observerBot` to `createPlayerLifecycle` or
the fourth argument of `createBodyBridge`. The caller owns the separate spawned
Mineflayer observer's connection and disposal. The actor or shared protocol client
is rejected. Omit the option for the unchanged default profile and capabilities.
No observer identities or extra evidence fields are exposed on the public wire.

Before the single dig, both clients must name the same known dimension and the
observer must explicitly see that exact solid target. The adapter subscribes to
raw inbound single/section block changes, never local `blockUpdate` predictions.
Completion needs a post-subscription air packet for that exact cell plus a current
explicit air read from the observer in the original dimension. Missing scan cells,
unknown state IDs, stale/pre-task packets and updates for another cell cannot
confirm. Observer end/death/respawn, dimension changes, target replacement or a
server refusal latch failure; later air cannot clear it. Stop, close and the
original monotonic deadline bound the read-only wait. Listeners are removed on
every terminal path. The existing native guard/replacement watcher remains active
through execution, including opt-in bridges without a named protection profile.

Verification:

    node --test driver/test/client-second-view.test.mjs
    npm --prefix driver test
    CRAFTMAX_CLIENT_SECOND_VIEW_SMOKE=yes COWORLD_DIR=/absolute/pinned/checkout node driver/spike/client-second-view.mjs

The smoke verifies the clean upstream pin, builds the pinned guard with Java21 and
the reference fixture with Java25, owns a fresh disposable Paper world/loopback
ports 48665/48666/48675/48680, and tears down only its own server. JVM pools are
bounded. A separate observer client places an owned block; the native actor's
server-rejected dig must fail with solid observer/RCON state. A fresh trusted dig
must confirm real air, and cached replay must not break a replacement. RCON only
arranges/reads; no model is used. Logs and the world directory are retained at the
printed path. A failed/unavailable fixture is not physical acceptance.

Owned physical result (2026-12-14): the explicit smoke passed using clean upstream
`5effc0c6668f554775ab3b50255d4ef414305e9a`. Separate client plus RCON confirmed
solid after the refused dig, real air after the trusted dig, and immutable replay
against a replacement. The first run failed observation convergence because the
native actor lacked ViaProxy end-of-tick framing; the probe now uses the same
movement framing as the independent owner fixture. Both runs were torn down.
This is narrow physical dig proof, not full client conformance or placement proof.

This is only the dig second-view subset of #131. Placement custody/ledger, removal
accounting, broader reach/conformance criteria, and production claims remain out
of scope. No provenance ledger, Fabric, Paper adapter or public schema changes.
