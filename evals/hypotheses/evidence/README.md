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

The source hashes (not just the base commit) identify the tested implementation,
which was uncommitted while capturing these results. Reports contain only typed
fixture results and positively projected advisory rows. A green result does not
establish autonomous navigation, production deployment or live inference.
