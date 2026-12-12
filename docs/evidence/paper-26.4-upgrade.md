# Paper 26.4 upgrade — qualification evidence

Migration of the reference fixture from Paper 1.21.8 to published Paper 26.4
(ALPHA build 53) on Java 25. Exact-head hosted CI results, including the four
required contexts (adapter-unit, paper-smoke, regression-gate,
regression-gate-physical), are recorded on the PR. Existing user runbooks and
README/demo docs describe the 26.4 fixture and the loopback owner bridge below.

## Required invariants

- Use published Paper 26.4 and its published SHA256, not a fabricated coordinate
  or a renamed 26.3 server. The published build requires Java 25.
- Retain real owner/client observations, claims, protection, deadlines and all
  recorded/physical regression gates. Never substitute synthetic owner success
  or suppress version checking to make the upgrade green.
- Require exact-head CI success for adapter-unit, paper-smoke, regression-gate,
  regression-gate-physical and the repository's other required contexts, followed
  by independent exact-head review and normal PR landing.

## Verified locally on 2026-12-09 (adapter/gate proofs)

- PaperMC v3 builds API lists 26.4 ALPHA builds 50–53:
  https://fill.papermc.io/v3/projects/paper/versions/26.4/builds
- Build 53: `paper-26.4-53.jar`, API `26.4.build.53-alpha`, SHA256
  `1972d2686263cb3419436c0bf3f3a688c7ea870cd415afdee46acc6d52d0af58`.
  Downloaded jar hash independently matches the published checksum.
- Temurin 25.0.5.1+2, Gradle 9.8.0, Shadow 9.3.1, Mockito 5.21.0:
  `(cd adapter && ./gradlew --no-daemon test jar)` succeeds.
  JUnit XML totals: 613 tests, zero failures/errors/skips in 40 suites.
  No Paper Java source API changes were needed to compile or pass these tests.
- A newly owned loopback Paper 26.4 fixture starts successfully and enables both
  CraftmaxAdapter and CraftmaxProtectionFixture with api-version 26.4.
- `node --test evals/test/regression-gate.test.mjs evals/test/physical-paths.test.mjs`:
  14 passed, zero failures/skips.
- `CRAFTMAX_GATE_BASE=origin/main bash scripts/check.sh fast`:
  PASS, 135 offline metrics; jobs/stories explicitly not run.
- `repopt doctor . --run-probes --quiz`: 125 checks pass; two existing project-note
  section-size warnings remain. This is not a zero-warning qualification.

## Owner bridge (resolved)

ViaVersion 26.4 (protocol 778) and ViaProxy v3.5.0 are now published. Mineflayer
4.39.0 still speaks 1.21.8, so `demo/server.sh` pins ViaProxy 3.5.0 (SHA256
`41ca52f09358684ba4d32d91cf8e18ff336e0888085f3aac22f453eb17c27ce3`, verified on
download, before the jar is published to the cache) as a loopback owner bridge at `MC_PORT`; Paper 26.4
listens natively on `MC_PORT+1` for vanilla 26.4 players. Owners send tick_end
(`endClientTicks` now defaults true) because 26.x servers reject clients that
omit it. Local live run against paper-26.4-53: real owner join and hold, then
connection/bodies/kill/menu/villager conformance. The only 26.4 behavior change
found: `data get ... Offers` on an offer-less villager returns an empty compound
`{}` instead of "Found no elements"; both assertions now accept that exact text.
Hosted-CI results are recorded on the PR.
