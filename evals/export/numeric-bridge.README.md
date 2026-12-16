# Typed Minecraft numeric export (offline, opt-in)

    node evals/export/numeric-bridge.mjs INPUT.json OUTPUT.json [validationFraction]

No training, learner, model selection, inference, runtime adapter or world
connection is included. OUTPUT must not exist. The whole input is validated
before exclusive creation (mode 0600); existing outputs are never overwritten.
The default validation fraction is 0.2, shared with the chat exporter.

## Producer contract

Input is an array of complete ordered games. The envelope is exactly the
version-1 envelope in [README.md](README.md), with a different typed decision
shape. Do not pass chat trajectories or arbitrary tapes to this command.

```json
[{
  "version": 1,
  "seed": "42",
  "runId": "public-fixture-001",
  "sourceRevision": "0123456789abcdef0123456789abcdef01234567",
  "model": {"provider": "fixture", "name": "recorded-planner", "revision": "v1"},
  "provenance": {"source": "fixture", "visibility": "public", "realPlayers": false},
  "decisions": [{
    "observation": {
      "version": "minecraft-observation-v1",
      "features": {
        "position.x": 1.25, "position.y": 64, "position.z": -3,
        "health": 20, "onGround": true
      }
    },
    "action": "mc.goto",
    "disposition": "accepted"
  }]
}]
```

This example is synthetic format documentation, not a captured physical run.
Required invariant: the producer supplies only typed features visible to the
body at that decision, plus the exact original candidate's operation. No state
is guessed from prose; no defaults, padding, clipping, imputation or hidden/final
world observations are allowed. Missing/extra features, arrays instead of named
features, unknown versions, nonfinite numbers, wrong types and extra fields fail.
The producer must classify provenance accurately; metadata validation cannot
detect deliberately misclassified private data. Only explicit public eval or
fixture games with literal `realPlayers: false` are admitted. Missing/unknown
run ID, source revision and model fields fail via the existing chat exporter.

## Versioned vector and vocabulary

`FEATURE_SPEC` defines `minecraft-observation-v1`: fixed vector order is
`position.x`, `position.y`, `position.z` (finite numbers, world coordinates in
blocks), `health` (finite nonnegative health points, not normalized to a presumed
maximum), `onGround` (literal boolean encoded false=0, true=1). The output vector
has exactly five components. Negative zero is normalized to zero.

`ACTION_VOCABULARY` defines `minecraft-operation-v1`: the frozen lexicographic
list of the 31 `mc.*` operation names from `spec/v0.1/ops/`. The exported array
index is the zero-based action ID (`mc.goto` = 13). This is an operation-class
export, not a fully parameterized actuator: arguments, target selection,
permissions, outcomes and executability are NOT encoded. `menu.*`/`villager.*`
and unknown operations are outside this version. Never execute these IDs.
Any changed feature meaning/order or vocabulary membership/order needs a new
version; adding a repository op must not silently shift existing IDs.

Output embeds both specs and their `schemaHash` / `vocabularyHash`: SHA-256
lowercase hex over UTF-8 JSON with recursively lexicographically sorted object
keys, compact JSON separators and no trailing newline. Arrays keep their
semantic order. Hashes do not depend on input game order or object key order.
The schema hash identifies the feature spec, not arbitrary corpus contents.

## Partitions and labels

The bridge calls the read-only `exportTrajectories` for envelope validation,
duplicate-game detection, metadata and whole-game partitioning. The exact
`(seed, runId)` tuple and validation fraction therefore have identical train/val
membership; no independent split implementation exists here. Original decision
order remains meaningful; output games sort by game ID. Inputs are not mutated.

Each output game replaces messages with numeric `decisions`. An accepted row is
`{observation: [...], disposition: "accepted", actionId: 13}`. Rejected, capped
and repaired candidates instead have `contextOnly: true` and
`candidateActionId`, NEVER `actionId` or any other label field. All candidates
are validated even when excluded from labels. All-context games remain whole
and carry no labels. Consumers must use only accepted `actionId` fields as
labels; a successful replacement never relabels its rejected original.

Tests (offline only):

    node --test evals/export/numeric-bridge.test.mjs evals/export/trajectories.test.mjs
