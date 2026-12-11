# Offline local mesh import (CB-6)

Required invariant: import is bounded data conversion to a CB-1 draft, never
execution, approval, stock or permission. CK retains server/adapter rules;
survival blocks must still come from the authorized owner's chest. No network,
model provider, remote texture, scripts or text-to-3D service is used.

Run from repository root on Linux:

    node minds/import/cli.js /absolute/authorized/root models/stool.obj 12,10,12 /new/output --hollow

Or import `importMesh({root,file,size:[x,y,z],hollow:false})` from
`minds/import/index.js`. Output is `{artifact,report}`. Pass `artifact` unchanged
to CB-1 `renderDesign` and explicitly translate with `toBuildParams`; continue
through the existing ghost/owner-confirmation pipeline before execution. The
CLI writes import.json and four PNGs into a new output directory, refusing
existing directories. It does not dispatch Minecraft acts.

## Bounds and file custody

`size` is a positive integer bounding box, product <=4096, each axis <=128.
Isotropic fitting preserves aspect ratio and y-up; minimum coordinates move to
zero. Flat axes occupy one cell. The full requested volume is capped, not only
the hollow result. Fixed limits: 8 MiB/file, 16 MiB aggregate, 32 reads, 24576
vertices, 8192 triangles, 122880 aggregate decoded GLB attribute/index rows
(at most four numbers per row, including distinct aliased accessors),
2 million triangle/cell candidate tests, five seconds
of cooperative host work, PNG <=2048/axis and <=1048576 pixels. Inputs exceeding
limits fail without partial artifacts. Files changing during reads are refused.
The deadline is a bounded-work safeguard, not hard real-time OS preemption;
fixed byte/work bounds also constrain synchronous parsing and PNG decompression.

The owner supplies an absolute authorized input root and relative mesh filename.
Resource paths are relative to the mesh directory (MTL texture paths relative to
its library). Absolute paths, URI/data schemes, traversal, percent escapes,
backslashes and all subordinate symlinks are rejected. Descriptor-relative walks
through Linux `/proc/self/fd` pin each directory and use O_NOFOLLOW on every
component; ancestor replacement cannot redirect a read outside the pinned tree.
Other operating systems fail closed until an equivalent anchored reader exists.
The selected root itself is canonicalized as owner-authorized; it is not a
model-chosen root. No subprocess, eval, fetch or URL loader is used.

## Supported format subset

OBJ: finite y-up vertices, normalized RGB vertex colours, optional unit homogeneous
coordinate, positive/negative face indices, triangles and convex planar polygons,
UV/normals, inert labels/smoothing, local MTL diffuse Kd and PNG map_Kd. Concave,
self-intersecting/nonplanar polygons and unsupported directives fail explicitly.
GLB v2/glTF2: one embedded BIN, static triangle primitives, indexed/nonindexed
positions, affine matrix or TRS node hierarchy, normalized/float COLOR_0, diffuse
baseColor factor and embedded PNG baseColor texture/TEXCOORD_0. External and data
URIs, extensions/compression, sparse accessors, animation, skinning, morphs and
unsupported material textures are refused. Node cycles/reuse are refused; distinct
nodes can instance a mesh. Bounds/alignment/indices are checked before use.
PNG: CRC-checked, noninterlaced 8-bit gray/RGB/indexed/gray-alpha/RGBA. Transparency
at sampled texels is refused rather than silently treated as a solid block.

## Geometry and colour loss

Suggested mechanism: conservative triangle/unit-cube separating-axis overlap,
closest-surface barycentric colour/UV sampling, nearest-neighbour repeated PNG
texels. Nearest palette uses CB-2 BUILD_PALETTE squared Euclidean sRGB byte
distance; lexicographic block-ID breaks ties. This is not a perceptual colour
metric or exact physically based glTF shading. GLB vertex colours and base factors
stay linear through interpolation and decoded-texture modulation, then encode to
sRGB bytes once for palette lookup; OBJ colours retain their byte-space convention.
Original render swatches remain
stable; additional CB-2 colours render from its canonical table.

`hollow:true` keeps intersected surface cells. Otherwise boundary-air flood fill
fills sealed cavities, propagating nearest six-neighbour surface materials with
fixed ordering. Open meshes remain surfaces unless voxel resolution seals their
openings. Thin/close features can merge, cavities may disappear, overlapping
triangles select the closest surface (input order breaks equal-distance ties).
Degenerate triangles are counted/ignored; an entirely degenerate mesh fails.
`report` records scale/grid, surface/interior counts, colour errors and warnings.
Results do not claim support/reach/buildability or available stock.

## Verification and fixture licensing

    node --test minds/test/creative-import*.test.js

`evals/creative-import/fixtures/` holds original analytic stool OBJ and textured
cube GLB, dedicated under CC0-1.0, plus canonical artifact JSON and four PNG
views each. `make-fixtures.mjs` regenerates original meshes; deliberate golden
updates use `update-goldens.mjs`. Tests only compare, never regenerate goldens.
Review geometry, material counts and all views before accepting a golden update.
Offline tests cover shape separation, solid/hollow counts at exactly 4096 cells,
colour oracle, determinism, CB-1 conversion, parser corruption and local escapes.
This is not live-model creativity, Paper stock conservation or integrated CB-7
acceptance; the importer changes no controller, world, materials or server rules.
