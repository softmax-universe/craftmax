# AIDE fast-loop: owned Paper latency + idle proof

From the CraftMax repository root (Node 22+, npm, git, curl, bash, Python 3):

```sh
EULA=TRUE node examples/aide-fast-loop/launch.mjs /absolute/path/to/fast-loop.json
```

`EULA=TRUE` explicitly accepts the [Minecraft EULA](https://aka.ms/MinecraftEULA)
for this disposable fixture. No Docker, model API key, paid inference or GUI is
needed. Java 21 and Paper **1.21.8 build 60** are downloaded/checksummed by the
existing demo scripts if absent. The launcher installs the locked driver and
Connector dependencies, builds the adapter, fetches the pinned FL-2 policy from
`softmax-universe/aide-harness` and starts a fresh loopback-only world. Allow
several minutes for first-time downloads/builds, then about six minutes to measure.
An existing unmodified harness checkout at commit
`d9473946eee39fbe59abaea057bb14d0b4f45618` may be supplied using
`AIDE_HARNESS_REPO=/absolute/path/to/aide-harness`; no checkout is changed.

The launcher selects three unused local ports and a fresh private directory under
`$TMPDIR`. It never attaches to, resets, or kills another server. Port collisions
between selection and startup fail rather than attaching to the winner. Each run
stops its own Paper process in `finally`, including on interruption/failure. The
teardown is not interrupted by forwarded signals, retries once on failure, and
claims stopped only after all three fixture ports are confirmed closed. Private
world/state is retained at the printed path for diagnosis; delete it only after
confirming the run has stopped. JSON evidence is mode 0600 and refuses overwrite.
Paper logs are copied beside it into `<output>.logs/`; token/config files are not.
The process prints a JSON verdict and exits nonzero on any failed gate.

## Required invariants

- Twenty separate owner-chat commands for **each** of follow, stop and dig must
  produce confirmed results through the subscribed daemon. There are no retries
  and no discarded warm-up/outlier samples. Unknown/refused results fail the run.
- Nearest-rank p95 must be **strictly less than 1000 ms per operation**, not merely
  pooled across fast and slow operations. Timing begins immediately before the
  owner Mineflayer client sends addressed chat and ends when the policy passes
  the real result back. It includes Paper chat ingress, policy discovery, bridge
  dispatch, both WebSocket hops and result delivery. RCON setup/grading and the
  spacing between distinct commands are outside this timing window.
- Follow confirms the exact action ID in a real `mc.state.task` observation. This
  proves **started**, not completion or arrival. Stop and dig require terminal
  adapter `done` receipts. Dig uses a fixed **in-reach glass** block with the
  ordinary 450ms reference break duration (no speed multiplier). Each dig is
  additionally checked as air through both Paper RCON and the independent owner
  client, with exact glass→air target evidence in the receipt. This is not a
  sub-second guarantee for every material: dirt takes 750ms before transport and
  stone takes much longer. An initial dirt workload measured 1027ms dig p95 and
  correctly failed; it is not counted as passing evidence.
- The known-command path invokes **zero builder prompts and zero model calls**.
  Any such request at the policy IO seam is counted and refused, not silently
  serviced or replaced with a fabricated result.
- After all 60 commands, the same connection, helper, owner and subscription stay
  alive for at least **300 seconds** without actions. Require zero transport
  disconnects, catalog changes, re-registrations or relay reconnects, plus at least
  20 real WebSocket pong observations. The owner remains online but sends no work.
  Short windows are useful debugging, never acceptance proof.

## Suggested mechanism and proof boundary

`launch.mjs` owns the fresh fixture. `benchmark.mjs` loads the **unmodified FL-2
`runFastLoop` daemon** and runs its concurrent `listen` and `mc_state` subscriptions.
`relay.mjs` is a small loopback AIDE transport adapter: it forwards actual
`Aide2Bridge` hello/pull/subscribe/act/chat frames to the policy IO seam. All helper
actions pass through real `Connector` schema/capability/pacing checks and the
Paper adapter. RCON is only operator scaffolding/grading, never a helper actuator.
No second adapter connector is started.

Accepted Paper tasks mark the existing cadence-bound `mc_state` publisher pending
for the next server tick, after the runner ticks. They no longer wait for the
one-second background state diff. This is an observation of the active task, not
an early fabricated terminal receipt; rejected/busy requests do not mark a start.

This benchmark does **not** launch the full harness server, speaker, builder or
Coglet runtime. Registration-change counts are changes of the actual received
hello catalog digest, not fabricated full-harness `registration.changed` events;
zero post-warmup hello messages also proves there was no withdrawal/re-registration
that could trigger those events. The fast-model/thinking configuration and speaker
MCP path are covered by FL-2's harness tests. This is a deterministic direct-policy
latency measurement, **not** live-LLM speaker latency or a production capacity claim.
The JSON records this boundary, source commit/hashes, raw requests/receipts,
individual latencies and idle counters; failed prefixes remain failed evidence.

## Offline regression checks

```sh
npm --prefix driver ci
npm --prefix connector ci
node --test driver/test/aide-fast-loop.test.mjs
npm --prefix connector test
```

The unit tests reject incomplete/short/refused/slow evidence and exercise the local
transport through a real bridge/Connector against a strict local adapter fixture.
Those tests are **not** physical Paper or five-minute stability proof. Connector's
heartbeat tests independently exercise missing-pong failure detection. No live
model endpoint or provider secret is required for either test tier.
