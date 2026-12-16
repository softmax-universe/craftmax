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

## Command (future CI; no workflow in this slice)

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
Part of #125 only: Azalea and any future CI integration remain separate.

## Evidence class

Reports are tagged `evidence: flying-squid-path-only`. Flying Squid physics,
drops, and redstone are wrong; do not feed scores into `regression-gate`.
