# Physical execution evidence

All JSON files are actual local executions on this card's dedicated loopback Paper
26.4 server with the current built adapter, never synthetic fixture responses.

- paper-first.json: FAILED. Initial Allay host positioning did not remain at the
  requested second coordinate; only the first clear query completed. No physical
  qualification is claimed from this run. The wall cleanup succeeded.
- paper-golem.json: PASSED after selecting the supported walking Golem fixture to
  keep host-positioned coordinates stable. Ten actual actions, wall mutation,
  retirement, explicit replacement, claim rejection, Stop, cleanup. This initial
  pass predates provenance hash capture.
- paper-qualified.json: PASSED with source/installed-adapter hashes captured by the
  runner. Ten actions, old verified -> retired on one counterexample, replacement
  candidate -> verified from two new episodes/coordinates, wall cleanup succeeded.

- paper-final.json: PASSED on a fresh dedicated server after moving the unchanged
  test-only admission helper into `test/`. Head b75a0fde6, ten adapter actions,
  wall removed; dedicated Paper and owner bridge stopped after execution.

- paper-deadline.json: expected FAILED cancellation during the drained query after
  wall insertion. The typed response was retained, no subsequent action ran, and
  cleanup confirmed wall_removed before sockets closed.
- paper-lifecycle.json: PASSED after lifecycle fixes, ten actions, wall_removed.
  Both lifecycle runs capture the script, admission, lifecycle and adapter hashes.

- paper-bounded.json: PASSED after setting the fixture-local WebSocket handshake
  timeout, ten actions, wall_removed; dedicated server stopped after execution.

- paper-custody.json: PASSED after adding test-local early socket custody for failed
  hello acquisition; ten actions, wall_removed. The source/acquisition hashes are
  captured; dedicated Paper and owner bridge stopped after execution.

The source hashes (not just the base commit) identify the tested implementation,
which was uncommitted while capturing the qualified/lifecycle results. Reports contain only typed
fixture results and positively projected advisory rows. A green result does not
establish autonomous navigation, production deployment or live inference.
