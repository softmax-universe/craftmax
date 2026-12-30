# Engineering Constitution (`craftmax`)

Kind: normative

This is the standing engineering contract for `softmax-universe/craftmax`. Each rule names what enforces it; un-enforced rules are tracked explicitly in **Gaps** below.

## Enforcement Layers (Strongest First)

1. **The code makes the wrong thing unwritable.** Closed schemas (`spec/v0.1/`), strict wire validation, and one owner per decision.
2. **Automated checks fail in CI.** Conformance kits, unit tests, `scripts/check_behavior_contracts.py` (in `.github/workflows/repopt.yml`), and workflow contract tests (`scripts/test_ci_workflow_contract.py`).
3. **Prose.** `ENGINEERING.md`, `AGENTS.md`, plans, and reviews. Recurring review corrections move up to layer 1 or 2.

## Core Rules

- **R1. Refactors preserve externally observable behavior.** Retiring a mechanism does not retire the behavior it supplied. Intentional behavior changes (including removals) must be identified as behavior changes, not hidden in refactors. Reversible changes that serve the repository's purpose and that reverting the PR cleanly undoes are covered by standing approval; update the affected `docs/behavior/*.md` row and automated witness in the same PR. A separate owner decision is required only for the human-only gates and rule protections below.
- **R2. Required behaviors live in `docs/behavior/*.md` and have automated witnesses.** Each bullet uses `- **area.behavior-name** <observable result>. Witness: <path>` and is backed by a `behavior: area.behavior-name` witness marker in tests (or declares `(witness: none ...)` as an explicit gap). Enforced by `scripts/check_behavior_contracts.py` on every PR.
- **R3. One owner per decision; transport is not intelligence hosting.** `adapter/` enforces server safety, budgets, and kill switches; `connector/` owns authenticated transport; `driver/` and `minds/` own agent control and cognition; `coglets/` run sandboxed Wasm guests.
- **R4. Distinct outcomes stay distinct.** Never collapse "rejected/out-of-claim", "skipped", "cancelled", and "failed" into a boolean or `None`. Return explicit typed status/code receipts.
- **R5. Optional diagnostics cannot stall a liveness-critical owner.** Telemetry, audit logs, and observers stay off the live tick/control path and fail isolated without blocking helper safety or kill switches.
- **R6. Completeness claims enumerate the real registry.** Claims over ops, wire messages, or workflows iterate the actual schema/registry rather than hand-picked fixtures alone.

## Change Kinds

| Kind | Must carry |
|---|---|
| refactor | Zero observable behavior removals; affected conformance/unit suites and `repopt.yml` green |
| behavior change | Explicit rationale; `docs/behavior/*.md` row and witness updated in the same PR |
| bug fix | Regression test that fails on `origin/main` and passes on the branch |

## Gaps

- R4, R5, and R6 rely on code review for subsystems without dedicated boundary or fault-injection tests.
- `docs/behavior/` currently seeds core safety/budget/CI contracts; expand as other subsystems are touched.
