# Minecraft product coglet

Pure Minecraft policy, architecture planning and receipt projection. The host
and adapter retain all world-effect authority.

## Offline multi-story compute regression

`cargo test --locked -p craftmax-minecraft-product` runs the authored mixed-plan
checkpoint test. The native WAMR budget test additionally needs the real release guest:

```sh
CARGO_PROFILE_RELEASE_LTO=true CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
CARGO_PROFILE_RELEASE_OPT_LEVEL=z \
RUSTFLAGS='-C link-arg=--max-memory=16777216 -C strip=symbols' \
cargo build --locked --release --target wasm32-wasip1 -p craftmax-minecraft-product
CRAFTMAX_PRODUCT_WASM="$PWD/target/wasm32-wasip1/release/craftmax_minecraft_product.wasm" \
cargo test --locked -p craftmax-minecraft-product --test multistory_budget -- --ignored --nocapture
```

The fixture uses 45 input steps across four stories, encoded Actor receipt history,
and a pending flight. It requires a committed `model.result`, a staged plan, no
validation repair, and at least 25% headroom under the unchanged 100M budget.
It proves offline compute/validation only, not live planning or world completion.

A second case plans five stories over 50 prior receipts (47 single-fill rows and
three build-plan rows). It runs through `decision()` and `request()` in the
ordinary tests, and under the compute budget in the ignored WAMR tests.

## Planner-owned completion requirements

Construction decisions declare `completion_requirements` from `active_request`,
not a keyword interpreter: `[{"name":"door","any_of":["minecraft:spruce_door"]}]`.
The planner interprets language, exclusions, materials and requested features
(including roofs and furnishings); `[]` explicitly declares no separate feature
requirements. Missing/null declarations block construction completion. This is
independent of the advisory `build_brief`. Requirements are bounded (32 names,
16 exact non-air registry IDs per name), append-only within a goal, retained on
confirmation/continuation and additive steering, and reset on goal replacement.
Old stored jobs with no declaration must declare requirements before completing.

Only current, explicitly verified, complete placement receipts from the adapter,
coordinator or actor supply evidence. Exact registry IDs come from
`result.evidence.changed[].to` with integer `pos` coordinates, never planned
arguments, notes or status prose. Compaction retains the validated
`confirmed_blocks` fact separately from lossy arguments/prompt summaries; repeated
compaction and continuation preserve it. Missing evidence on a `done` claim gets
at most two corrective planner rounds, then `needs_help`; no builder or fallback
recipe is dispatched by the gate.

This necessary material-presence check does **not** prove quantities, geometry,
placement location, usability or continued world presence after later edits.
The planner must still inspect its work, and the independent build verifier is
unchanged and authoritative for physical acceptance. Upstream Coglet's pinned
`sdk/fast-loop/src/policy.rs` already owns generic prediction/receipt verification;
this module adds only the Minecraft registry/changed-cell projection, not a new
engine, memory system, or runtime. No Coglet pin change is needed.

Offline regressions: `cargo test --locked -p craftmax-minecraft-product` (including
`cottage_features` and `completion_requirements`). Authored decisions and receipts
prove the contract, not live model planning or Fabric build quality.

## Deterministic blueprint and feasibility planning

`architecture::Blueprint` compiles facing-rotated relative clear/place volumes,
shells/sides, openings, keep cells, soft acceptance and explicit overrides. The
compiler bounds expansion to 6,000 cells and each extent to 40 blocks. Static
support-chain BFS rejects disconnected floating islands; it is not world support
proof. `placement_order` requires observed air and observed support and respects
gravity. `clear_boxes` produces top-down, mouth-inward boxes no larger than
3×1×3 without crossing excluded cells. `verify` reports correct/missing/wrong/
unknown cells; `repair` targets only observed mismatches, preserves protected
cells, and requires reobservation after replacement digs. Shopping lists expose
inventory deficits separately from conditional dig-drop credit.

`blueprint_plan` and `knowledge_plan` are installed local planning skills. They
return advisory data, never dispatch placements, infer permission, or count as
completion evidence. Unknown world cells remain unknown. Single-cell placement
proposals must still pass ordinary skill and adapter checks.

`knowledge::vanilla()` embeds pinned Minecraft 1.21.8 recipes, harvest tools,
natural ore/block sources, smelting, fuels and block support facts. The bounded
solver consumes hypothetical stock across dependencies, tries alternative
recipes without sharing spent stock, and explains unavailable sources/tools.
Failed receipt envelopes receive `knowledge.blocker`, `missing` and `explainGap`
without additional model calls or changing the raw adapter result. Supplied
inventory/known sources are advisory snapshots, not freshness or visibility
proof. Special recipe serializers, smithing and arbitrary server/modded facts
are not inferred.

Provenance: ported from Softmax-Universe/coworld-minecraft commit
736906bc661d367a6406601f13cbae9d678f955e, especially
`bot/blueprint/{format,bank,library,executor}.js` and
`bot/skills/{knowledge,answers,plan-for}.js`. This port exposes the pure planning
mechanisms rather than copying the upstream bot executor or granting its world
assumptions. Generate the checked-in facts with:

    npm --prefix connector ci
    node scripts/generate-product-knowledge.mjs

The generator uses connector's pinned `minecraft-data` and vanilla recipe data;
runtime planning performs no network or JavaScript execution. Test with:

    cargo test --manifest-path coglets/minecraft-product/Cargo.toml

The pinned Coglet checkout under `examples/coglet-companion/.source/coglet` must
exist first (see the companion build script). Tests use authored offline
observations, not live Minecraft acceptance or live model inference.
