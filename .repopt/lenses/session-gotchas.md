# Lens: Session Gotchas & Agent Traps (`craftmax`)

Run `repopt session-digest . --json` and inspect recent Aurora worker/judge sessions, CI failures, retries, and `deja` friction across `craftmax`:

- **Environment & toolchain traps:** Catch recurring agent mistakes such as running `./gradlew` without `export JAVA_HOME="$(demo/jdk.sh home)"` (Gradle 8.14 fails on runner Java 25), running `minds` tests with live network dependencies instead of recorded fixtures, editing `spec/v0.1/` without updating `examples/{valid,invalid}/`, or colliding on `docs/ideas/README.md` / `docs/roadmap.md` across parallel branches.
- **Memory & Pop-Quiz compounding:** Distill verified one-line rules into `.repopt/notes/{project,worker,judge}.md` (staying strictly `<= 4,000` tokens per file) and append every recurring miss as a `{"id", "question", "answer_rubric", "source", "created"}` row in `.repopt/pop-quiz.jsonl` (do **not** deduplicate repeat misses so frequency signal stays intact).
- **Fast automated guards:** When a trap cost `>= 1` wasted run or CI failure, propose a deterministic `<2s` check in `.repopt/repo-loop.yaml` `fast_check` or `.github/workflows/repopt.yml`.
