# Offline Minecraft Java 26.4 reference

The host-local `memory/minecraft` projection contains 302 curated blocks, 13 families,
90 recipes, 12 mechanics entries and five architectural palettes. `kb_search` returns
bounded summaries; `kb_read` returns one full entry. Neither tool accesses Paper or
acquires the body lease. Entry contents are not added to base memory layers.

## Data provenance and refresh

Exact block states, block/item IDs and recipe definitions were checked against the
Minecraft Java 26.4 release exports from [Misode mcmeta](https://github.com/misode/mcmeta):

- https://raw.githubusercontent.com/misode/mcmeta/26.4-summary/blocks/data.json
- https://raw.githubusercontent.com/misode/mcmeta/26.4-summary/registries/data.json
- https://raw.githubusercontent.com/misode/mcmeta/26.4-summary/data/recipe/data.json
- https://raw.githubusercontent.com/misode/mcmeta/26.4-summary/version.json

Download these exports for maintenance, then run `node generate.mjs <blocks-export>
<registries-export> <recipes-export>`. Runtime and tests use only bundled files.
Each recipe retains `source_recipe`, the exact vanilla recipe ID; `#minecraft:*`
ingredients denote item tags and arrays denote alternatives. The curated selection
is not the entire Minecraft encyclopedia. Unknown IDs return a miss, never an
invented block. In particular `iron_chain` is the 26.4 ID, not legacy `chain`.

Physical metadata began with PrismarineJS minecraft-data pc/1.21.4 (MIT); selected
state schemas are unchanged except the chain rename and were refreshed against
26.4. `light` is reference metadata, not a promise of state-independent emission:
campfires/furnaces/candles require lit states, and candle emission scales with count.
Mechanics and palettes are hand-curated guidance, not server placement authority.
Server receipts remain the source of truth for actions and placement success.

## Verification

`node --test examples/aide-command-deck/test/minecraft-kb.test.mjs` from repository
root covers all bundled block/item references, 26.4 rename, exact state properties,
search bounds/latency, recipes, local Slow round trip, HTTP lookups, projection
health and structured Flightdeck cards. Rust policy tests validate guest arguments
and receipt-source fencing.
