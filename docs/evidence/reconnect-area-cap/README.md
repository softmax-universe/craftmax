# Clear-area reconnect incident (2026-12-09)

## Required invariant

Every admitted v0.1 composite must fit the unchanged wire receipt contract:
`changed`, `skipped` and `completed` are bounded by 96 cells. An operator's local
`area-max-cells` setting may tighten admission (1..96), never expand that contract.
Oversized clear/fill/blueprint envelopes return `rejected/invalid_region` before
world reads or effects. Collect snapshots use the same bound. Never truncate
committed evidence, relax Connector validation, or replay uncertain actions.
The existing app-owned AIDE hello already teaches the 96-cell envelope; larger
work must be planned as separate bounded actions, each checked against its receipt.
No harness source, prompt, schema or test is changed by this fix.

## Original evidence and causal join

`incident.json` is a privacy projection of the original MBP Paper log and audit,
not a reconstructed client wire capture. Audit retains original at/id/op/args/result;
private adapter session, helper and owner identities are omitted. Only connection
lifecycle lines are retained from Paper. The original frontend configured a no-op
Connector log sink; its close-side cause/reason was not retained. Capture-time
source and installed JAR SHA are recorded separately from this branch's runs.

The log's timezone is UTC+11. Connections 388–393 did not each last one second:
the 1–2 second interval was the retry delay. Sessions 388–392 lasted about
12, 16, 14, 4 and 7 seconds; 393 lasted about 149 seconds. All closed with 1006,
not the adapter's 4003 replacement code. Six close timestamps (387–392) align to
the same second as the six captured oversized `mc.clear_area` terminal receipts.
Those results contain 125 or 245 visited cells and 125–245 skipped entries.
All six fail the production validator specifically at `evidence.skipped maxItems:96`;
normal query/goto controls pass. All eight frames pass production UTF-8/byte/depth/
node parsing, ruling out those frame limits for these captured receipts.

Root cause: PR #108 allowed `area-max-cells` up to 4096 in `HelperBodies`, and
`AreaWork.plan` used `Math.max(96, maxCells)`. This expanded execution without
changing/negotiating the v0.1 response contract. Connector correctly terminated
on the resulting invalid receipt and retried without replay. Repeating the same
large request caused the apparent reconnect loop. A changed-cell count <=96 does
not make a receipt legal when skipped entries exceed 96.

## Suggested reproduction and qualification mechanism

Install driver/connector/minds dependencies and Java 21 per `AGENTS.md`. Run only
against an owned disposable server, never the live player's server. The script
uses isolated private state, loopback ports 26665/26675/26680 (overridable), and
`CRAFTMAX_AREA_MAX_CELLS=4096`. Credentials stay outside its output directory.

    bash connector/paper/area-cap.sh /absolute/fresh/capture

Default measurement is a real 600,000ms minimum, with repeated actual Paper follow
jobs, observed task IDs, oversized-clear refusals and valid small clears through
production Aide2Bridge and Connector. A deterministic AIDE peer exercises the same
wire boundary used by the Command Deck; it is not the full private harness/UI or
live inference. The original incident evidence came from the actual Command Deck.
No live models are used. Optional second argument shortens a diagnostic run only;
it is not ten-minute acceptance. For an existing owned server, load its unprinted
`demo/server.sh env`, set `CRAFTMAX_RECONNECT_EVIDENCE` to a fresh directory and run
`npm --prefix connector run paper:area-cap`.

To reproduce the defect, build the unchanged base adapter JAR in a separate
checkout and set `ADAPTER_JAR=/absolute/old.jar` when invoking the same script with
second argument `0`. The first 245-cell request produces an illegal receipt and
the assertion fails with local/disconnected instead of an adapter refusal. The
negative capture is expected to exit nonzero; never call it a passing acceptance.
`before/` preserves that physical failure; `before-unit.xml` preserves both Java
regressions failing before the production fix. `short-fixed/` is diagnostic only.

The original operator setting was observed as `area-max-cells: 1024` during the
read-only incident investigation (only that scalar was read, no credentials).

## Completed ten-minute qualification

`ten-minute-summary.json` and `ten-minute.tar.gz` retain a fresh integrated-source
run on `f223054912eb1e83981984c60931259d9eaadcdc`: 606,153.907554ms, 58 actual
Paper follow jobs with matching observed task IDs, 59 oversized refusals, 58 small
clears, 175 unique actions. Every returned result equals both its actual inbound
wire receipt and independent adapter audit result. Generation stayed 1 throughout;
zero measured closes/backoffs. The Paper log has only the fixture setup switch
and final teardown close, outside the measured window. The scripted peer uses no
model. This proves ten-minute transport/job custody on real Paper, not the full
private Command Deck UI or production supervision.

The archive contains the test TAP, status/close/wire/outcome rows, privacy-projected
audit, source/JAR provenance and filtered Paper connection log. Archive members
were byte-verified after compression; per-file and archive SHA-256 are in the
summary. Capture-time source identity is deliberately not relabeled as a later
documentation/evidence commit. The original MBP runtime/server was not modified.

Local complete runs: adapter tests passed; Connector 312 passed/5 optional skips;
driver independent review run 1,806 passed/1 skip; doctor 146 checks passed.
Initial loaded local runs retained two Python-runtime Connector failures and a
client guard cancellation failure; isolated/independent reruns passed. This does
not classify those failures as infrastructure noise or repair their unrelated
paths. The first PR CI Connector Python runtime job also failed; final exact-head
required CI remains a separate merge gate, without waivers.

Offline regression commands:

    node --test connector/test/area-cap-incident.test.mjs
    (cd adapter && ./gradlew --no-daemon test --tests '*AreaWorkTest')
    repopt doctor . --run-probes

The socket replay deliberately continues to require fail-closed behavior for an
old oversized receipt. The Java tests require rejection before ticks/read/effect,
cover all three region operations, and bound collect's skipped receipt too.
`demo/server.sh` exposes the existing operator setting for reproducible fixtures;
production authority is independently clamped in the core and Paper body port.
