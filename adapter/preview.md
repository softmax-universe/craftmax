# Owner-confirmed reference ghost previews (CB-5)

## Required invariants

The optional advertised `mc.preview` operation is a non-mutating draft preview.
It never places terrain or consumes inventory. The reference adapter uses a
translucent light-blue glass block-display mask, slightly inset from block edges.
Vanilla solid block displays do not have a general opacity property: this mask
shows exact occupied cells, not the original material colours or finished blocks.
The source/cells/revision digest remains bound to the original material bill.
Its single canonical origin is the component-wise minimum world cell; dimensions
are the inclusive world-cell extents (`x`, `y`, `z`). Both are hashed after
revision in that key order. A design's input origin is only a local-to-world
translation encoding, not a second consent-bound site: compensating local
offsets normalize to the same canonical artifact. Changing the actual site,
extents, revision or material assignment changes consent.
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
Leased withdrawals are limited to approved materials and the net per-material
bill across successful takes/returns; refused transfers do not spend budget and
unloading pre-existing inventory cannot mint credit above the bill. Scoped Stop
also matches the active task's original lease before altering menus/task custody;
a valid preview lease cannot cancel an unrelated ordinary task.
Cancel after a check cannot slip through as a later native write. Stop does not
need a lease. A bare wire Stop revokes preview and lease synchronously. Only an
internal barrier carrying the exact still-valid `preview_lease` retains it for
material-wait recovery. Automatic failure/expiry barriers carry the original
lease too: stale scoped Stops are refused without touching successor work and
remain honestly unconfirmed, never retried as bare Stops. An adapter-authenticated
`rejected/authority_revoked` response to a scoped safety Stop also cannot retire
the shared transport: preview custody may change while the body route is unchanged.
Other current-route refusals and bare emergency Stop still fail closed.
Explicit emergency
Stop stays bare and bypasses even a held automatic barrier using a separate
bounded connector reserve (at most one scoped and one bare Stop per body);
terminal connector settlement uses exact-token cleanup to revoke its own lease. Wire cancel can carry an expected approval or lease so late cleanup
cannot revoke a successor preview. Pending approval Stop fences an unsent consume
and revokes a consumed grant. Scoped cancel also succeeds without mutation when
the exact expected token is already absent, including after native Stop; it never
cancels a successor. Draft Clear carries the exact `preview_id`, `digest` and `owner_stop_epoch` in
one cancel request. Paper checks the tuple on its server thread and rejects a
missing, changed, confirmed or leased preview. Preview receipts from Paper
include `bbox`, `expires_at` and `owner_stop_epoch`. Legacy receipts can omit
these fields. Flightdeck uses the authenticated in-game approval command.
A consumed token cannot admit a second job. No
uncertain operation is retried. Consent is validated before any readiness reads;
readiness sees only loaded, owner-visible cells within 16 blocks, never hidden
terrain. Unknown support cannot confirm; per-effect reach remains authoritative.

## Suggested embedding mechanism

Small drafts use `mc.preview` with `op:show`, at most 256 world `placements`,
`source` and a bounded `revision` string. For 1–4096 cells use the staged form:

1. `op:begin` with `source`, `revision`, and total `count` (1..4096).
   The response has `state:uploading`, opaque `upload`, `count`, and `received:0`.
2. `op:append` with that exact `upload`, `offset` equal to `received`, and
   1..256 `placements`. Each accepted chunk advances `received`. Gaps, duplicate
   cells (also across chunks), source overlap, oversized chunks and overruns are
   refused atomically without changing the accepted prefix. Never retry an
   uncertain append: reconcile status or abandon/cancel the upload.
3. `op:commit` with the exact `upload`. Only a complete draft is revalidated,
   canonically ordered/digested and rendered. There are no partial-upload ghosts
   or owner approvals. Commit consumes the upload ID; it cannot be replayed.

`op:status` reports the bounded uploading receipt until commit. `op:cancel` may
carry `upload` as an expected ID, so late cleanup cannot cancel a successor.
Successful begin replaces and revokes the body's old preview/approval/lease.
Uploads reserve their full declared count in the SAME 32-entry/8192-cell budget
as displayed previews and consumed leases, not a second memory pool. Their fixed
monotonic deadline starts at begin (at most 120s); append/commit never refresh it.
Owner/body/entity/world/session/claim changes, Stop, explicit cancel, expiry and
shutdown discard staged data. A failed append/early commit cannot render anything.
All requests retain the existing 65536-byte transport cap; block IDs are bounded
ASCII strings of at most 64 characters. The 256-cell chunk cap bounds requests,
not the creative design's 4096-cell contract.

`op:status` after rendering returns `preview` evidence with exact digest,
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
Confirmed or leased previews reject unscoped wire cancellation and draft replacement. Owner commands and exact-token trusted cleanup remain available; native Stop is always retained. The AIDE bridge and MCP expose only mc.preview draft creation/upload and status, never cancel/consume/check; exact-token cleanup and lease operations remain trusted-host only. Confirmation and consumption require a loaded, owner-visible chest, trapped chest or barrel at the bound source; this readiness observation does not grant stock or bypass survival container checks.
