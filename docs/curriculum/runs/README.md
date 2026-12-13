# Curriculum run ledger

`node scripts/pip-curriculum/coach.mjs` appends immutable UTC-dated JSON summaries
here. Use `--dry-run --ledger-dir docs/curriculum/runs` to record an analysis
without filing cards. No measured run is checked in until real inputs exist.

See [pip-coach](../../skills/pip-coach/SKILL.md) for input contracts, nightly
scheduling, private-data handling and the fix / permanent-test / re-test loop.
Missing measurements and unrun levels remain null. Observed defects in a run
are not the entire open backlog; a new clean run does not close existing cards.
