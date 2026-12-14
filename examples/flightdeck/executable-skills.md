# Executable Cogent policies

Slow selects `run_skill` with `args_json` containing `{ "skill": "gather-wood", "params": { "count": 100 } }`, or `fell-and-replant` with `{ "at": { "x": 1, "y": 64, "z": 0 } }`. The prompt's `executable_skills` contains installed policy IDs, full parameter schemas and required adapter operations; no natural-language regex router is involved.

Only policies imported by `skills/cogent/library.mjs` can execute. Memory metadata cannot install arbitrary JavaScript. Factory-produced learned recipes remain directly callable by their installed ID through the guest's validated, bounded primitive recipe expansion. Recipes cannot recursively invoke `run_skill` or file Factory requests.

The host runs each policy within one committed native flight. Every query and mutation uses the existing FSF body lease and adapter boundary; final admission checks the epoch, active goal, current route capabilities and set-aside guidance. Stop and steering fence subsequent primitives; steering pauses active adapter work. Unknown names, invalid parameters and unavailable capabilities fail closed. Uncertain receipts retain recovery rather than triggering replay. Adapter claim, material, reach and protection checks remain authoritative.

Worksite policies requiring a persistent route store are not advertised. The macro is bounded to 1024 policy ticks and individual wire deadlines. State and fresh query receipts are normalized with the same installed Cogent bridge as the standalone runner.

Verification:

    node --test examples/flightdeck/test/native-cogent*.test.mjs
    cargo test --manifest-path coglets/minecraft-product/Cargo.toml

These are synthetic adapter transport and Rust guest tests, not live-model selection or physical Paper qualification.
