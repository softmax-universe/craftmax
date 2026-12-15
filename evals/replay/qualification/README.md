# Wasted-action Paper qualification — incomplete

`action-audit-paper.test.mjs` is an opt-in physical exam for #141. It captures
actual DirectMindHost `helper-core` transitions before effects, checks reducer
parity, seals the original tapes and invokes the existing audit CLI with the
no-network guard. It does not use projected wire logs, live inference, authored
receipts or a replacement audit implementation. Stops and replies remain in the
denominator. Derived missing/conflicting receipt controls are API-only accounting
negatives, not modified Paper tapes or physical outcome claims.

## Execution

Install `minds`, `driver`, and `connector` dependencies and build the current
adapter (`JAVA_HOME="$(demo/jdk.sh home)" adapter/gradlew -p adapter jar`). Use a
fresh absolute `CRAFTMAX_STATE` outside Git, private umask, unused loopback ports,
and the environment emitted by `demo/server.sh env`. Explicitly authorize
`CRAFTMAX_JOBS_DISPOSABLE=yes CRAFTMAX_ACTION_AUDIT_PAPER=yes` only for that owned
disposable server. The test requires an owned private token file and the existing
process/endpoint ownership proof and exclusive exam lease. Without the physical
opt-in it skips before connecting or mutating anything.

Suggested bounded shell sequence (run from the repository root):

```sh
umask 077
export CRAFTMAX_STATE="$TMPDIR/action-audit-owned-server"
export MC_PORT=38665 PAPER_MC_PORT=38666 RCON_PORT=38675 ADAPTER_PORT=38680
export BIND=127.0.0.1 PAPER_XMX=1G
trap 'demo/server.sh down' EXIT
demo/server.sh up
eval "$(demo/server.sh env)"
CRAFTMAX_JOBS_DISPOSABLE=yes CRAFTMAX_ACTION_AUDIT_PAPER=yes \
  timeout 180s node --test evals/replay/qualification/action-audit-paper.test.mjs
```

The test creates an exclusive private `action-audit-paper-*` directory under
`TMPDIR`, outside Git. Retain raw tapes/failure prefixes privately until triage;
never upload them to CI, PRs or public artifacts. Only aggregate counts and file
SHA-256 digests may be copied here. The operator must stop Paper even after test
failure and verify all four owned ports are closed. The test uses a non-axis-
aligned fixture pose rather than rewriting negative-zero observation values.

## Observed mismatch, not a qualification pass

On 2026-12-15, current main `1a9235659` plus this test captured genuine Paper
refusals and a normal move-block control. The actual CLI reported:

| Capture | Steps | Blocked | Done | Unknown | Actions | Fraction | Stuck |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| blocked | 11 | 2 | 3 | 0 | 5 | 0.4 | false |
| normal | 13 | 0 | 5 | 0 | 5 | 0 | false |

Blocked tape SHA-256: `a485e6d04c968cff2c49779718a4664e67b67b2388eb37d76e2fc20921b9b11e`.
Normal tape SHA-256: `3cba41446043872af22b64aab6f2cfad2807a9c5f1151e15955e1abee9d427fd`.
Both CLI calls exited zero and left tape bytes unchanged. The normal host status
was `done`; the blocked host status was `needs-help`. Missing and conflicting
receipt controls each produced unknown=1, done=4, noop=0, actions=5. These are
historical execution digests, not source hash refreshes or exact-head replay claims.
The surrounding physical test deliberately FAILED its >50% assertion.

The current move-block reducer emits one Stop per refused action, permits one
scripted replan, then emits help. Thus this actual bounded profile has two blocked
receipts, two successful Stops and one successful reply. See
`minds/core/index.js:229-245` and `driver/src/mind-hosts.mjs:218-241`. The audit's
all-original-action denominator correctly makes it 2/5, not stuck. Filtering out
Stops/replies, fabricating blocked Stop receipts, or changing the threshold would
violate this card. Other supported DirectMindHost jobs also stop on first failed
action; no >50% real profile is claimed here.

Earlier failed attempts are retained privately: strict tape rejection of actual
negative-zero look components; attempted second controller on a still-bound body;
and an unsuitable normal target that timed out. The final normal setup uses the
existing supported block-move fixture and a fresh authenticated session, without
weakening controller guards. All owned Paper/bridge processes were stopped after
each bounded attempt.

Offline validation: 10 audit tests passed, physical test skipped. `repopt doctor
. --run-probes` reported 164 checks passed but failed `regression_fast_tier`;
this is not a green doctor claim. The >50% physical acceptance remains OPEN and
requires repo-manager triage of the requested profile/binding contract. No shared
core changes, acceptance waiver, PR review approval or landing is claimed.
