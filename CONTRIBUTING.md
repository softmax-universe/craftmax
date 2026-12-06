# Contributing to CraftMax

Thank you for your interest in contributing to CraftMax!

## Prerequisites

- **Node.js 22+** (for `driver/`, `connector/`, `minds/`, `evals/`)
- **Java 21** (for `adapter/` Paper plugin — or run `export JAVA_HOME="$(demo/jdk.sh home)"` to use the pinned Temurin 21 JDK)

## Proposing Ideas & Design Docs (Auto-Built via Repopt)

CraftMax uses [`softmax-universe/repoptimizer`](https://github.com/softmax-universe/repoptimizer) (see [OPTIMIZE.md](OPTIMIZE.md) and [AGENTS.md](AGENTS.md)) to turn well-scoped proposals into autonomously built, tested, and reviewed PRs:

- **Single-PR Ideas:** Add a 1-page spec in `docs/ideas/<slug>.md` with YAML frontmatter (`status: proposed`, `priority`, `created`), problem statement, proposed design, and testable acceptance criteria, add a row to `docs/ideas/README.md`, and open a PR (or an `idea`-labeled GitHub Issue).
- **Multi-PR Design Specs:** Add a spec in `docs/specs/proposed/YYYY-MM-DD-<slug>.md` containing the 5 required contract sections (`1. Problem`, `2. Black-Box`, `3. Executable`, `4. Subsystem`, `5. Decomposition` — see [.repopt/SPEC_GUIDE.md](.repopt/SPEC_GUIDE.md)). Once promoted to `docs/specs/active/`, it is decomposed into parallel builder slices.
- **Verify loop hygiene locally:** Run `repopt doctor . --run-probes` (or check the `repopt-hygiene` CI job on your PR) to confirm frontmatter, contract sections, and boundary checks pass.

## Running Tests Locally

```bash
# Protocol & driver unit tests
npm --prefix minds ci --ignore-scripts
npm --prefix driver ci
npm --prefix driver test

# Connector unit tests
npm --prefix connector ci
npm --prefix connector test

# Minds unit tests
npm --prefix minds test

# Paper plugin build & unit tests
(cd adapter && ./gradlew --no-daemon test)
```

## Wire Contract Discipline

- `spec/v0.1/` is the single source of truth for all operations, events, result codes, and envelopes.
- Keep `adapter/core/` free of Bukkit/Paper imports and restricted to MIT/Apache-2.0 dependencies.
- Never commit secrets, bearer tokens, or live API keys. All CI tests run deterministically offline.

## Pull Requests

1. Fork or branch off `main` with a focused change.
2. Include unit tests covering new behavior or bug fixes.
3. Ensure CI (including `repopt-hygiene`) is green before merging.
