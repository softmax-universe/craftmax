# Coworld act parity PR A — local implementation report

Implemented only the five independently gated, false-default Paper operations:
`mc.seal_liquid`, `mc.escape_liquid`, `mc.dig_down`, `mc.to_surface`, `mc.flee`.
Schemas, examples, result codes, generated driver/SDK types, capability switches,
disposable-launcher configuration and connector mutation expectations are wired.
Player bodies keep these operations unadvertised and reject them before observing
or acquiring an executor. No PR B/C operations, reflexes or required operations
were added. `docs/interface.md` and `docs/integration.md` were not edited.

The host shares the ordinary task slot and timed block-breaking port. Tests cover
unsupported dispatch with zero world/position reads, source-before-flow sealing,
hazard stops, six-stone surface limits, actual position measurements, supported
descent, Stop/deadline/delegation cancellation, retained progress, and native
teleport-callback Stop/support changes. Loadedness also fences block observation,
commit admission and cancellation's visual progress cleanup.

| Command | Result |
| --- | --- |
| `npm --prefix driver ci` | Passed |
| `npm --prefix driver test` | 2,099 passed, 1 skipped, 0 failed |
| `node --test driver/test/hazard-*.test.mjs driver/test/schema.test.mjs driver/test/client-session.test.mjs driver/test/protocol-types.test.mjs` | Passed |
| `node --test connector/test/expected-delta.test.mjs connector/test/expected-delta-dispatch.test.mjs` | 15 passed |
| `export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)` | Passed |
| Adapter targeted hazard/block/survival tests after the final loaded-progress guard | Passed |
| `node --test driver/conformance/optional.test.mjs` | Physical setup failed: no `adapter/build/libs/craftmax-adapter.jar` |
| `repopt doctor . --run-probes` | Blocked by repository configuration and the fast probe; see below |
| `git diff --check` | Passed |

Physical liquid/pit qualification remains unmeasured. No new lava-pool, escape or
20-seeded-pit fixture was introduced, and unit mocks do not prove actual Paper
fluid updates, movement or inventory conservation. The deliberate narrower host
profiles and refusal conditions are documented in
[the survival operation profiles](../survival-body-ops.md).

Doctor reports the existing `approvals.mode: auto`, which this installed doctor
does not accept. The fast probe cannot import `yaml` from `evals/stories/catalog.mjs`.
The notes remain within their 4,000-token estimates; a subsequent hygiene-only
doctor confirms the configuration error remains. These unrelated settings were
not changed. No commit, push, PR or merge was performed.
