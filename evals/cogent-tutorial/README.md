# Recorded cogent tutorial

Run from the repository root (Node 22+, Java from `demo/jdk.sh`):

    npm --prefix driver ci
    export JAVA_HOME="$(demo/jdk.sh home)"
    ./adapter/gradlew -p adapter --no-daemon jar
    node evals/cogent-tutorial/run.mjs --offline
    npm --prefix evals test

`--offline` means no models, accounts or inference services. The first run can
fetch the canonical checksummed Paper/JDK/ViaProxy dependencies. It creates its
own loopback Paper world/ports, never attaches to an existing server, and stops
that fixture on exit. The reference flat fixture has a stone floor at y=77,
a gold block at 5,78,9, three five-log oaks, noon, clear weather and no mobs.
The setup is operator-only RCON; cogent actions use normal Mineflayer player
movement/digging/inventory crafting, not RCON teleports, grants or placement.

A headless loopback `/invite` accepts `{message, stay:true}` and returns
`{workspace_id}`. The same recorded cogent stays for all four instructions and
is stopped at teardown. This is the offline invite stand-in, not a production
Softmax/AIDE 2 authentication/linking implementation. The idea's upstream
`connector/gateway`/AIDE 2 dependency is not present in this checkout; no live
mode is offered or silently substituted. The tape explicitly identifies itself
as authored deterministic decisions, not a captured model conversation.

## Checks and negative control

Only fresh RCON reads decide outcomes: exact player presence, 3D distance at
most two blocks from the gold block center, at least three oak logs in inventory,
and at least one crafting table in inventory. Speech never passes a task.
Malformed/missing entity or inventory state fails closed. The table is kept in
inventory, matching the upstream tutorial (not placed as a world block).

    EVAL_WORK_DIR=evals/out/cogent-tutorial-negative \
      node evals/cogent-tutorial/run.mjs --offline --speech-only

The negative control does the first three tasks, then only says it crafted.
It must exit 1 with `craft-table: failed (holds 0/1 crafting_table)`.
The dedicated CI job exercises both real Paper runs; unit tests also exercise
an explicitly synthetic world port and a real loopback HTTP upload receiver.
These are recorded-decision/reference-fixture results, not live-model, native
client, production owner-link, or launch-readiness evidence.

## Image/artifact contract

`EVAL_WORK_DIR` overrides the default `evals/out/cogent-tutorial` output directory.
`results.json` retains `{suite, error, tasks}`; tasks have `id`, `status`
(`passed`, `failed`, `error`, `skipped`), UTC `started_at`/`ended_at`, `detail`,
and optional numeric `metrics`. All four IDs are always enumerated; setup faults
record an error and skipped tasks. Any error/non-pass exits 1; usage exits 2.
SIGTERM/SIGINT stop the invited cogent and owned fixture before final artifacts.

`events.json` contains terminal task events. `recording.jsonl` is versioned
`craftmax-tutorial-world-v1`: a header followed by timestamped invite, task-start,
recorded-action, RCON command/reply and check rows. It is an audit of actual
commands and observations, not the upstream browser `.packets.txt` viewer format;
no packet replay or timing compression is claimed. Failed prefixes are retained.

Optional `EVAL_UPLOADS` is a JSON map of these three exact artifact names to
HTTP(S) PUT URLs. Unknown names are rejected. Uploads are bounded to 15 seconds
each with redirects disabled; `results.json` is sent last. A failed upload exits
nonzero without printing the URL. No fixture directory, password, environment,
server log or other file can be selected. Known credential/token/password/key
values, trace credentials, upload URLs/query values, and their encoded/JSON
escaped forms are filtered before disk writes and again at the PUT boundary.
This is defense in depth for known secrets, not a general-purpose DLP scanner.

Source inspiration: `softmax-universe/coworld-minecraft-api` revision
`b173ffee3b444317715bbff6d31bcd2b12b3bd26`, `evals/{tasks,run,uploads}.mjs`
and `evals/dev/fake-invite.mjs`. CraftMax reuses its own RCON, owner client and
canonical disposable fixture instead of copying another server lifecycle.
