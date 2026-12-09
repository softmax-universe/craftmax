# Owner-confirmed reference ghost previews (CB-5)

## Required invariants

The optional advertised `mc.preview` operation is a non-mutating draft preview.
It never places terrain or consumes inventory. The reference adapter uses a
translucent light-blue glass block-display mask, slightly inset from block edges.
Vanilla solid block displays do not have a general opacity property: this mask
shows exact occupied cells, not the original material colours or finished blocks.
The source/cells/revision digest remains bound to the original material bill.
Unsupported support/reach/occupied geometry remains a draft, not a ready-to-build
promise. Every real placement still passes ordinary adapter checks.

Only the actual authenticated owner can confirm or edit through the server UI:

    /helper preview <preview-id> confirm
    /helper preview <preview-id> cancel
    /helper preview <preview-id> move <dx> <dy> <dz>
    /helper preview <preview-id> rotate <signed-quarter-turns>
    /helper preview <preview-id> scale <integer-1..4>

There is deliberately no wire `confirm` or wire-supplied player identity.
Commands use a specific preview ID, never an implicit "latest" design. Transform
pivots are the first bottom-up/nearest-first cell; scale expands each voxel into
factor cubed cells. Every edit creates a new preview ID and revision and revokes
old confirmation. Invalid edits revoke the draft rather than preserving consent.
Replacement, owner/world/body/claim/session change, cancel, Stop of a draft,
expiry and shutdown remove all displays. New players cannot see other owners'
ghosts (`visibleByDefault=false`; explicit owner `showEntity`). Displays are
nonpersistent and have no terrain/inventory writes.

The server caps each preview at 4096 unique cells, 32 retained body entries and
8192 retained cells globally (including consumed leases). Operators can lower
`preview.max-cells` and `preview.lifetime-ms`; values are clamped to 1..4096 and
1..120000ms. Expiry is monotonic and checked each tick. Approval is single-use
and bound to owner, helper/entity/session, claim, source, ordered world cells,
material assignment and revision. The server computes the same canonical SHA256
as the typed controller host; it does not trust a caller's digest for rendering.
The consumed build lease has an independent maximum one-hour deadline.

Lease-bearing ordinary build acts carry `preview_lease` outside `args`. Native
admission and every running task tick recheck live server custody. Placement
must match an approved cell/material, and chest operations must match the source.
Cancel after a check cannot slip through as a later native write. Stop does not
need a lease. Ordinary controller Stop barriers retain a consumed lease for
material-wait recovery; explicit owner/menu Stop and terminal connector settlement
revoke it. Wire cancel can carry an expected approval or lease so late cleanup
cannot revoke a successor preview. Pending approval Stop fences an unsent consume
and revokes a consumed grant. A consumed token cannot admit a second job. No
uncertain operation is retried.

## Suggested embedding mechanism

Use `mc.preview` with `op:show`, world `placements`, `source` and a bounded
`revision` string. `op:status` returns `preview` evidence with exact digest,
revision, source, cell count, state and <=64 cells per page. Follow `next_cursor`.
After the actual owner confirms, status supplies the one-use `approval` lookup
key. Pass that key and the exact `design` revision to local `mc_build`.

The AIDE bridge installs `connector/creative-preview.mjs` automatically when
`mc.preview` and the ordinary build operations are advertised. `mc_build` is
still a local composite, never a new server build operation. The approval port
consumes the authenticated adapter grant asynchronously, reserves the body during
that await, obtains fresh trusted context and rechecks the lease before each act.
Reserved cells are reconstructed only from the exact digest-matched request to
keep response pages bounded. Unsupported adapters fail closed; a host-supplied
trusted approval port remains available for other server implementations.
The default adapter grant uses the design form, with a non-null revision; legacy
world-placement requests can still use an explicitly configured trusted port.

## Verification

    node --test connector/test/creative-preview.test.mjs
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test jar)
    # With an owned disposable Paper server and its env loaded:
    node --test driver/conformance/creative-preview.test.mjs
    npm --prefix driver run conformance -- --suite build

The full build suite includes the ghost test; individual saved-job selectors
remain unchanged. This connector/controller qualification is excluded from the
standalone partner kit, like the existing build/haul/mine integration tests.
Reference Paper/offline fixtures do not imply CK has adopted this capability,
production authentication, live model selection, figure recognition or launch
throughput clearance.
