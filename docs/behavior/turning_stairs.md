# build_plan stairs

- **stairs.turning-inside-room** With `style` `auto`, `l_turn` or `switchback` inside a known room (`room_bounds`, `ref`, or an earlier enclosing `hollow_box` in the same plan), turning flights stay inside the walls, join on a solid landing flush with the lower flight's top tread, and a route that cannot fit is rejected before any step runs. `style` defaults to `straight`. Witness: `coglets/minecraft-product/tests/turning_stairs.rs`.
- **stairs.plan-local-ref** Inside one `build_plan`, `ref` and `anchor.ref` may name an earlier `hollow_box` step's `part_id`; it takes precedence over a remembered build of the same name. Witness: `coglets/minecraft-product/tests/turning_stairs.rs`.
