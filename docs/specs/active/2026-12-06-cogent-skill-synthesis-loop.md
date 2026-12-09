# Cogent Skill Synthesis, Capability-Gap Ticketing & End-to-End Demo

- **Status:** active
- **Created:** 2026-12-06
- **Idea doc:** [docs/ideas/cogent-skill-synthesis-loop.md](../../ideas/cogent-skill-synthesis-loop.md)
- **Subsystems:** `skills` (`skills/cogent/`), `connector`, `examples`
- **Consolidation:** [Minecraft consolidation](2026-12-09-minecraft-consolidation.md), slices S1/S2. This is the single synthesis contract; S1 moves the implementation, S2 merges the documentation.
- **Source history:** incorporates the former Minecraft skill-synthesis factory-loop idea and active spec from `softmax-universe/coglet` at `16d88acdc8237b83eba3e56e7197b19d8fa444a3` (2026-12-09). Those records are retired there by consolidation S3; no duplicate active contract is created here.

## 1. Problem

With AIDE 2 (`connector/aide2.mjs`), Wave 2 optional survival/farming ops, and the 20 pure-JS `(obs, mem) => act` skills owned by `skills/cogent/`, a Cogent can discover advertised `mc.*` body acts, recall a skill and execute it through `runner.mjs`.

The adaptive loop must distinguish a missing strategy from a missing body capability: compose existing advertised operations into a verified skill when possible, otherwise file a deduplicated factory ticket. A verified skill must become usable without restarting; newly advertised capabilities must resolve pending tickets and notify the player. One runnable `examples/cogent-e2e/` demo must exercise the whole loop from this checkout alone.

This contract combines the skill-pack classifier/synthesis/hot-reload requirements with the connector's capability refresh, ticket sinks and end-to-end demo. Consolidation changes ownership and paths, not the safety contract or evidence standard. It does not claim that a documentation merge implements outstanding behavior.

## 2. Black-Box Contract

### 2.1 Gap classifier (`skills/cogent/gap-classifier.mjs`)

Pure function `classifyRequest({ request, recallResult, advertisedOps, skills })`:

- Returns `{ kind: "matched", skillId }` when `skill-recall.js` matches a skill whose required operations are all in `advertisedOps`.
- Returns `{ kind: "missing_skill", requiredOps, rationale }` when no skill covers the requested intent but it is composable from advertised operations.
- Returns `{ kind: "missing_capability", missingOps, targetRepo: "softmax-universe/craftmax", rationale }` when required body operations or sensors are absent (for example, villager trading or riding mounts).

### 2.2 Sandboxed synthesis and hot-reload (`skills/cogent/`)

`synthesizeSkill({ request, advertisedOps, provider, simulator, synthesizedDir })` in `synthesizer.mjs`:

- Accepts a pluggable generator provider. Tests use deterministic recorded/fixture replies, not live inference. Production model/provider choice remains the owner's decision.
- Enforces the static safety contract before any generated code executes: pure JS/ESM exporting `{ id, description, requiredOps, step(obs, mem) }`; no Node builtin imports/requires (`fs`, `node:*`, `child_process`, `net`, `http`, `https`), `eval`, `Function`, `process` or global network access. `skill-sandbox.mjs` rejects forbidden constructs before simulation.
- Every emitted action operation must belong to the live advertised set. Static validation and bounded execution both enforce this; generated code cannot grant capabilities.
- Runs candidates in the deterministic offline simulator (`simulation.mjs`, fixtures/tests under `skills/cogent/tests/`) for at most 200 ticks. A candidate must finish cleanly without invalid operations or crashes.
- Only a passing candidate is written into `synthesizedDir` (default `~/.local/share/craftmax/skills/cogent/`). `library.mjs` exposes `reloadSynthesizedSkills()` so recall and `policy.mjs` can immediately use it without restarting the daemon.
- Attempts are bounded (`maxAttempts = 2`). Exhaustion or failed verification escalates to the shared ticket sink with `gap_kind: "synthesis_failed"`; failed candidates never enter the executable library.

### 2.3 Shared factory ticket sink and policy integration

`connector/ticket-sink.mjs` exports `createTicketSink(config)`:

- `kind: "file"`: append structured JSONL records at a configured path, deduplicate by `dedupe_key`, and return `{ ticket_id, url, status: "created" | "duplicate" }`.
- `kind: "webhook"`: POST the structured payload to a configured URL (optional bearer-auth environment variable) and return `{ ticket_id, url, status }`. This can target Aurora/factory intake without binding policy to a proprietary tracker.
- `kind: "github"`: create an issue on configured `owner/repo` using `GITHUB_TOKEN`, labels and a `dedupe_key` marker lookup. Repeated asks must not create duplicate issues.
- Strict payload: `{ dedupe_key, gap_kind: "missing_capability" | "synthesis_failed", target_repo, player_request, missing_ops, advertised_ops, body_kind, summary, created_at }`.

`skills/cogent/policy.mjs` uses this sink directly; there is no second ticket-filer implementation in the pack:

- Preserve the deterministic `craftmax:gap:<normalized_op_or_slug>` dedupe key. The same request twice yields one ticket and `status: "duplicate"` on the second ask.
- Reply immediately in-world over AIDE 2 chat with the returned ticket ID/URL and a concise explanation, not a claim that the capability already exists.
- Persist pending ticket records in policy state. When `capabilities.mjs` receives a live refresh containing all missing operations, resolve the pending ticket and notify the player over AIDE 2 chat.
- All in-world replies retain the Connector's owner-text/moderation and receipt gates. A ticket receipt or catalog refresh is not proof of world execution.

### 2.4 Live capability refresh (`connector/aide2.mjs`)

- When connected servers add/remove `capabilities.ops` or reconnect with a changed set, compute a fresh `registration(connector)` digest and publish a replacement AIDE 2 `hello` catalog. Unchanged sets are deduplicated.
- Policy consumes the refreshed advertised operations without restarting. This is app catalog refresh, not a Minecraft-specific wake protocol embedded in the generic harness; see [low-latency AIDE](2026-12-06-low-latency-fast-loop-aide.md).

### 2.5 End-to-end demo (`examples/cogent-e2e/`)

- `README.md`, `run.mjs` and `demo-scenarios.mjs` use the in-repo `skills/cogent/` pack through repository-relative imports. No external skill-pack checkout is needed.
- One command exercises (1) existing skill recall/execution, (2) missing strategy -> synthesis -> simulator verification -> hot-load -> execution, and (3) missing body capability -> ticket -> in-world reply -> capability-refresh notification.
- Offline CI needs no external API key or Paper JVM. Live mode proves actual Paper 1.21.8 effects separately; offline success is not live-model or physical proof.

### 2.6 Required invariants and non-goals

- Re-check live registration before each act, checkpoint before dispatch and never replay an uncertain act after a lost receipt or restart.
- `spec/v0.1/` is the only wire-schema source; no copied contract tree. Pure skill steps cannot bypass adapter claim/reach/custody/capability enforcement.
- Do not execute unverified arbitrary JS, embed an LLM or Minecraft workflows in the generic runtime/harness, hardcode a proprietary tracker, or place this pack under Wasm `coglets/`. It runs on the cogent side of AIDE 2.
- No partner-interface changes or Bukkit imports into adapter core. The Paper adapter remains a fixture, not the skill runtime.

## 3. Executable Acceptance / Blind-Check Command

After implementation/import slice S1, run from a clean CraftMax checkout, with no other checkout required:

```sh
npm --prefix driver ci --no-audit --no-fund
npm --prefix connector ci --no-audit --no-fund
npm --prefix minds ci --ignore-scripts --no-audit --no-fund
node --test skills/cogent/tests/*.test.mjs
npm --prefix connector test
node --test examples/cogent-e2e/demo.test.mjs
node examples/cogent-e2e/run.mjs --offline --out "$(mktemp -d)/run"
```

Required observations:

- Pack tests cover all three classifier paths, verified synthesis/hot-load/run, two-attempt exhaustion, the 200-tick bound, and rejection of forbidden imports/evals/unadvertised operations before simulation.
- Ticket tests cover file/webhook/GitHub sinks, deterministic dedupe (including repeated asks), ticket ID/URL chat, pending-ticket resolution and capability-refresh notification.
- Connector tests prove refresh on changed capabilities and no redundant registration churn. The offline demo proves all three integrated paths with recorded/fixture replies.

Suggested live verification (separate physical proof): `demo/server.sh up`, then `node examples/cogent-e2e/run.mjs --out "$(mktemp -d)/live"` with the documented owner/setup prerequisites; retain actual Paper receipts/effects, then `demo/server.sh down`. See the demo README for disposable-server mode and evidence boundaries.

For documentation-only consolidation S2, use its own [acceptance row](2026-12-09-minecraft-consolidation.md#5-decomposition-slices): the repopt workflow's ideas/spec check and the stale-path grep. Full implementation commands above remain acceptance for the synthesis feature, not evidence manufactured by a docs change.

## 4. Subsystem Touch-Set

All Minecraft-specific implementation is owned by `softmax-universe/craftmax`:

| Subsystem | Paths | Responsibility |
|---|---|---|
| `skills` | `skills/cogent/` | classifier, sandboxed synthesizer, simulator, dynamic library, recall, policy, runtime and offline tests |
| `connector` | `connector/aide2.mjs`, `connector/ticket-sink.mjs`, `connector/test/` | live catalog refresh, single vendor-neutral ticket sink, dedupe and reply safety |
| `examples` | `examples/cogent-e2e/` | repository-local offline and live three-path demo |

The generic coglet runtime and AIDE harness retain platform responsibilities only. No Minecraft synthesis code or parallel active spec belongs there. Schema content and partner docs are outside this touch-set.

## 5. Decomposition & Slice Plan

Depends on the existing Wave 1/2 skill pack, AIDE 2 connector and optional body operations. Consolidation S1 imports/repoints code and S2 merges these contracts; this plan preserves the original synthesis work without creating duplicate implementation ownership:

1. **CG-1 (`skills/cogent/`):** classifier, synthesizer, static sandbox, dynamic library/hot-reload and bounded simulator tests.
2. **CM-1 (`connector/`):** live capability refresh plus the shared file/webhook/GitHub ticket sink and unit tests.
3. **CG-2 (`skills/cogent/policy.mjs`, depends on CG-1 and CM-1):** shared-sink wiring, deterministic gap dedupe, ticket reply, pending-ticket resolution and notification on refresh; full three-path offline tests. No pack-local ticket-filer copy.
4. **CM-2 (`examples/cogent-e2e/`, depends on CG-2 and CM-1):** repository-local runner and interactive mode, offline CI and separate live Paper 1.21.8 proof.
