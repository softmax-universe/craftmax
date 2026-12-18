# Flying Squid opt-in course smoke

Isolated Node package for a **loopback** Flying Squid server plus one Mineflayer
path/course smoke. This is **not** Paper, not native physics, and never a
regression-gate score source.

## Bounds

- Loopback only (`127.0.0.1`), ephemeral port (`port: 0`).
- Child process with a 20s listen deadline.
- Guaranteed SIGTERM then SIGKILL plus listen-port check on the way out.
- Target: cold start + course under 60 seconds.
- Tests exit naturally after client socket closure and child/listen-port cleanup.
  Preserve Mineflayer end listeners until closure so physics timers are cleared.

## Commands

```bash
npm --prefix driver/flying-squid ci --ignore-scripts --no-audit --no-fund
npm --prefix driver/flying-squid test
```

Or one shot:

```bash
npm --prefix driver/flying-squid run smoke
```

`npm --prefix driver test` does **not** run this package.

## Compatibility and measured subset

Verified with the real published Flying Squid 1.12.0, Mineflayer 4.39.0 and
pathfinder 2.4.5 on protocol 1.21.4 (Node 22). Flying Squid defaults must be
retained before overlaying loopback, port and world options: login requires its
player-list settings. The real grass_field generator supplies the course floor;
no server packets or movement responses are fabricated. No saved world, adapter,
model, credentials or external service is used. The client only walks: digging
and scaffolding are disabled. This package grants no world/claim authority and
does not alter product Stop/protection paths.

Measured on Linux with installed dependencies: cold process/listen startup
387 ms; course plus cleanup 2228 ms; six-test suite natural exit 7713 ms.
Dependency installation is separate. Subsequent timings vary by host and are
printed by the smoke/test commands; this is not a Paper speed comparison.
Part of #125 only; Azalea remains separate.

## Advisory CI

`.github/workflows/flying-squid.yml` runs on relevant package/workflow/idea PRs,
merge groups and manual dispatch, using Linux and Node 22. It installs only this
package's lockfile with scripts disabled, then runs the entire existing test
suite (currently seven tests, including cleanup/failure cases) and the smoke.
The combined test/smoke command has a 60-second timeout (10-second kill grace);
the whole job has a five-minute timeout including install and artifact upload.
Normal success must exit naturally, with the runner's child/listen-port checks;
the external process-group timeout is a last-resort hang bound, not a pass.

The advisory job retains test TAP, smoke output (including evidence tag, startup
and course/cleanup timing), and combined wall time/exit status for seven days,
even on failure. Dependency installation is excluded from that wall time.
Its read-only token has no persisted checkout credentials or production endpoint.
No required check is replaced or weakened; this job is not required and is not
part of Paper or regression-gate membership/fidelity.

## Evidence class

Reports are tagged `evidence: flying-squid-path-only`. Flying Squid physics,
drops, and redstone are wrong; do not feed scores into `regression-gate`.
