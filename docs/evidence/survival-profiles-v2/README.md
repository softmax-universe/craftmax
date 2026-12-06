# Partial survival-profile checkpoint

Raw `.log`/`.tap` files are preserved byte-for-byte in `raw-logs.tar.gz` so native trailing whitespace does not break source diff checks. Extract the archive in this directory before opening the log paths below.

This evidence covers only `craft-table-v2` and `smelt-inputs-v2` on top of merged public PR1 (`c321250`). It does not complete card t_1e2a45964ef642ef: navigation-to-target, player replant and mobile hostile combat still need implementation, physical qualification and whole-feature independent review. CI and squash merge are not claimed here.

## Configuration and scope

Select trusted `survivalProfiles` in addition to the corresponding `survivalOps`; defaults retain PR1's narrow profiles. No wire argument grants a profile. The module validates/copies/freezes configuration before actor connection/bridge reservation. See `../../survival-body-ops.md` for the exact native permissions and retirement contracts.

- Table: 25 wooden/stone/iron/golden/diamond tool/weapon recipes plus furnace and chest, carried ingredients, reached visible owned table, stationary empty selected hand, no sneak. No placement, gathering, movement, smithing, armor or enchanting authority.
- Smelt: 13 additional explicit carried inputs, coal only, reached owned empty ordinary furnace. No other fuels, recipes or furnace types.

## Executed checks

- `node --test --test-concurrency=4 'driver/test/**/*.test.mjs'`: `driver-v4.tap`, 1,436 tests, 1,435 passed, zero failed, one inherited explicit Paper-only skip. `typecheck-v4.log`: passed.
- `JAVA_HOME=$(demo/jdk.sh home) ./adapter/gradlew -p adapter --no-daemon test jar`: `adapter-final.log`, 528 tests, zero failures/errors/skips. The initial attempt lacked Connector dependencies; the second was externally time-limited. Neither is substituted for the final successful run.
- `CRAFTMAX_GATE_BASE=c321250 bash scripts/check.sh fast`: `fast.log`, 135 metrics passed; jobs/stories explicitly not run.
- `CRAFTMAX_GATE_BASE=c321250 ../repoptimizer/.venv/bin/python -m repoptimizer doctor . --run-probes`: `doctor-final.log`, 102 checks passed. Initial notes token-budget and probe failures are retained in `doctor.log`.
- `git diff --check`: passed.

All Paper testing used the owned disposable loopback server, the exact clean upstream pin `5effc0c6668f554775ab3b50255d4ef414305e9a`, and its installed native body/plugins. Positive qualification and table faults install all nine survival operation wrappers; smelt transfer faults use the independently enabled smelt operation. RCON prepares fixtures and independently reads results; it never performs tested crafting, smelting or cleanup. Placement ledgers are explicitly fixture-seeded; production table/furnace placement is not qualified.

### Positive native execution

- `table-v4-positive.log`: all 27 table recipes, actual output/material deltas, independent RCON inventory and native empty grid/cursor. The 25 tool cases also verify immutable ID replay. Repeated successful operations use fresh native menu IDs and the same actor.
- `smelt-v3-expanded.log`: all 13 extra inputs plus legacy ores, exact output identity/count, independent RCON input/fuel depletion and empty furnace. Initial ore case additionally checks immutable replay and policy refusal without material changes.
- `qualification.json` programmatically enumerates/deduplicates recipe/input coverage and records verified final driver counters. It is not a claim that the whole card is complete.

### Faults, retained failures and corrections

- `table-v5-policy|stop|deadline-{10,1,0}.log`: the final-code nine-case native-click matrix passed after real source pickup, grid insertion or result pickup. Material-return evidence is independent RCON, not just receipts. Interrupted opened menus permanently retire the actor; a closed1011 Stop exchange is not relabeled as a successful Stop receipt. The earlier v3 matrix is also retained.
- `smelt-final-policy|stop|deadline.log`: expanded sand profile, actual native source pickup, cursor return, RCON materials intact, no later ordinary clicks and permanent actor retirement.
- `table-v4-held.log` and `table-v4-sneak.log`: after native look, actual held inventory or native sneak control changes cause zero native activation/click effects, preserve table/adjacent air and materials, and quarantine the unreleased solver. No process crash and no synthetic window-open event.
- Earlier table runs preserve fixture ordering mistakes, overly short pre-injection deadlines, and the real unsafe reuse failure: pinned native craft can retain its private table window when its error-close throws. Returning the real grid/cursor does not repair that lexical state; interrupted opened-table actors now retire permanently.
- The v3 held/sneak probes exposed another real native boundary: `craftOnce` does not await `activateBlock`, so denial could reject unhandled and crash Node. The final wrapper owns that rejection and lets actual task cancellation/quarantine retain custody. `table-activation-tests.tap` and the v4 physical held/sneak logs prove the correction. No upstream source or native events were patched/fabricated.
- Expanded repeated smelts emit the inherited pinned furnace plugin's `craft_progress_bar` listener warning. It is retained, not suppressed. Functional output/material qualification is not an unbounded-session memory-soak claim.

## Independent review status

Two read-only subagent reviews inspected the scoped native changes and ran focused suites. The first found native Vec3 clone-comparison failure and held/sneak activation authority; both were corrected with regression tests and Paper proof. The second reported no remaining actionable scoped bug and independently passed 63 focused tests. Its reviewed craft hash was `58ba51efd601df056874cedad927888258bbb157c2beeebc49e8e8c67292860d`, before the later physical unawaited-activation finding/fix. The final activation-rejection ownership fix has local tests and physical proof but still needs fresh independent review as part of final whole-feature review. A third delegation was unavailable because the run's delegation budget was exhausted. None of these scoped reviews is whole-card approval.
