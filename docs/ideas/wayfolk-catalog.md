---
kind: catalog
status: proposed
priority: high
source: monofuel/wayfolk@0db23d9
created: 2026-12-07
---

# Wayfolk: what we're taking, and where it went

Reference material: [monofuel/wayfolk](https://github.com/monofuel/wayfolk) (MIT, Nim + Java/Forge + Lua), read at commit [`0db23d9`](https://github.com/monofuel/wayfolk/tree/0db23d9).

Wayfolk builds persistent Minecraft `1.20.1` / Forge companions and a client-side Autopilot with deep, battle-tested survival skills (forestry, recursive crafting, furnace batching, bounded resource discovery, storage capacity networks, road/site building), durable job custody across restarts, race-safe owner delegation, and a browser-paired voice sidecar.

We take **ideas and invariants, not code**. Wayfolk runs an in-process Forge/JNI/Nim/Lua engine and explicitly bans chest ACLs and claims; CraftMax must keep zero client mods, strict Paper server-side authority, positive-projection prompt-injection isolation, and minor-safe closed-vocabulary reply filtering. Every item below is adapted to CraftMax's `spec/v0.1/` wire contract and pure-step `minds/` architecture.

## Every idea we considered

| # | Wayfolk idea | Where it is written up | Priority | Verdict |
| --- | --- | --- | --- | --- |
| 1 | **Whole-tree forestry & replanting**: natural-tree vs. player-build heuristic (soil + vertical trunk + foliage), 2×2 trunks, bounded temporary dirt-pillaring (≤4 blocks) with cleanup ledger, and matching-sapling replanting (`native/tree_skills/`). | [`wayfolk-forestry-and-replant.md`](wayfolk-forestry-and-replant.md) | high | Take |
| 2 | **Recursive craft-chain & stateful furnace batching**: multi-step recipe/workstation planning, custom/named stack preservation, immediate burn-tick fuel reconciliation, and reconnect-safe furnace receipts (`native/crafting_skills/`, `native/furnace_skills/`). | [`wayfolk-craft-chain-and-smelting.md`](wayfolk-craft-chain-and-smelting.md) | high | Take |
| 3 | **Bounded resource discovery with walked return graphs**: explicit radius/area budgets, no buried-ore peeking, walked-path return graph (never assuming shortcuts between branches), and return-support block protection (`native/navigation/resource_search.nim`, `mine_return.nim`). | [`wayfolk-bounded-resource-discovery.md`](wayfolk-bounded-resource-discovery.md) | high | Take |
| 4 | **Multi-chest capacity network & supply reservations**: per-job supply reservations to prevent concurrent stock theft, plot-wide chest capacity tracking, and atomic transfer-recovery checks (`native/storage_skills/`). | [`wayfolk-storage-reservations-and-capacity.md`](wayfolk-storage-reservations-and-capacity.md) | high | Take |
| 5 | **Safe site survey, build defaults & grade-aware roads**: empty supported footprint checks, crop/build preservation, explicit default dimensions shown before building, and walkable road grading (`native/structure_skills/`). | [`wayfolk-site-survey-and-roads.md`](wayfolk-site-survey-and-roads.md) | medium | Take |
| 6 | **Durable job custody, `interrupted` reconciliation & pause/resume**: admission-before-execution, `interrupted` state requiring world reconciliation after restart, goal retention when blocked, strict read-only separation, and Autopilot-style pause/resume with world recheck (`docs/remote-bots.md`, `docs/autopilot.md`). | [`wayfolk-job-custody-and-pause-resume.md`](wayfolk-job-custody-and-pause-resume.md) | high | Take |
| 7 | **Host-gated owner delegation**: owner-outranks-delegate hierarchy, dual-checkpoint authority rechecks (model decision arrival + job dispatch), and parking (not erasing) revoked delegates' queued/partial work (`native/ownership.nim`, `docs/voice.md`). | [`wayfolk-owner-delegation.md`](wayfolk-owner-delegation.md) | medium | Take (host/adult opt-in) |
| 8 | **Zero-client-mod browser-paired voice sidecar**: `/helper pair ABCD-EFGH` single-use 5m code, server-side UUID verification, exact `Origin` pinning, zero API keys in browser, feeding into the existing moderated chat pipeline (`native/voice/`, `docs/voice.md`). | [`wayfolk-browser-voice-pairing.md`](wayfolk-browser-voice-pairing.md) | medium | Take (adult/host opt-in) |
| 9 | **Version-pinned Minecraft mechanics knowledgebase & prompt hygiene**: dedicated `1.21.8` mechanics docs separate from dev/world docs, auto-generated tool/skill prompt reference from `spec/v0.1/`, reasoning-effort split (`none` for chat, `on` for planning), and concise failure reflections (`knowledge/`, `docs/harness.md`, `docs/model-routing-and-traces.md`). | [`wayfolk-mc-knowledgebase-and-prompt-hygiene.md`](wayfolk-mc-knowledgebase-and-prompt-hygiene.md) | medium | Take |
| 10 | **Gated skill promotion & snapshot dry-run**: compile/dry-run synthesized skills against recorded snapshots and gate promotion on physical test-server regression suites (`docs/harness.md`). | Folded into active spec [`2026-12-06-cogent-skill-synthesis-loop.md`](../specs/active/2026-12-06-cogent-skill-synthesis-loop.md) | high | Already aligned; reinforce |
| 11 | **Zero-LLM background homestead upkeep**: deterministic ripe-crop harvesting, modest stock ceilings (no endless stockpiling), and plot upkeep driven purely by observations with zero model calls (`native/upkeep/`, `docs/model-routing-and-traces.md`). | [`wayfolk-zero-llm-upkeep.md`](wayfolk-zero-llm-upkeep.md) | high | Take |
| 12 | **Scoped memory privacy**: strict `owner_private` vs. `plot_shared` vs. `village_public` visibility boundaries so private owner facts never leak to delegates or bystanders (`native/memories/`, `docs/voice.md`). | [`wayfolk-scoped-memory-privacy.md`](wayfolk-scoped-memory-privacy.md) | high | Take |
| 13 | **Token-activity inactivity timeout**: refresh streaming LLM timeouts on every output/reasoning/tool token while keeping a hard upper wall-clock ceiling (`docs/model-routing-and-traces.md`). | [`wayfolk-token-activity-timeout.md`](wayfolk-token-activity-timeout.md) | high | Take |
| 14 | **Sleep-time consolidation & learning by demonstration**: idle memory/reflection deduplication and compiling observed structural player actions (positions + block deltas, zero raw text) into owner-confirmed `minds/programs/` drafts (`docs/harness.md`, `ideas.md`). | [`wayfolk-sleep-consolidation-and-demo-learning.md`](wayfolk-sleep-consolidation-and-demo-learning.md) | medium | Take |
| 15 | **Survival recovery & world skills (`client-adapter`)**: own-drop death recovery, pasture/livestock care, villager trading, and bounded Nether portal round-trips with verified exit ground (`goal.md`, `native/pasture_skills/`, `native/trade_skills/`, `native/structure_skills/portals.nim`). | [`wayfolk-death-recovery-and-survival-skills.md`](wayfolk-death-recovery-and-survival-skills.md) | medium | Take (`client-adapter` only) |
| 16 | **Single-invariant micro-scenario fixtures**: tiny named world fixtures (`smelt_existing_fuel`, `timber_partial_room`, `capacity_fallback`, `mine_checkpoint`) isolating subtle game-mechanic edge cases (`src/main/resources/data/wayfolk_*/`). | [`wayfolk-micro-scenario-fixtures.md`](wayfolk-micro-scenario-fixtures.md) | medium | Take |
| 17 | **File-size decomposition guard & fix-model-at-source hygiene**: `<1,000` LOC source-file ratchet (`500` LOC for skill modules) and fixing LLM tool-selection mistakes via prompts/schemas instead of regex intent routers (`AGENTS.md`). | [`wayfolk-file-size-and-prompt-source-hygiene.md`](wayfolk-file-size-and-prompt-source-hygiene.md) | medium | Take |

## What we skip

- **Removing chest permissions / claim checks** (`AGENTS.md` *"Storage: ordinary Minecraft chests"*): CraftMax targets multi-tenant public servers; host-enforced plot claims, container locks, and `minor`/`adult` data classes remain non-negotiable.
- **Reading raw signs, chest labels, or world text into LLM prompts**: Violates CraftMax's positive-projection prompt-injection isolation (`evals/redteam/`). Any chest categorization must use structured block/item inventory observations or explicit owner-defined aliases.
- **In-process Forge/JNI/Nim mod or client-mod Autopilot**: Breaks CraftMax's zero-client-mod vanilla `1.21.8` contract and out-of-process Paper JSON-RPC wire boundary.
- **Unrestricted free-form LLM chat for minors**: CraftMax retains its closed-vocabulary strict-allowlist reply filter and mandatory server-side moderation.
