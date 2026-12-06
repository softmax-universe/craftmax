# WSS interaction failure capture

Required invariant: preserve the failure-time Paper log and ActionAudit before an
opening/away restart truncates the log, and retain client/native/server callback
ordering without changing cancellation or conformance assertions. This is
observation, not a repair of the unexplained `menu-offline-follow` recurrence.
Raw TLS queued replacement is a separate investigation.

The WSS interaction matrix cell alone enables these opt-in mechanisms:

- `CRAFTMAX_CLOSE_EVIDENCE`: `server.sh up` snapshots existing `paper.log` and
  `paper/plugins/CraftmaxAdapter/actions.jsonl` before launching Paper. Unique
  snapshot directories prevent later starts from overwriting prior evidence.
- `-Dcraftmax.closeDiagnostic=true`: scalar `CLOSE_DIAG` lines in Paper's log:
  native closing/final close, scheduled server callback entry, Paper session
  publication and cancellation entry. Connection identity joins native callbacks
  to `paper-opened`'s audit session UUID; `paper-cancel` includes helper/task.
- `CRAFTMAX_CLOSE_DIAGNOSTIC`: append-only client metadata: request id/body/op,
  terminal status/code, local close call and client close code. No hello,
  arguments, frame bodies, close reasons or bearer credentials are recorded.

Suggested analysis: find the fresh client `menu-offline-follow` request/body,
join its id/helper to the preserved ActionAudit session and terminal result,
then join `paper-opened session=...` to native connection identity in the same
Paper process/log. Never use connection identity across Paper restarts. Timestamps
are epoch milliseconds on one fixture host; Java also emits monotonic nanoseconds.
An absent client terminal after socket loss is expected, not proof of missing
server cancellation. A `paper-close-entry current=false` is a stale callback;
its current session field is not the closed connection's audit session. Resolve
that connection through its earlier `paper-opened` line instead.

On job failure, CI stops Paper, captures its final log/audit and uploads
`wss-interaction-close-evidence`. Other cells and passing jobs do not upload
these diagnostics. Pre-start manifests retain source device/inode and byte
counts; copies during a live writer are observations, not atomic audit barriers
and can contain a partial final JSONL line. Final post-stop capture completes
that timeline. Missing source files are explicit in the manifest. Snapshots
copy only the two named evidence files, never token/config/key directories.
Diagnostics I/O failure does not alter lifecycle behavior; missing evidence
must remain an unknown, never inferred cancellation success.

Checks: `node --test driver/test/close-diagnostic.test.mjs
 driver/test/connector-close.test.mjs`; `npm --prefix driver test`;
`(cd adapter && ./gradlew --no-daemon test jar)`;
`repopt doctor . --run-probes --quiz`. Real WSS interaction execution remains
necessary to verify the joined lifecycle and the pre-restart snapshots.
