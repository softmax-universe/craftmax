# Lens: Blind Partner Reader (`craftmax`)

Audit the external server-operator integration surface (`docs/integration.md`, `docs/interface.md`, `docs/demo/wire.md`) from the perspective of a **zero-context external Minecraft server operator** who has never seen Softmax's internal codebase.

## Mandatory `/tmp` Zero-Context Protocol

1. Copy **only** `docs/integration.md`, `docs/interface.md`, and `docs/demo/wire.md` into an isolated scratch directory (`/tmp/craftmax-partner-read-<ts>/`) and read them **without** consulting `docs/design.md`, `docs/roadmap.md`, `AGENTS.md`, `coglet`, or `coworld-minecraft`.
2. **Internal leak check:** Verify zero case-insensitive occurrences of Softmax-internal runtime terms (`aide-harness`, `cogletd`, `coglet`, `coworld`, `wasm`, `aide`, internal repo URLs, or internal Kanban/agent terminology) and verify no unauthorized verbatim the host server confidential text was copied into shareable docs.
3. **Self-contained implementability check:** Flag any wire event, `mc.*` / `villager.*` / `menu.*` / `body.*` payload field, error/reason code, `hello` capability handshake, kill-switch latch rule, or `minor`/`adult` `mc.reply` moderation rule where a the host server Java engineer could not implement the Paper/server adapter solely from `interface.md` + `wire.md` without guessing.
4. **Cross-doc contradictions:** Flag any mismatch between `docs/integration.md`, `docs/interface.md`, and `docs/demo/wire.md` (note: any edit touching `docs/integration.md` or `docs/interface.md` hits `approvals.protected_paths` and routes through Critic + `aurora_asks` for David's approval).
