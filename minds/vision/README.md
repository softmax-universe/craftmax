# Snapshot-only virtual POV (offline slice)

`renderSnapshot(snapshot, camera, options)` returns `{width, height, rgb}`;
`rgb` is a row-major, tightly packed `Uint8Array` (RGB, no alpha or encoding).
This pure module performs no I/O, connector calls, movement, or authorization.

Input is an explicit normalized snapshot `{blocks: [{x,y,z,block}]}` with
integer world voxel coordinates and namespaced Minecraft block IDs. It does
not fetch or merge observation sources. Only supplied cells can colour pixels;
missing cells and observed air are empty for this illustrative renderer.
Unknown materials are opaque magenta, air variants are empty, and all other
materials are opaque full cubes (including glass). Conflicting observations of
the same cell throw before rendering/targeting, including air/solid conflicts;
identical duplicates are accepted. Entities are not rendered in this slice.
There is no inferred terrain, persistent cache, texture, lighting, or live data.
Colours come directly from the read-only `BUILD_PALETTE`.

Camera: `{eye:{x,y,z}, yaw:0, pitch:0, fov:70, width:144, height:96}`.
Angles are degrees: Minecraft yaw 0 faces +Z, +90 faces -X; positive pitch
looks down. FOV is vertical. Screen `{x,y}` is normalized [0,1], top-left origin;
pixel (x,y) samples `((x+.5)/width, (y+.5)/height)`.
`screenRay` returns a unit direction, `turnScreen` returns a new virtual camera
whose centre ray points along that direction, and `projectPoint` returns a
normalized screen point (or null outside the viewport/behind the eye).
Projection alone does not prove visibility. `targetScreen` traces the same ray
as rendering and returns the nearest observed opaque `{x,y,z,block,distance}`
or null. `distance` is world units along the normalized ray.

Required invariants: no live-world lookup or new action authority; deterministic
snapshot-order-independent RGB; bounded allocation and traversal. Limits:
10,000 input cells; width <=320, height <=240; distance <=128 (default 64);
steps <=512 (default 128); render pixels*steps <=10,000,000. A step visits one
voxel, including the origin voxel. Exhaustion returns no hit, not a guessed
surface. DDA uses floor/half-open voxels, advances all axes at exact corner
or edge ties, and ignores edge-only cells. Direction components below 1e-14
are zeroed to stabilize exact axis camera angles. Input is never mutated.

Suggested verification:

    node --test minds/test/vision-render.test.js minds/test/vision-camera.test.js

The gold/blue gate has a fixed RGB digest plus per-material assertions. Tests
also cover nearest occlusion, negative/axis/corner rays, absent snapshot cells,
conflicts, budgets, arbitrary camera projection inverses, and visible centre
round-trips through pixel quantization (half-pixel tolerance).

Physical acceptance is UNQUALIFIED: no Paper movement/`walk_toward`, connector
`see`/`turn`, default-off tool/prompt snapshots, host encoding, model vision
eval, entities, or claim/reach integration is implemented or certified here.
Those remain deferred. This module does not satisfy or close the whole
[vision observation idea](../../docs/ideas/vision-observation-mode.md) or #146.
An observed target is not permission to act on it.
