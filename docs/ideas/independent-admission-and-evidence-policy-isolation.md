---
status: idea
priority: high
issue: 303
source: NeurIPS 2026 AgenticOS Workshop (CHARON; ClawMMU arXiv:2610.28093; Authority Lifecycle; AC-Saga; Handshake Overhead arXiv:2610.30151; Layered Protocol arXiv:2511.19699)
created: 2026-12-11
---

# Independent live-state admission, Evidence/Policy isolation, and 1-RT adapter handshake

- **Subsystem:** adapter, minds, spec
- **Depends on:** `observation-text-as-data.md` (#60, shipped), `connector-core.md` (#41, shipped), `villager-mind.md` (#61, shipped)
- **Tracking issue:** [#303](https://github.com/softmax-universe/craftmax/issues/303)
- **References:**
  - *CHARON: Independent State for Action Admission in AgenticOS* (Giannakou, NeurIPS 2026 AgenticOS Workshop)
  - *ClawMMU: Protection-Coherent Virtual Memory for Stateful LLM Agents* (Hu et al., NeurIPS 2026 AgenticOS Workshop, [arXiv:2610.28093](https://arxiv.org/abs/2610.28093))
  - *An Authority Lifecycle for Self-Modifying Embodied Agents* (Maurya, NeurIPS 2026 AgenticOS Workshop, [volnlabs/axiomos](https://github.com/volnlabs/axiomos))
  - *Recoverability-Conditioned Concurrency Control (AC-Saga)* (Jadhav & More, NeurIPS 2026 AgenticOS Workshop)
  - *The Cost of Saying Hello: Measuring Handshake Overhead in AI Agent Communication Protocols* (Varshney, NeurIPS 2026 AgenticOS Workshop, [arXiv:2610.30151](https://arxiv.org/abs/2610.30151))
  - *A Layered Protocol Architecture for the Internet of Agents* (Fleming et al., NeurIPS 2026 AgenticOS Workshop, [arXiv:2511.19699](https://arxiv.org/abs/2511.19699))

## Problem / Motivation

CraftMax already separates observation prose from owner commands in `minds/` (`#60`) and enforces server-side bounds in `adapter/`. However, five structural gaps appear when worlds mutate concurrently or sessions reconnect:

1. **Stale / shared-path admission:** If admission checks trust cached mind state or stale snapshots rather than live Paper state, actions can execute against moved blocks, altered claims, or emptied inventories.
2. **Stale or unrevoked authority across reconnects/role changes:** Long-lived or replayed tokens across owner changes, kit changes, or session replacement lack a monotonic permission generation check.
3. **World-prose privilege escalation:** Player chat, signs, and books must remain untrusted `Evidence` even as `village-director` and helper memories summarize richer world context.
4. **Partial multi-step mutations & handshake overhead:** Multi-step staged mutations need deterministic rollback without LLM calls, while capability discovery should avoid multi-RT handshake bloat and silent version drift.
5. **Ambiguous goals in `village-director`:** Open-ended villager/director requests can act on underspecified world context instead of surfacing ambiguity explicitly.

## Proposed Design

1. **Independent live-state admission in Paper `adapter/` (CHARON + Authority Lifecycle):**
   - Re-verify authoritative Paper chunk, entity, claim, and inventory state directly on the main server thread at JSON-RPC execution time—never trusting mind-cached coordinates or stale query snapshots.
   - Split action authority across proposal, activation, and execution with **generation-stamped authority tokens** (incremented on owner change, claim edit, kit change, or session replacement) so superseded tokens fail closed at the effect boundary.
2. **Strict `Evidence` vs `Policy` isolation (ClawMMU, extending `#60`):**
   - Tag all player chat, sign text, book pages, and custom item names as `Evidence` with Biba-style $\min$-authority inheritance so derived summaries or village-memory entries can never lift into `Policy` for `village-director`, `claim`, or `kit` decisions.
   - Maintain out-of-band revocation/generation counters outside saved mind checkpoints so restoring or replaying state never resurrects revoked permissions.
3. **Deterministic log-based compensation for staged mutations (AC-Saga):**
   - Classify adapter mutations by *compensability* and *irreversible exposure*, serializing at irreversible boundaries (e.g., player chat emission or item transfer) and running deterministic log-based inverses (zero LLM calls) when a staged multi-step mutation aborts mid-flight.
4. **1-RT / 0-RT warm capability discovery & lean staged menus (Handshake Overhead):**
   - Keep adapter capability discovery to **1 RT** cold and **0 RT** warm (era/schema-pinned reconnects) with explicit **`-32022`-style fail-fast version rejection** on protocol/schema mismatch, and serve lean (~24 tok/cap) staged action menus rather than dumping full tool catalogs up front.
5. **L8/L9 grounding checks for `village-director` (Layered Protocol):**
   - Wrap fixed Paper actions in typed L8 speech-act envelopes (`REQUEST/AGREE/REFUSE`) and run a lightweight L9 schema-grounding check (`grounded` / `ambiguous` / `missing`) before `village-director` acts or emits speech, failing closed or clarifying when context is `ambiguous`/`missing`.

## What Not to Take / Non-Goals

- Hardware WCET/eBPF interlocks (Authority Lifecycle) or global RDF/Internet-scale consensus (Layered Protocol).
- Batch inference queues on Paper tick loops or learned/RL lock policies where deterministic exposure barriers suffice.
- Breaking `spec/v0.1/` wire compatibility without explicit capability/version negotiation.

## Acceptance Criteria

- [ ] `adapter/` unit/conformance tests (`(cd adapter && ./gradlew --no-daemon test)`) prove live chunk/entity/inventory re-admission rejects stale mind snapshots and rejects expired generation-stamped authority tokens across owner/claim/session changes.
- [ ] `minds/` tests (`npm --prefix minds test` and `node --test minds/village-director/director.test.js`) prove `Evidence`-tagged chat/signs/books cannot influence `Policy` fields or survive revocation counters across state reload, and `village-director` classifies `grounded` / `ambiguous` / `missing` inputs without guessing on `ambiguous`/`missing`.
- [ ] `driver/` protocol tests (`npm --prefix driver test`) verify deterministic compensation on aborted staged mutations, 1-RT cold / 0-RT warm capability discovery, and `-32022`-style version mismatch rejection.
- [ ] `bash scripts/check.sh fast` passes with zero regressions.
