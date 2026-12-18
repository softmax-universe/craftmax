# Optimizable Repository & Specification Guide (`craftmax`)

This repository is structured for **autonomous, spec-driven development and continuous optimization** (`lane = craftmax`), with executable specs, idea ledgers, and compounding operational memory stored directly in **Git** under `.repopt/`, `OPTIMIZE.md`, `docs/ideas/`, and `docs/specs/`.

---

## 1. Two Complementary Work Streams

1. **Continuous Optimization Candidates (`docs/ideas/<slug>.md` + GitHub Issue `idea`):**
   - Bite-sized (1-PR) improvements, refactors, performance wins, and cross-repo borrows governed by [OPTIMIZE.md](../OPTIMIZE.md).
   - Preserves `weak-evidence` and `rejected` outcomes in Git so agents never repeat dead ends.
2. **Multi-Slice Executable Specifications (`docs/specs/`):**
   - `docs/specs/proposed/YYYY-MM-DD-<slug>.md` — Unapproved proposals awaiting human sign-off.
   - `docs/specs/active/<slug>.md` — Approved specs decomposed into orthogonal cards/PRs.
   - `docs/specs/implemented/<slug>.md` — Landed specs verified on `main` by a Blind-First Judge.

---

## 2. Required 5-Section Executable Spec Contract

Every spec in `docs/specs/{proposed,active}/` must contain:

1. **`## 1. Problem & Measurable Target`** — Concrete defect, latency/quality metric, or capability and its measurable before/after bar.
2. **`## 2. Black-Box Behavioral Contract & Edge Cases`** — Exact CLI/API/UI inputs, outputs, invariants, refusal paths, and explicit **Non-Goals**.
3. **`## 3. Executable Acceptance / Blind-Check Command`** — Exact shell command(s) runnable on a clean checkout that exit `0` iff the contract holds.
4. **`## 4. Subsystem Touch-Set`** — Named subsystem(s) from `.repopt/repo-loop.yaml`.
5. **`## 5. Decomposition Slices`** — 1 to $N$ independently verifiable PR slices with shallow dependencies.

---

## Builder card scope guidance

When decomposing a slice that adds `.mjs` modules, include the corresponding `driver/test-support/send-site-census/*.json` shard in its touch-set. Generic shared census/registry edit bans must carry the [new-module census exception](../AGENTS.md#send-site-census-scope): builders are pre-authorized to add only their own newly added files' minimal exact entries without a `shared_wall` human ask. Require independent cold review of modules/entries and `node --test driver/test/send-site-census.test.mjs`; preserve every enforcement check and all unrelated entries. This is not permission to refresh existing module identities or broaden the feature scope.

## Completed-spec hygiene

After auditing every acceptance clause against source, tests and merged provenance,
move only the delivered spec to `docs/specs/implemented/` with `status: shipped`.
Retain unknown/failed clauses as active residual work; never infer delivery of an
umbrella idea from a completed subset. Update incoming local Markdown links.

`python3 scripts/check_spec_delivery.py` checks status/location, duplicate spec
filenames and local Markdown links to specs. Its fixture controls run via
`python3 -m unittest discover -s scripts -p test_check_spec_delivery.py`; both are
part of `bash scripts/check.sh fast` (and thus existing CI/doctor probes). This
structural guard does not judge acceptance or parse prose/source hashes. Existing
active/proposed records without frontmatter status remain outside its status
check; it does not migrate or reclassify unrelated specs.

## 3. Three-Altitude Git Memory (`.repopt/notes/`)

- **`.repopt/notes/project.md`** — Verified build/test commands, architecture boundaries, and cross-module invariants.
- **`.repopt/notes/worker.md`** — Implementation craft, fixture setup, and common pitfalls to avoid.
- **`.repopt/notes/judge.md`** — Blind-first verification checklist and fake-win traps to reject.

Keep each file under `4,000` tokens (`repopt doctor` enforces this cap). Update the matching notes file in the **same commit** whenever invariants or test commands change.
