# Minecraft product coglet

Pure Minecraft policy, architecture planning and receipt projection. The host
and adapter retain all world-effect authority.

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
