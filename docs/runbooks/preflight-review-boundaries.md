# Required review boundaries

Verbatim relocation from `.repopt/notes/judge.md`; all instructions remain binding.

- **Partner & boundary audit:**
  1. Reject any change that leaks internal architecture into `docs/integration.md`, `docs/interface.md`, or `docs/demo/wire.md`, re-adds the host server-facing duplicates to `docs/design.md`, or copies partner-confidential text without authorization.
  2. Reject designs that place Softmax runtime state inside the host server's server process, bypass `mc.*` capability advertisement (`body.appeared`), allow x-ray / unseen-block cheating, or introduce GPL/LGPL dependencies.
  3. Require `repopt doctor . --run-probes --quiz`: zero errors/warnings (`docs/ideas/README.md` in sync, valid YAML frontmatter, `.repopt/notes/*.md <= 4,000` tokens, dead ends preserved as `passed`, `weak-evidence`, or `rejected` with rationale). Require 1-PR leaves (never 3–6 sequential PRs/reviews/deploys per card; leaf `max_runs = 6–10`, thin rollup/cutover `max_runs = 16–20` only when unavoidable), native `merge_queue` waits with `>= 3h` backstop when queued (never 30–60m `timer` polls), and leaf completion on `main` merge, uncoupled from live daemon/release deploys.
