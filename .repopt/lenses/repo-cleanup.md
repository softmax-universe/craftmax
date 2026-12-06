# Lens: Repo Cleanup & Conformance Hygiene (`craftmax`)

Scan `spec/`, `adapter/`, `driver/`, `minds/`, `packs/`, and `demo/` for concrete, falsifiable engineering defects — never cosmetic style churn:

- **Schema <-> Wire <-> Adapter drift:** Mismatches between `spec/v0.1/` JSON Schemas, `spec/v0.1/examples/{valid,invalid}/`, `codes.json`, `docs/interface.md`, `docs/demo/wire.md`, and `adapter/` / `driver/` validators.
- **Adapter purity & license hygiene:** Any accidental `org.bukkit.*` / `io.papermc.*` coupling inside `adapter/src/main/java/.../core/` or `wire/`, non-MIT/Apache-2.0 transitive jars, unclosed WebSocket/RCON resources, or flaky Paper server teardown in `demo/server.sh`.
- **Offline determinism in `minds/` & `packs/`:** Network leaks bypassing `minds/test-support/no-network.cjs`, non-deterministic replay state in pure-step helpers, or `packs/` coordinate/direction drift caught by `minds/villager/validate-pack.mjs`.

**Deduplication rule:** Before filing, verify the gap is not already tracked in `docs/roadmap.md` M0–M7 (`docs/ideas/*.md`, e.g., `#23 align-wire-names`). Cite exact file paths, line numbers, and a `<10s` reproduction command.
