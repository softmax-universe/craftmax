# Paper loaded-only owner outline qualification

Required invariant: owner snapshot and legacy command rays preserve native selectable
OUTLINE/empty-context shapes without loading unknown chunks. An ordinary target in
a loaded chunk must remain selectable beside an unloaded neighbour.

Implementation: `LoadedOutline` adapts the pinned Mojang-mapped Paper 1.21.8 native
`BlockGetter` interface with guarded actual block/fluid/entity reads. It invokes the
native default clip and interaction-shape logic, not collision boxes or material
heuristics. An unknown shape dependency stops visibility at the current ray cell;
entity broadphase uses the native loaded entity index, without requiring off-ray
AABB chunks. Unknown native methods
and ABI changes fail closed. Other Bukkit implementations retain the conservative
public-API halo path; they are not qualified as equivalent native ports.

Executable proof (owned disposable Paper, never a production server):

    (cd adapter && ./gradlew test jar)
    demo/server.sh up
    eval "$(demo/server.sh env)"
    node --test connector/paper/outline-proof.test.mjs
    npm --prefix driver run conformance -- --suite pointing
    demo/server.sh down

The separate operator-only protection fixture creates and restores a remote target,
requires its east neighbour to be actually unloaded, and invokes the production
owner ray. Stone, non-colliding dandelion and the selectable scaffolding rim each
return the native north face while the complete loaded chunk set stays unchanged.
A ray crossing the unknown east boundary returns no hit and also leaves the chunk
set unchanged. A diagonal ray crosses three loaded chunks to a target more than
4.5 blocks away while the off-ray fourth rectangle corner remains unloaded. The
entity broadphase uses its bounded query box; off-ray unloaded corners must not
truncate block or entity visibility.
Scaffolding's middle is a native selectable hole: it is deliberately
not treated as a full cube. The fixture is outside the shipped adapter jar.

Local physical result on the authored change:

    outline-proof PASS targets=stone,dandelion,scaffolding face=north border=unloaded chunks=unchanged target=100015,308,100011

Current native fixture rerun after the delegated-result state fence (source
`27c2533b`, unchanged geometry implementation):

    outline-proof PASS targets=stone,dandelion,scaffolding face=north border=unloaded chunks=unchanged diagonal=hit entity=hit target=100015,308,100011

The full new TAP output is retained in `owner-outline-current.tap`; the earlier
transcript above remains historical rather than being relabelled.

This is native geometry/no-load evidence, not live-model grounding accuracy, owner
story completion, or proof of displayed conversation wording. Hosted Paper
interaction/ws conformance runs the same native check; unit tests alone cannot
establish native ABI compatibility.
