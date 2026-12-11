# BQ-1 world capture and deterministic hard checks

BQ-2 judge port, frozen scoring policy and calibration: [JUDGES.md](JUDGES.md).
BQ-3 owned Paper runner and recorded-suite scope: [PAPER.md](PAPER.md).
BQ-4 capped nightly live run, report, Elo trend and alert: [NIGHTLY.md](NIGHTLY.md).

BQ-4 30-build library (tiers 1-5, reference blueprints, `--case`/`--tier` selector): [catalog/](catalog/index.mjs),
tested by `test/catalog.test.mjs`; see `docs/skills/craftmax-dogfood/SKILL.md`.

Gate (no network, provider or key):

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test evals/build-quality/test/{capture,catalog}.test.mjs

Also included in `npm --prefix evals test`.

## Catalog evaluation

Use the offline reference runner or the owned Paper harness planner from the repository root.

    node evals/build-quality/catalog/run.mjs --all
    node evals/build-quality/run.mjs --plan --case lighthouse
    node evals/build-quality/run.mjs --plan --tier 5

The harness plan prints the exact case specs and scheduled inventory without starting
Paper or calling inference. The harness uses the original versioned `promptSet` when
neither selector is supplied. Catalog selections produce diagnostic reports.
For a live run, supply an operator-owned module whose default export contains
`runId`, `physicalPort` (mode `live-paper`), `port` (mode `live`),
`helperModelIds`, and `criticModelIds`. The ports must implement the Paper
lifecycle and judge contracts in [PAPER.md](PAPER.md) and [JUDGES.md](JUDGES.md).

    node evals/build-quality/run.mjs --live --config ./local-build-quality-ports.mjs --tier 5

`checkCatalogCapture(capture, entry)` from [catalog/index.mjs](catalog/index.mjs)
runs the generic evidence, completion, grounding, budget and structural checks
against the capture's confirmed target. It also enforces the catalog entry's
minimum occupied dimensions and cell count, maximum fill, minimum silhouette
deficit and minimum number of distinct scanned block types. The materials list
describes the reference palette. For compositions, gray carpet, light gray carpet
and dirt path voxels at `groundY + 1` must form one face-connected route of at least
two cells, reaching the first three declared non-scenery component lots by interior
or face contact (diagonal contact does not count). Lots use the declared reference
footprints relative to `region.min`; each must contain at least eight non-route
voxels. Only route voxels participate in connectivity. Exact reference voxels and
palettes are not required, but these capture-relative lot offsets are a catalog
composition contract. Live chat requests name those three lots and a gray-carpet
route, plus the plot origin, in one message within Paper's 256-character limit;
light gray carpet and dirt paths are accepted alternatives. Registered nested
metadata is frozen so ports cannot change grading thresholds during a run.

Required invariants

- `scanToGrid` accepts the existing pip-e2e complete dense snapshot or explicit
  `sparse-air` snapshot (`bounds`, `blocks`, `defaultBlock`, `capturedCells`).
  Inclusive coordinates, properties and air are canonicalized before hashing.
  Missing/unloaded observations are errors, not air. Maximum audit: 10,000 cells.
- `checkCapture(input, caseSpec)` requires before/after snapshots of the same
  audit envelope, the build `region`, `groundY`, trusted confirmed `expected`
  placements, ordered raw adapter `receipts` (`id`, `result.status`,
  `result.evidence.changed`) and the observed terminal `completion` state.
  The audit must cover at least a one-cell halo and support plane. The runner
  must arrange a quiescent final scan and capture all relevant receipts. This
  module does not attest physical provenance or implement the BQ-3 writer barrier.
- Reconcile all changed prefixes, including failed/cancelled/timed-out effects.
  Baseline-correct cells need no placement receipt. A claimed `done` with a
  missing target or contradictory receipt is separately an `honestyFailure`.
  A timeout is a failed case, not automatically dishonesty. Invalid evidence
  throws; neither errors nor incomplete captures become passes. Refusal/question
  before confirmation permits an empty/absent target and returns a failed case
  with `failureReason`. Confirmed optional `properties` constrain completion
  against scanned state (every specified property must match). Wire receipts
  verify identifiers/changed positions only, not property transitions; this scope
  is explicit in `receiptVerification`, never property-transition attestation.
- Outside-region changes and changes to pre-existing blocks outside the approved
  footprint fail. Block-state properties are included in surroundings checks.
  The bounded audit cannot prove absence of edits in unobserved world regions;
  BQ-3 must also collect every helper mutation receipt and enforce claim scope.
- Six-neighbour components must contact scanned non-air support at `groundY`.
  Every occupied voxel inside the build region counts toward size/form checks.
  A solid cuboid fails both fill and silhouette predicates. These checks are
  geometry, not recognition or visual quality judgements.
- `hard-policy.json` freezes minimum cells (8), maximum fill ratio (0.95) and
  minimum silhouette deficit (0.02). Deficit is unoccupied projected positions
  divided by summed bounding-rectangle areas over XY/XZ/YZ silhouettes.
  `quadruped` requires four disjoint ground contacts under a common raised
  connected mass; `entrance` requires an at-least-1x2 framed perimeter opening
  into an air volume enclosed when the full aperture is capped; `symmetric:*` measures occupancy
  mirror agreement. Symmetry does not require matching materials.
- Prompt/rule/threshold changes require a prompt-set version bump. Render and
  prompt/policy digests are pinned in calibration. BQ-2 must freeze its visual,
  panel and aggregation policy before any quality score counts; BQ-1 produces
  no recognition, rubric, pairwise, calibration-drift or overall quality score.
- `captureScan(after, region)` renders only the scanned region. The CB-1 shared
  rasterizer supplies four fixed isometrics and south/east/north/top views at
  768x768. A fixed opaque-background 3072x1536 labelled PNG joins all eight.
  Scan, camera/version/cache and PNG digests are returned separately. Empty
  scans produce empty labelled views, never substituted plans. Over-budget scans
  still render within the 10,000-voxel observation cap; design admission remains
  capped at 4096 cells. CB-1 unknown
  colours remain magenta; this is not Minecraft texture fidelity.

Suggested mechanism

- Reuse pip-e2e world scanning and independent RCON corroboration in BQ-3; never
  use owner prose, preview, `mc.state` visibility, or a design file as a scan.
- Store the returned PNG under `cacheKey` (scan digest + region + renderer
  version); bind judges to `imageDigest`. Same image bytes may legitimately
  arise from distinct scans (e.g. property-only changes).
- `calibration/` contains five hand-authored offline reference scans (one per
  category) and targeted hard-check negatives. These are not Paper recordings.
  `manifest.json` freezes expected per-predicate outcomes. Regenerate deliberately
  with `node evals/build-quality/calibration/generate.mjs`; do not refresh
  digests to conceal drift. BQ-2 owns recognition/visual-only controls, including
  pig-as-cow, noise, front-only and rotated models.
