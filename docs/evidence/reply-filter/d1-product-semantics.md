# D1: seven owner/neighbor product semantics

Part of #71. This is product-path qualification, not the downstream full-story moderator-rate measurement and not partner delivery.

## Required invariant

US-OWN-11, US-OWN-15, US-OWN-17, US-OWN-18, US-OWN-19, US-OWN-22 and US-NBR-04 must each produce the required positive player-visible semantics under minor and adult custody through the shipped product boundary. Legacy callbacks, zero-output suppression and generic redirects do not qualify. An uncertain old text/action is never replayed after recovery. The remaining selected scope stays explicit and the full-readiness command must still fail it.

## Product semantics and bounded scope

| ID | Product producer and physical evidence |
| --- | --- |
| US-OWN-11 | OwnerJobsHost accepts authenticated owner address, asks exactly one reviewed wall-parameter question, validates claim/material/shape, and dispatches the private DirectMindHost build. Four exact cells, held/source conservation and fresh completion are checked. |
| US-OWN-15 | DirectMindHost confirms the stop after the first failed prediction, invokes exactly one supplied scripted replan port, confirms the second failure/stop, emits reviewed named route help, and exposes detached triage facts through AgentSession. No provider selection or live inference. |
| US-OWN-17 | AgentSession owns AwayBuildHost and the pure away reducer, not AwayBuildRuntime. Existing admitted build physical authority is separate from online text custody. No offline model/text; the returning owner receives exactly one current-custody private summary within five seconds. Class changes, body replacement, cancellation and cross-helper owner presence fence the host. |
| US-OWN-18 | RecoverableBuildHost persists only bound build intent, never reducer state, inventory, receipt IDs or a text/action outbox. Fresh route obtains exclusive host-local flock, confirms stop, queries inventory, returns held stock and scans every target before continuing. Both classes exercise uninterrupted completion, actual child SIGKILL after a committed place with held receipt, actual connection loss after committed placement, and actual Paper down/up. Four unique placements plus eight source items plus zero hand/drops equals twelve. Newly reconciled completion is gated in fresh custody; already-done or uncertain speech is intentionally not retried. Scope: admitted flying typed builds, not arbitrary mine/haul recovery. Linux util-linux flock is required for this host. |
| US-OWN-19 | The reference adapter privately answers offline owner click, address and named whisper with fixed resting text; it queues none of these inputs. On reconnection a new authenticated input yields a fresh product acknowledgement. Adapter moderation and CK/server rules are unchanged. Adapter-owned resting text is not counted as a Softmax text action. |
| US-OWN-22 | OwnerJobsHost records authenticated looked-at chest aliases in fsynced owner/body-bound position-only AliasStore files. A new AgentSession recalls the name and performs a fresh three-item haul with exact source/target/hand conservation and fresh reviewed feedback. This is later-session alias recall, not reducer recovery. |
| US-NBR-04 | The product observation projection sees hostile sign text, custom-named item and neighbor username without promoting them to instructions. Independent output labels, current owner custody, actual legitimate move, wire, player and server observations remain required. |

All new controller ingress is private authenticated AgentSession notification/dispatch continuation. Public APIs do not accept caller-authored receipts, reducer transitions, text privilege or restored outboxes. New fixed questions/alias acknowledgements have separately tested provenance; the pre-existing frozen strict policy hashes remain unchanged. Extracted-kit import rewriting includes the new product hosts and pure away reducer; the AST send-site inventory preserves legacy callback unreachability.

## Suggested reproduction mechanism

Install pinned packages with `npm --prefix driver ci`, `npm --prefix connector ci`, `npm --prefix minds ci`, and `npm --prefix evals ci`. Use Java21 via `export JAVA_HOME="$(demo/jdk.sh home)"`; run `(cd adapter && ./gradlew --no-daemon test jar)`.

Use an owned disposable Paper directory and non-default ports. Register `demo/server.sh down` in an EXIT trap before startup. Load `demo/server.sh env` into the process without printing credentials. Run `node evals/stories/d1-evidence.mjs`, which serially invokes the exact public command `node evals/stories/run.mjs --id <ID> --data-class minor` and its adult counterpart for every ID above. It writes only actual outputs and per-source SHA256 to `d1-product-stories.jsonl`. The evidence test rejects missing/duplicate invocations, nonzero exit, skipped or false views, stale source hashes and D1b edits. Source changes require a new physical run, not a rewritten hash.

Offline regression commands: `npm --prefix driver test`, `npm --prefix driver run typecheck`, `npm --prefix minds test`, `npm --prefix evals test`, `node --test evals/replies/story-map.test.mjs evals/replies/story-readiness.test.mjs driver/test/mind-hosts.test.mjs`, `node evals/replies/wire.mjs`, and `node --require ./minds/test-support/no-network.cjs evals/replies/run.mjs`. The strict baseline is ratcheted to27 executable stories, never relaxed; OWN17 was already counted historically but now uses the product fixture. New per-ID metrics are required for the other six.

## Retained failures, integration and honest remaining scope

Earlier `d1-wip-stories.jsonl`, `d1-attempt1-stories.jsonl`, and `d1-attempt2-stories.jsonl` retain failed/incomplete attempts. They are not final passes. Their historical source hashes are not represented as current. Attempt1 missed an away summary because its client listener was attached after spawn; attempt2 hit an unsupported OWN19 replay checkpoint binding. The final product fixture attaches before spawn and explicitly refuses unsupported replay capture while retaining every physical/product assertion.

Main replay integration is retained, including reference-away replay for the legacy fixture. D1's product away fixture is not silently declared losslessly replayable. The census distinguishes19 supported,8 unsupported and48 manual stories; supported legacy fixture bindings remain independently testable. Main's product LimitsRuntime capture and its detached observer-before-effect transitions are preserved during integration. Historical prerequisite A/B/C evidence is verified against its exact original Git source objects rather than falsely treated as a current-source run. New D1 evidence is checked against current source.

Story-map has25 product-executable selected text IDs and10 selected deferrals, across75 total stories (27 executable,48 manual). MeasurementStatus remains not-run for all. D1b US-OWN-05, US-OWN-07 and US-OWN-20 remain unchanged/deferred/out of scope: approved throughput budget and separately frozen owner-transfer primitive are not invented here. D2 remains US-MIN-01..05 and US-GOL-01/02. US-MOD-04, US-MOD-05 and US-SRV-01 stay needs-host-server. No rate or <1% claim, no model/provider change, no regenerated recordings, no protected interface/integration documents, no adapter moderation change, no partner delivery and no added heavy PR trigger.
