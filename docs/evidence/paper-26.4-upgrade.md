# Paper 26.4 upgrade — incomplete qualification

This is WIP evidence, not a release or a passing physical qualification.
Do not merge the migration until the test-owner compatibility prerequisite and
all required CI checks are satisfied. Existing user runbooks still describe the
previous fully qualified fixture; their migration remains pending.

## Required invariants

- Use published Paper 26.4 and its published SHA256, not a fabricated coordinate
  or a renamed 26.3 server. The published build requires Java 25.
- Retain real owner/client observations, claims, protection, deadlines and all
  recorded/physical regression gates. Never substitute synthetic owner success
  or suppress version checking to make the upgrade green.
- Require exact-head CI success for adapter-unit, paper-smoke, regression-gate,
  regression-gate-physical and the repository's other required contexts, followed
  by independent exact-head review and normal PR landing.

## Verified locally on 2026-12-09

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

## Unmet upstream prerequisite

`driver/src/owner.mjs:6` deliberately retains Mineflayer's supported `1.21.8`
protocol. A real join against the owned 26.4 server fails with:

    This server is version 26.4, you are using version 1.21.8,
    please specify the correct version in the options.

The latest published Mineflayer is 4.39.0. The latest minecraft-data release
3.119.0 includes 26.3 and early 26.4 snapshots, not final protocol 778.

The checksum-verified ViaProxy 3.4.14 release reports:

    Highest supported version by the proxy: 26.3 (777)

ViaProxy SHA256:
`2894bbfb2f4342f8fde887af6c689313efd5b0e46a8006775eea0e21e2948ab5`.
This is the same version used by the existing Fabric 26.3 fixture; it must not
be presented as a working 26.4 bridge.

ViaVersion's upstream tracking issue is still open and says the 26.4 work is in
an invite-only repository, with final tests remaining:
https://github.com/ViaVersion/ViaVersion/issues/5066
The latest public 5.12.4 snapshot sources
`5.12.4-20261207.092411-11` contain `v26_2to26_3` but no 26.4 translator.

## Suggested mechanism after publication

Recheck ViaProxy/ViaVersion/ViaBackwards and native Mineflayer support. Pin an
actually published compatible artifact and checksum. Prefer the existing
separate-process Fabric fixture bridge pattern with loopback-only owner access,
compression disabled and real tick-end framing. Native vanilla players must
still have a documented 26.4 endpoint. Preserve restart, readiness and teardown
custody; test primary and secondary owners, menus and actual block observations.

Finish source/runtime CI baseline alignment (including release workflow), demo
and village launchers, user-facing docs and any executable version assertions.
Do not relabel historical 1.21.8 evidence as 26.4. Run all four acceptance checks
in hosted CI and retain their exact-head handles before review/merge.
