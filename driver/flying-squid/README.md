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

## Evidence class

Reports are tagged `evidence: flying-squid-path-only`. Flying Squid physics,
drops, and redstone are wrong; do not feed scores into `regression-gate`.
