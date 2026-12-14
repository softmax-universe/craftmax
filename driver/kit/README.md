# Adapter conformance kit 0.1.0

This kit contains schemas, examples, a WebSocket client, a simulated owner,
and destructive conformance checks. It needs Node 22+, npm and a disposable
Minecraft 1.21.8 test server with an adapter and RCON. No hosted service,
model, account or provider is used. No server plugin is included or delivered.
Reference-fixture qualification is maintained separately from this archive;
its test server is not part of the kit and is not an adapter deliverable.
The repo's haul, build and mine mind integration gates are not adapter interface checks
and are not packaged: they import mind code outside this archive. The packaged
interface suites (including owner menus, villagers, limits, staged opening, owner-away work and border handoff) remain separate.

Maintainers: clear inherited NODE_TEST_CONTEXT for child test processes or Node
can suppress nested execution. Keep pointing observations in driver/src (other
repo tools re-export them). Enable wire capture only via CRAFTMAX_KIT_TRACE and
redact credentials at collection and again before report persistence.

From the extracted directory:

    npm --prefix driver ci --ignore-scripts --no-audit --no-fund
    node driver/kit/run.mjs --list
    node driver/kit/run.mjs --config /absolute/operator/config.json --transport ws --out ./report
    node driver/kit/run.mjs --config /absolute/operator/config.json --suite connection --out ./connection-report

`--list` emits one JSON line per registered check, including generated cases,
with its suite and the heading it tests in the helper interface. Listing invokes
no check callbacks and requires no endpoint or credentials. `--suite` is
repeatable. Only `ws` transport is implemented; other values fail closed.

Copy `driver/kit/config.sample.json` to a private operator directory and supply
absolute credential-file paths. `host` applies to the Minecraft and RCON
connections; `url` is the adapter endpoint. The sample fixture commands are
reference conventions, not a required production operator interface. Adapt
claim/spawn/dismiss, class, kill/release, protection-injection and restart hooks
to your disposable server. Restart command arrays are executed directly,
without a shell. They must exist on the kit host; the archive includes no
server launcher. Audit tests require a readable local action-log mirror.

The current fixture still assumes an allay with a one-stack hand, a flat plot
around 0,78,0, English command replies, and Owner/Stranger test accounts.
Some cases issue reference-specific RCON commands directly. This kit does
not claim arbitrary production adapters pass just by editing the config.
Use a compatible test fixture, never a live server or real player accounts.
It fills and clears the plot, changes inventories and moderation classes,
restarts the server, and flips kill switches. Run one kit at a time.

`ADAPTER_TOKEN_FILE`, `ADAPTER_TOKEN`, `MC_HOST`, `MC_PORT`, `ADAPTER_PORT`,
`RCON_PORT`, `RCON_PASSWORD` override the corresponding file settings.
`CRAFTMAX_ACTION_LOG` selects the audit mirror. Clear inherited demo/server
variables before using a different config; `CRAFTMAX_PROXY_URL` overrides the
adapter URL. A configured `url` takes priority over host/adapter port.
Dependencies are downloaded only by `npm ci`; preinstall them before a network
isolation test. The checks themselves need only the configured local servers,
operator files and commands, never any external service. Dependency licenses
are retained by npm. The archive manifest records SHA-256 for every payload
file and the source revision; it is integrity metadata, not a signature.

Every run creates a new output directory (existing paths are refused):
`junit.xml`, `report.html` (one self-contained page) and `report.json`.
Each suite is pass, fail or skipped; unselected suites are explicitly skipped,
not counted as passing. Setup/import failures and wall-clock/output limits
fail closed. Exit 0 means selected suites passed; 1 means failure/incomplete;
2 means usage/configuration failure. Selected checks have a ten-minute
per-suite wall-clock limit. Faults include a real 70-second hold.

Failures include the suite-window wire transcript captured from connector
instances (including agent subprocesses), with authentication values redacted,
up to 4 MiB per process. It is not a raw TCP capture; low-level malformed-frame
checks can fail without connector messages. JSON diagnostics carry check
names. Reports may contain test chat and world data: review them before sharing.
No automatic upload or delivery occurs.
## Capability evidence levels

JSON `capabilities` and the HTML table report the highest demonstrated level per
connection/body/op, retaining source line, suite, request ID and check attribution.
These are historical levels reached in this report, not current connectivity or
permission to act. No evidence means unknown (not unsupported).

- available: a schema-valid body advertisement names the op;
- connected: that advertisement follows a successful hello on the same connection;
- acting: a valid dispatch has a matching running-task notification or valid done
  receipt (rejected/error/unsent requests do not count);
- completed: a schema-valid done receipt AND an explicit op/request-bound
  server+owner observation from a passed selected check in a passed suite;
- reliable: at least two distinct completed request IDs in that connection/body
  scope, with all recorded dispatches observed, no refusal/conflict and no
  failed/skipped checks in contributing suites. This is bounded repeat evidence,
  not a production success-rate, general survival qualification or SLA.

The projection never changes suite results or merge/qualification gates. Cached
IDs are not repeat trials. Disconnect/body replacement retires pending attribution;
conflicts invalidate affected completions. Malformed/truncated traces cannot
qualify completion. Receipts alone never prove an independent effect. Currently
explicit completion observations are instrumented for the movement goto check and
the two-material dig check; other ops conservatively stop below completed until
their own independent assertions are instrumented. Node synthetic tests exercise
report logic only; they are not physical qualification evidence.

## Border fixture

`--suite border` requires two disposable loopback adapters named `demo-a` and
`demo-b`, a proxy for the same owner connection, and `CRAFTMAX_MESH_MANIFEST`
pointing to an operator-prepared JSON file. Each `a`/`b` entry supplies `host`,
`minecraft`, `rcon`, `adapter`, `token_file` and `rcon_password_file`; `proxy`
supplies `host` and `port`. Only file paths, never credential values, belong in
that file. The reference repository's `demo/server.sh up --mesh` writes it, but
no reference server/proxy is packaged in this archive. As with the other
operator-backed lifecycle fixtures, arrange the disposable worlds and owner
commands before running the suite; this is not production discovery or draining.
