# Controlled Paper action-audit qualification

This is a bounded scripted controller qualification, not a natural model failure,
model evaluation, production runtime or replay/world-completion claim. It leaves
`evals/replay/action-audit.mjs` and other audit families unchanged.

Required invariant: use only an explicitly authorized owned disposable Linux
Paper fixture. The CLI fails without it, verifies actual Paper PID/cwd/socket
ownership with the existing saved-job safety guard, and holds the shared
`isolated-exam.lock` across reset, capture, grading and teardown. Do not run a
second connector or another plot-reset suite on that world. No config/proxy
endpoint overrides; no fallback to authored/offline data.

Suggested mechanism (from repository root, Java/Node dependencies installed):

    npm --prefix driver ci
    npm --prefix evals ci
    npm --prefix minds ci --ignore-scripts
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon jar protectionFixtureJar)
    export CRAFTMAX_STATE="$TMPDIR/action-audit-owned-paper"
    export MC_PORT=28765 PAPER_MC_PORT=28766 RCON_PORT=28775 ADAPTER_PORT=28780
    export BIND=127.0.0.1
    demo/server.sh up
    eval "$(demo/server.sh env)"
    CRAFTMAX_JOBS_DISPOSABLE=yes CRAFTMAX_ACTION_AUDIT_PAPER=1 \
      node evals/audits/action-audit-paper.mjs
    demo/server.sh down

The operator starts/stops the dedicated fixture; the CLI owns the exam lease and
its owner/helper/session sockets. It uses the shipped AgentSession's mandatory
Connector, pacing and text authority. No model, text-policy bypass or protection
bypass is involved. RCON arranges occupied/empty supported cells and inventory,
then grades cells; it never performs the helper's control placements.

The stuck script issues exactly 12 placements over four occupied cells. The
normal script issues four placements over the same four cells after an explicit
reset. Both use fresh correlation IDs; no uncertain request is retried. Only the
placement attempts are in these audit denominators; setup and teardown are not
silently counted as controller actions. Each action's original body, ID and args
are synchronously saved before Connector dispatch, followed by the exact returned
JSON-RPC frame. The read path joins only that original body and matching returned
ID into normalized `mc.result` envelopes for the existing `auditActions`.

Independent RCON block predicates and owner-client block packets must agree
before/after every cell: stone remains unchanged for stuck, air becomes dirt for
normal. Counts alone do not qualify world effects. Twelve blocked acts yield
stuck=true (strictly >50%) and four cells; four successful acts yield normal=false.
Missing/malformed receipts, unexpected counts, IDs, body, targets or world views
fail, as does a report that differs from recomputation.

Output is private, mode 0600 inside a mode 0700 directory under CRAFTMAX_STATE
(or a fresh CRAFTMAX_ACTION_AUDIT_OUT directory). Preserve failed prefixes.
`stuck.jsonl` and `normal.jsonl` hold exact alternating action/response rows;
`.seal.json` companions hold SHA-256 byte digests, controlled provenance and
independent world observations. Seal, reread and validate disk bytes before
calling the existing audit. `report.json` is saved then reread/recomputed from
both sealed captures. Never commit credentials or raw captures. Digests detect
corruption, not deliberate fabrication by the trusted local operator; these are
not signatures or remote attestation. A provenance label alone never proves
physical execution. Offline authored tests deliberately emulate this format to
exercise rejection paths and are not physical evidence.

Offline acceptance:

    node --test evals/audits/action-audit-paper.test.mjs
    node --test evals/test/action-audit.test.mjs

The first command covers pre-dispatch persistence, exact returned frames, capture
and report corruption, absent/misjoined/invalid receipts, wrong target/body,
false provenance and contradictory independent world views. Gated CLI with no
fixture must exit nonzero. Physical success requires running the CLI above on
actual owned Paper and retaining both captures/report, not just passing tests.
