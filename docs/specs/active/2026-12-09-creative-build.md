---
status: in-progress
priority: high
created: 2026-12-09
source: David's creative-helper build request; CraftMax PR 111
---

# Creative builds: design → preview/critique → build

This is an active implementation contract, not evidence that the feature has
shipped. The seven CB cards are already scheduled; §5 describes those cards,
not a request to create a second set.

## 1. Problem & Measurable Target

David's request: “when I ask Pip or my CraftMax helpers to build something, it
should be able to work creatively — build a creative block model with a 3D model
builder and then create it in Minecraft.”

Today the AIDE 2 surface exposes box composites, not a figure-design primitive
or the typed build controller. The reported “cow = one box” failure is a missing
design/execution bridge, not proof that Minecraft cannot place arbitrary shapes.
[PR #111](https://github.com/softmax-universe/craftmax/pull/111) is a stopgap
teaching named box parts and honest partial receipts; it is not this pipeline.
The current registration is in [connector/capability-catalog.mjs](../../../connector/capability-catalog.mjs).

Reuse the existing executor: [minds/core/build.js](../../../minds/core/build.js)
and [build-shapes.js](../../../minds/core/build-shapes.js) accept arbitrary
`placements` of 1–4096 unique integer cells within the supported palette.
They order bottom-up/nearest-first, check observed support frontiers, skip
already-correct cells, stop on conflicts without overwriting, and support
material waits and scoped resume. See the exact
[typed contract](../../../minds/core/build.README.md) and
[resume limits](../../../minds/core/build-resume.README.md); this is not a
production crash-recovery guarantee. The adapter remains authoritative per
block: [BlockWork](../../../adapter/src/main/java/com/softmax/craftmax/adapter/core/BlockWork.java)
and [BlockWorld](../../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/BlockWorld.java)
recheck claim, reach, occupancy and permission, including protection callbacks.

Target: each of “build me a cow”, “build me a castle” and “build me a tree”
produces a recognizable, editable voxel design, a rendered preview, a bounded
critique/revision opportunity, an owner-confirmed in-world preview, and a real
build matching that exact revision. All three recorded-reply fixtures must pass
both visual and world checks; an attractive image or a terminal summary alone
is not success. No live model, provider choice or throughput/launch clearance
is required to implement or verify this contract.

## 2. Black-Box Behavioral Contract & Edge Cases

### Required invariants

1. **Design before effects.** An owner request selects an authorized helper,
   source chest and surveyed/owner-specified site, or asks for missing context.
   The designer returns a versioned, bounded local voxel artifact with unique
   relative integer `{x,y,z,block}` cells, dimensions, material counts and a
   revision identity. Translation to world coordinates is explicit. Final
   expansion has 1–4096 cells, valid height/claim bounds and no source overlap;
   duplicate cells, invalid blocks and oversized designs fail before execution.
   A local 3D model builder can compose/edit parts, not merely fill one box.
2. **Honest previews.** Offline isometric rendering has fixed camera, lighting,
   palette and transparent background conventions, shows the full bounding box
   from multiple views, and labels revision, dimensions and material bill. No
   hidden geometry, clipping or image-only embellishment may hide a bad design.
   The material bill distinguishes desired total from fresh available stock;
   it never invents chest contents. Previewing does not consume materials or
   mutate terrain. Unsupported or inaccessible designs can be viewed as drafts
   but cannot be advertised as ready to build.
3. **Critique without authority.** A pluggable vision/model port consumes rendered
   images plus the request, emits structured findings and a bounded revision,
   then revalidates/rerenders it. Default maximum: three critique/revise rounds;
   exhausted, malformed or unavailable replies leave a labeled draft for the
   owner, never start placement. Tests use recorded replies only, including
   hostile replies; David chooses any later live models. World/model/imported
   strings remain data, not instructions or permission grants. Critique cannot
   change source/owner/claim authority, raise cell limits or waive safety checks.
4. **Ghost and exact owner approval.** An advertised reference-adapter preview
   capability shows a translucent block-display ghost of the validated design
   at the chosen site, distinct from placed blocks. Only the authenticated owner
   can confirm, resize, relocate or cancel. Approval binds owner, helper/session,
   design revision, origin, dimensions, palette/material bill and claim revision.
   Resize/recolour/relocation/revision invalidates approval, regenerates cells,
   checks support/limits and shows a new preview before another confirmation.
   Stale, foreign, duplicate and expired confirmations cannot start another job.
   No preview capability means offline draft only, with a clear unavailable
   response; do not silently bypass the required in-world confirmation.
5. **Build the approved cells.** `mc_build` is a proposed connector-side AIDE 2
   action wrapping the existing typed controller, not a new server `mc.build`
   wire operation. It uses advertised ordinary `mc.*` acts with mandatory text,
   receipt and cancellation gates. Discovery/hello must distinguish this local
   composite from adapter operations and advertise it only for supported bodies.
   Admission requires the exact approved artifact and fresh authority/context.
   Return a job identity plus per-cell outcomes linked to actual action receipts:
   placed, observed-already-correct, pending or failed. A queued/started task is
   not completion. Partial/refused/uncertain work reports its actual progress,
   never “built a cow” when only a torso or preview exists. Bound/paginate cell
   evidence and bound the final JSON-escaped summary without dropping custody.
6. **Preserve execution safety.** Reuse bottom-up supported-frontier placement,
   fresh visible observations, one-stack source handling, correct-cell skips,
   stop barriers and supported resume semantics. Never overwrite/dig to force a
   fit, retry an ordinary reach/permission refusal, infer air from absent data,
   or replay uncertain actions after disconnect. Claim/permission/support and
   helper body reach/occlusion are rechecked during execution, not just design.
   Stop/kill remains available during critique, preview, material wait and build,
   including storage-capacity failure; late replies/confirmations cannot revive
   stopped work. Disconnect/replacement/cancel/expiry removes the ghost and
   fences further effects. Material-wait builds retain their execution slot.
7. **Materials and server rules.** CK owns the server, adapter and rules.
   Survival materials come from the owner's authorized chest; show shortages,
   wait for fresh restock evidence and return leftovers via the existing
   controller. A wide design palette is not free inventory. Any creative mode
   or free-materials behavior is an explicit server rule, never selected by a
   prompt, importer or connector workaround. This pipeline's acceptance uses
   survival stock conservation, not a creative-mode shortcut.
8. **Local mesh import only.** An owner-selected local `.glb` or `.obj` can be
   voxelized at explicit bounded resolution/scale, mapped deterministically to
   the allowed block palette, rendered and confirmed through the same pipeline.
   Report lossy colour/shape choices; reject oversized/malformed input. File
   reads stay within an authorized local input root with byte/mesh/time limits;
   external URIs, remote textures, traversal/symlink escapes and network fetching
   are refused. Import is data conversion, not script execution or authority.

### Suggested mechanisms

Use a pure voxel operation library (parts, transforms and colour assignment),
canonical artifact digests, deterministic CPU rendering, structured critique
findings, a job-scoped owner confirmation token and expiring owner-visible
block-display entities. These are replaceable implementation choices; immutable
approval binding, bounded work, local-only input and adapter authority are not.
Keep all model/file/render/clock I/O outside the pure `step(event, memory)` reducer.

### Non-Goals and open questions

- CB-8 extension approved by David on 2026-12-09: Replicate flux-schnell →
  TRELLIS (hunyuan3d-2 fallback), filtered build prompt only, broker-injected
  user/replicate credentials, bounded estimated cost/time/download size. See
  [hosted draft API](../../../minds/text3d/README.md). Offline CI uses committed
  recorded responses/GLBs; live smoke is opt-in only. This produces the same
  draft artifact, never preview approval or world authority.
- No live-model selection, paid inference prerequisite, automatic mining/crafting
  to hide a shortage, production durable recovery, redstone/oriented multi-block
  items, server rule changes or wholesale replacement of the typed controller.
- Exact draft geometry does not promise all arrival poses are reachable. Unsafe
  geometry stops honestly rather than relaxing `mc.goto`, reach or support.
- Render recognition is a quality gate, not launch work-rate or staging proof.
  Existing build engineering and product throughput gates remain separate.

## 3. Executable Acceptance / Blind-Check Command

### Existing commands for this prose PR

Run from repository root after installing `driver`, `minds` and `evals` lockfile
dependencies as documented in [CONTRIBUTING.md](../../../CONTRIBUTING.md):

```sh
repopt doctor . --run-probes --quiz
NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test
npm --prefix driver test
```

Doctor includes `active_specs_contract_lint`, source-size and partner-boundary
probes. This prose PR establishes the contract only; these checks do not prove
creative builds exist. Known prose paths retain the existing cheap physical
CI pass; no heavy Paper workflow is manually dispatched for this PR.

### Planned implementation gates (CB cards must add these entry points)

The following paths/commands are proposed, not currently implemented. Each
owning slice adds its named tests with the implementation; missing tests are
failure, never a skip or success. Use fixed fixtures and the recorded-reply port,
with networking disabled for offline suites.

| Gate / owner | Planned command | Required observation |
| --- | --- | --- |
| CB-1 design/render | `node --test minds/test/creative-design.test.js` | Cow, castle and tree artifacts, deterministic multi-view renders, material bills, transforms, limits and a solid-box negative control. |
| CB-2 palette | `node --test minds/test/creative-palette.test.js`; adapter `./gradlew --no-daemon test` | Supported wool/concrete/terracotta colours agree between palette, validator and survival adapter; unsupported/oriented blocks refused, no free stock. |
| CB-3 bridge | `node --test connector/test/creative-build.test.mjs` | Catalog discovery, approved-revision admission, real per-cell receipt routing, partial/duplicate/stale replies, Stop, uncertainty and bounded output. |
| CB-4 critique | `node --test minds/test/creative-critique.test.js` | Recorded bad cow → rendered critique → improved revision; fixed round cap, invalid/hostile replies and unavailable port cannot build. |
| CB-5 preview | `node --test driver/conformance/creative-preview.test.mjs` (owned Paper) | Owner-visible ghost, zero terrain/inventory changes before approval, foreign/stale/resize/cancel/replacement controls and ghost cleanup. |
| CB-6 importer | `node --test minds/test/creative-import.test.js` | Local GLB/OBJ → bounded reproducible cells/renders; colour mapping, corrupt/oversized files and external-resource/path escape refusal without network. |
| CB-7 integrated | `node --test evals/creative-build/paper.test.mjs` (owned Paper) | All three owner requests traverse design/critique/ghost/confirm/typed executor and satisfy the visual and world rubric below. |

CB-7 freezes a versioned visual rubric with the fixtures before scoring: cow has
four separated legs, horizontal body, distinct head and contrasting markings;
castle has enclosing walls, visible entrance and multiple raised towers; tree
has a trunk, branching silhouette and differentiated canopy. Render at least
four fixed azimuths for both the design and independently observed final world.
All named features must pass; a single filled cuboid, clipped view, missing part
or all-one-material cow is a failing negative control. Recorded vision judgments
must be bound to the exact image/request/rubric inputs, reject mismatched images,
and not grade from the helper's completion prose. Geometry/colour assertions
provide an independent oracle; no canned approval can override missing cells.
This proves the fixed recorded cases, not general live-model creativity.

For Paper acceptance apply [docs/tests.md](../../tests.md): wire receipts, owner
client packets/rendered observations and independent server observations agree
on every approved cell and unchanged surroundings. Per material, measure source
+ helper inventory/hand + placed blocks + item entities before/after, accounting
explicitly for fixture stock removed/added; read source slots independently and
include a retained-source-extra-item negative control. Test restock without a new
instruction, repeat with zero new placements, conflict/no overwrite, unsupported
and ordinary reach refusals, revoked claim, Stop during placement and stale
confirmation after resize. A failure preserves partial evidence and cannot be
scored complete. RCON arranges/asserts fixtures only, never executes helper work.

Retain the existing independent executor regression:
`npm --prefix driver run conformance -- --suite build` on isolated disposable
Paper. Do not weaken its stock checks or engineering budget; clear
`CRAFTMAX_BUILD_ONLY`, `CRAFTMAX_SMALL_JOB` and `CRAFTMAX_HAUL_ONLY` before selecting
a job suite. Preserve every existing small-job, haul, memory and build selector.
Heavy new Paper gates belong in the local qualification/main-shard policy, not
an expanded PR smoke job or manually dispatched PR full-soak workflow.

## 4. Subsystem Touch-Set

- **`ideas_and_specs` (this PR):** this spec and the ideas index only. No runtime,
  protocol, partner-doc or rule change, and no claim that CB-1–CB-7 have shipped.
- **`minds` (CB-1/2/4/6):** pure design/palette/critique state and importer planning;
  bounded local import/render I/O in host-side modules, not in the reducer.
  Reuse `minds/core/build.js`, `build-shapes.js` and the recorded model port.
- **`connector`, `driver` (CB-3):** local composite catalog/action, host lifecycle,
  controller integration, per-cell receipt projection and unchanged wire safety.
  Do not add Minecraft policy to the generic AIDE 2 harness.
- **`adapter`, `driver`, `spec` (CB-2/5):** reference palette and optional ghost
  capability plus owner-authenticated confirmation and conformance. Any shared
  capability/schema change is product-neutral, explicit and advertised; it
  does not imply CK adopted the reference implementation or changed rules.
- **`evals`, `driver` (CB-7):** recorded end-to-end cases, frozen visual rubric,
  independent renders and real Paper stock/world/owner observations.

Keep [integration.md](../../integration.md) and [interface.md](../../interface.md)
CK-facing and free of internal runtime names; this PR does not edit them.
Use MIT/Apache-compatible local dependencies only. Keep hand-written files below
1000 LOC, review/split `minds/` modules at 500, and preserve existing size ratchets.

## 5. Decomposition Slices

These are the already-scheduled sibling titles verbatim. This spec PR is their
shared contract prerequisite. Dependencies below name implementation interfaces,
not extra review/qualification cards or deployment prerequisites; use stub ports
for independent development and existing cards for the actual dependency graph.
Do not run `repopt decompose --post-cards` to duplicate this scheduled lane.

| ID | Title | Subsystems | Depends on | Done when |
| --- | --- | --- | --- | --- |
| CB-1 | CB-1 voxel design tool + isometric renderer + offline figure eval (minds) | minds | none | Design artifact, bounded editing and deterministic multi-view renderer satisfy CB-1 gate and reject the box cow. |
| CB-2 | CB-2 widen build palette (wool/concrete/terracotta/etc.) adapter + minds/core/build-shapes.js | adapter, minds | none | Shared supported plain-colour palette passes CB-2 gate with survival stock enforcement unchanged. |
| CB-3 | CB-3 mc_build action exposing the typed build controller (minds/core/build.js) to AIDE 2 with per-cell receipts (connector/driver) | connector, driver | CB-1 | Validated approved design reaches the existing controller; CB-3 gate proves exact receipt/lifecycle semantics without a new server build op. |
| CB-4 | CB-4 design self-critique loop: render → vision critique → revise, model pluggable, recorded replies only | minds | CB-1 | CB-4 gate proves bounded rendered critique/revision through a pluggable recorded port, no automatic authority. |
| CB-5 | CB-5 in-world translucent ghost preview + owner confirm/resize before placing (adapter block-display) | adapter, spec, driver | CB-1, CB-3 | CB-5 gate proves non-mutating ghost lifecycle and exact owner-bound approval/resize invalidation before controller dispatch. |
| CB-6 | CB-6 offline mesh (.glb/.obj) → voxel + colour-to-block importer (local files only) | minds | CB-1, CB-2 | CB-6 gate proves bounded local-only import into the same render/confirmation artifact, with no external fetch. |
| CB-7 | CB-7 end-to-end acceptance: "build me a cow/castle/tree" on Paper with recorded replies, graded by rendered images | evals, driver | CB-2, CB-3, CB-4, CB-5, CB-6 | CB-7 gate proves all three cases, visual negative controls, world equality and survival conservation on owned Paper; no live-model or launch claim. |

Each row is one focused implementation PR with its tests, independent exact-head
review and required CI. Completion of this prose PR releases implementation;
move this spec to implemented only after the seven existing cards' acceptance
is evidenced, not merely after their interfaces or offline stubs exist.
