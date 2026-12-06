# Lens: Architecture Reflection (`craftmax`)

Step back across `docs/design.md`, `docs/roadmap.md` (M0–M7), `.repopt/repo-loop.yaml` `subsystems`, `docs/specs/{active,implemented}/`, `softmax-universe/coworld-minecraft`, and `softmax-universe/coglet`:

- **Coglet transition & pure-step seam:** Verify `connector/` and `minds/` keep helper step functions pure (`(event, memory) -> (actions, memory)` with model calls arriving asynchronously via `model-port`) so moving from the launch backend to Wasm coglets in `softmax-universe/coglet` requires zero skill rewrites.
- **Subsystem serialization bottlenecks:** Identify shared index or config files (`docs/roadmap.md`, `docs/ideas/README.md`, `spec/v0.1/codes.json`) causing parallel `builder` merge conflicts across `spec`, `adapter`, `driver`, and `minds`, and propose clean structural splits when warranted.
- **Cross-repo boundary discipline:** Ensure client-side Mineflayer/skill primitives reuse `softmax-universe/coworld-minecraft` (`client-adapter` passing the exact same conformance suite as the Paper reference adapter) and product-neutral protocol/runtime pieces upstream cleanly to `softmax-universe/coglet`.
- **High-leverage multi-slice specs only:** Draft a 5-section spec in `docs/specs/proposed/` only when a multi-PR milestone item in `docs/roadmap.md` has all prerequisites `shipped` and needs explicit slice decomposition (`repopt decompose`).
