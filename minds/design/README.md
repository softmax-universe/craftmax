# Bounded voxel design (CB-1)

This is an offline design tool, not a build action, model or permission system.
`parseDesign(jsonText)` interprets data, never JavaScript, imports, expressions,
URLs or callbacks. `compileDesign(program)` is the equivalent already-parsed
JSON API. Both return a fresh canonical artifact; neither mutates its input.
The geometry interpreter has no host access. Hashing and PNG encoding use only
synchronous deterministic CPU functions; no reducer or model port is changed.

## Authoring contract

Required invariant: design recognizable parts before requesting execution. A cow
needs four separated ground-reaching legs, a horizontal torso, a distinct head at
one end, muzzle, eyes and contrasting flank patches; a torso box is not a cow.
Use named parts and inspect all four previews. The six recorded examples in
`evals/creative-design/fixtures/` are programs, not live-model success evidence.
The full castle in `evals/recordings/creative-design/castle.json` adds enclosing
walls, a three-wide open entrance, an open courtyard and four raised towers.
Its four committed PNGs and coordinate-only oracle in
`minds/test-support/creative-castle.js` are checked by the same CB-1 test command.
Removing walls/towers/battlements, closing the entrance or filling the courtyard
fails even with convincing part names. The original tower remains an extra
example, not a substitute for this castle. All previews remain offline drafts.

Suggested mechanism: author version-1 JSON with `parts`, each having a unique
`id`, an `op` and the fields below. Coordinate arrays are `[x,y,z]`, y is up.

- `box`, `ellipsoid`, `sphere`, `cylinder`, `cone`: `min`, `size`, `block`;
  optional `shell: true` selects the six-neighbour surface, including end caps.
  Shapes occupy integer cells within `min + [0,size)`. Ellipses test voxel
  centres against half-size radii; spheres require equal dimensions. Cylinders
  and cones have the y axis; cones taper from full bottom radius toward +y.
- `line`: inclusive `from`, `to`, `block`; samples the dominant-axis DDA with
  `Math.round` on each coordinate. Diagonal lines are not necessarily face
  connected. They can be drafts, not promises of supported placement.
- `group`: `children`; each child is another operation. Groups have no block.
- Every operation can have `mirror: {axis:"x"|"y"|"z", at:integer, keep:true}`.
  Reflection maps a cell coordinate to `2*at-coordinate`; `keep` defaults false.
  Mirror across another axis or nest groups for additional symmetry.
- Every operation can have `scale: [sx,sy,sz]` (positive integers 1..16), then
  `translate: [x,y,z]`. Order is child composition → mirror → scale → translate.
  Scale expands each cell to a solid rectangular set of cells at scaled integer
  coordinates; it is not nearest-point sampling. Scale a group to resize a model.
- Parts compose in array order with **last-writer-wins** at shared cells. This
  permits patches, recolouring and joint overlap; the surviving cell retains its
  authoring part ID. There is no duplicate output cell. External grid import via
  `createArtifact(cells)` instead rejects duplicate coordinates, even identical.

Example (the fixtures show complete figures):

```js
import {parseDesign, toBuildParams} from './index.js';
import {renderDesign} from './render.js';
const artifact = parseDesign(JSON.stringify({version:1, parts:[
  {id:'seat', op:'box', min:[0,4,0], size:[5,1,5], block:'minecraft:oak_planks'},
  {id:'leg', op:'box', min:[0,0,0], size:[1,4,1], block:'minecraft:oak_planks'}
]}));
const frames = renderDesign(artifact); // four {png: Uint8Array, ...metadata}
const params = toBuildParams(artifact, {
  origin:{x:0,y:78,z:0}, source:{x:-6,y:78,z:7},
  claim:{min:{x:-8,y:78,z:-8},max:{x:7,y:100,z:7}}
}); // {source, placements}, suitable for typed build job params, not dispatch
```

## Required bounds and artifact identity

`LIMITS` is fixed, never supplied by a model: 1..4096 cells for every intermediate
union/transform and final artifact, 128 operation nodes, depth 8, 262144 total
primitive candidates/transform expansion work. Primitive dimensions are 1..64;
local coordinates and intermediate transforms stay within -128..128 and final
axis extents within 128. Input text is at most 131072 UTF-16 code units (at most
512 KiB UTF-8). No arbitrary iteration, code or external resource is supported.

Artifacts are version 1 with sorted relative `{x,y,z,block,part?}` cells,
`bounds`, `dimensions`, desired `materials` counts and a SHA-256 `revision` of
version+canonical cells, including part labels. `validateArtifact` recomputes
all metadata and rejects changed cells/bills/bounds/revisions. Metadata is not
trusted just because it came from a model. Reordered cells normalize identically.
Strings must be plain namespaced Minecraft block IDs, not block states/NBT.

A valid **draft** can request a block outside the current executor palette.
`toBuildParams` rejects unsupported blocks, invalid world/height coordinates,
source overlap and (when supplied) out-of-claim cells, then uses the existing
`expandBuild` validator/order. Origin is explicit and never inferred. No approval,
source stock, support, visibility or reach is inferred by this conversion. The
controller/adapter must freshly check those at execution. No stock is granted;
survival materials still come from the owner's chest. CK owns server rules.

## Deterministic previews and proof boundary

`renderDesign` returns four 768×768 transparent-background PNGs at azimuths
0/90/180/270, fixed isometric elevation, flat palette and three-face lighting.
All cube corners fit above the labels, with no geometry clipping. Only exterior
faces are drawn; multiple views expose the silhouette, not invisible internals.
This is illustrative solid colouring, not Minecraft textures/translucency.
Unknown colours are magenta and listed in `unmappedColours`, never silently
mapped to another block. Each image labels draft status, the full revision,
dimensions and desired material bill. If the bill exceeds nine entries, it
explicitly points to the full bill in frame metadata. Available stock is always
`null`/unknown, never the desired bill. Frame metadata has the complete bill.

The deterministic CPU PNG encoder uses fixed-Huffman zlib compression and no
platform fonts, graphics stack, textures, clock, RNG or remote dependencies.

Run `node --test minds/test/creative-design.test.js` or guarded `npm --prefix
minds test`; `node evals/creative-design/run.mjs` checks all six fixtures and 24
committed PNG goldens. See the eval README for deliberate golden maintenance.
This proves recorded design geometry/rendering, **not** live-model creativity,
owner-confirmed ghost preview, physical buildability, world equality, material
conservation, launch throughput or CK adoption. Those remain the other CB gates.

The host-only CB-4 [rendered critique loop](critique.README.md) consumes these
four actual PNGs through the recorded/pluggable vision port, revalidates and
rerenders bounded replacements, and always returns a draft without authority.
