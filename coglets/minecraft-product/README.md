# Minecraft product coglet

Pure Minecraft policy, architecture planning and receipt projection. The host
and adapter retain all world-effect authority.

## Native runtime inbox

The guest reads the original `/data/inbox.jsonl` on `runtime.inbox` wakes from
its own product ID. The wake index, message ID and turn must match the retained
line. Sender and event source must both be PLANNER for `llm.reply`, or BODY for
`action.outcome`. Request/action IDs and turn correlation are checked against the
pending job. The next inbox index lives in the same transactional product state
as the job: duplicate wakes, including after reopening, do not repeat effects.
Direct `model.result` and `body.receipt` events remain supported with their
existing independent source-sequence fencing.

Native `llm.reply.output.text` is the decision JSON; only nested
`error.retryable: true` enables a policy retry. The common native action outcome
uses `id`, `correlation_id`, and a transport `status`, not `action_id` or
`outcome_json`. Its succeeded `result` profile map must carry the existing body
receipt envelope (including its own `source` and adapter `result.status`). The
guest passes that map unchanged to receipt policy. Transport success alone is
not adapter success; missing receipt provenance or native failed/cancelled/expired
outcomes pause as uncertain, retaining their original evidence. No host-mapped
inbox copy, second ledger, or inferred adapter status is used.

Regression coverage: `cargo test --locked -p craftmax-minecraft-product --test native_inbox`.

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
