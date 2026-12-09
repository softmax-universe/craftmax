# Minecraft fast loop

Required invariants:

- A known command reaches the live registered `mc_*` actuator directly, with no model or builder request.
- Ownership, the chosen body and the coworld are host configuration, never authority supplied by chat text.
- Subscribed state keeps body IDs and owner/player coordinates warm. Removed, offline or stale state is not
  an execution grant. The harness checks the current registration, and CraftMax still checks strict wire schemas.
- Only `missing_skill` or `missing_capability` creates asynchronous builder work. Transport errors, schema
  errors, offline apps, rejected receipts and uncertain outcomes do not. Never automatically replay an act.
- A follow start observation is not completion. Tell the speaker precisely what was confirmed.

Suggested mechanism:

`daemon.mjs` is a self-contained example daemon for the harness's `policy_run`. It uses the same
HTTP calls as `aide.js`, without spawning a CLI for each call. It subscribes to `mc_state` every 100 ms and
listens to chat concurrently. It needs no model key and never calls `complete` or `ask`. It discovers the
pinned helper's live name/owner/capabilities through `mc_bodies` and checks the live registration before an act.
Freshness follows each body's observation `seq`/`at`, not the arrival of an enclosing multi-body snapshot.
An initial cached observation retains its upstream age. Future/malformed timestamps fail closed; the host and
Paper clocks must be synchronized. Once accepted, monotonic local time bounds its remaining lifetime.
Use a recent CraftMax bridge with `mc_bodies` pull and `mc_state` subscription (FL-1).

This is the harness-side chat router, not a replacement for the larger skill library in
`skills/cogent/policy.mjs`. That skill runner can continue to own its task/checkpoint/recovery loop.
Do not have both policies dispatch the same user command. Select one command owner per body; use Factory
for preparing new skills, never as an extra execution hop on the known-command path.

## Install once, then keep running

The builder (or the host provisioning the coworld) does this once in the Minecraft shared workspace:

1. Copy `examples/aide-fast-loop/daemon.mjs` from this repository into the shared-workspace clone as
   `daemon.mjs`, and make it executable (`chmod +x minecraft-fast-loop.js`).
2. Next to it, write `minecraft-fast-loop.json` with the actual live body ID and pseudonymous p_ owner ID obtained from the
   trusted host/adapter. Example shape only; replace both placeholders:

   ```json
   {"app":"craftmax","body":"<live h_ ID>","owner":"<owner p_ ID>","staleMs":3000}
   ```

   Install only in that owner's authorized chat/coworld. The harness scopes the policy token to that coworld;
   the adapter's ownership gate remains authoritative. Never infer ownership from a user's or model's text.
3. Commit the program/config in the clone, call `publish`, then register it through MCP:

   ```json
   {"name":"minecraft-fast-loop","path":"daemon.mjs","daemon":true}
   ```

   This is the `policy_run` tool's input. The harness starts it now and after workspace restarts, without a
   builder turn for each command. Its token is issued by the harness; never put tokens in the config.

For an already harness-started policy's environment, the executable can also be launched as:

```sh
node examples/aide-fast-loop/daemon.mjs /path/to/trusted-config.json
```

`policy_run` supplies no arguments, so a published copy defaults to its sibling `minecraft-fast-loop.json`.
The program is self-contained and needs no relative imports or installed packages.

## Commands and receipts

Exact whole-message grammar (case-insensitive), optionally addressed as `Pip …` or `have Pip …` using the
helper's current display name:
The reference adapter's `[AI] ` display label is optional when addressing that same pinned helper.

- `follow me`: follow the pinned owner for 30 seconds, distance 3. Uses canonical nested args. If the current
  registration advertises `wait_for: "started"`, returns on the matching state-task observation; this does not
  mean the 30-second follow completed. An older bridge may wait for the terminal receipt instead.
- `stop`: cancel the current task. Does not require a fresh coordinate observation.
  At most one act is in flight per body: even Stop is refused while a command is pending,
  never queued. The reservation starts before discovery, so delayed discovery/registration
  cannot turn later messages into a queue. Use a bridge advertising follow-start receipts
  for prompt sequential Stop; a legacy follow must first return its terminal receipt.
- `dig X Y Z`: one explicitly addressed integer block coordinate within CraftMax bounds. No implicit target,
  area excavation, free-form script, chain of commands or inventory/build synthesis is executed here.

Negated, conditional, malformed or ambiguous commands do not execute. Ordinary addressed chat (`Pip, hello`)
goes to speaker. Only an affirmative `have Pip …` request (excluding greetings/questions) can become an
unknown-skill request (`have Pip dance` is `missing_skill`); a known operation absent from the
live registration/body capabilities is `missing_capability`. These enqueue one builder prompt, not `ask`, and
pass a note to speaker immediately without waiting for builder/Factory completion. Requests are data, and the
builder is explicitly told not to execute or replay them. Duplicate gaps coalesce for a minute; there are at
most 32 distinct gap keys per daemon run. Restart to admit more. No success/completion notification is invented.

Every message is passed on with a bounded note. Speaker already sees these policy notes and is instructed
not to repeat a dispatched command. The policy checks one pinned body and does not interpret another body in
chat context as an instruction to retarget. On a stream failure it exits, clears warm state, and lets the harness
restart it; it reads only new live messages, never history. At 4096 distinct messages it exits for a bounded
fresh run. There is no retry of an unknown act. The policy exposes no persistent queue of commands.

The ordinary harness builder wakes for coworld setup, registration changes, scheduled planning and explicit
user requests are unchanged. The zero-builder-wake invariant here concerns known-command routing by this
policy, not a prohibition on unrelated builder work elsewhere in the workspace.

## Verification

Install the in-repo transport dependencies and run the moved tests and bridge verifier:

```sh
npm --prefix driver ci --no-audit --no-fund
npm --prefix connector ci --no-audit --no-fund
node --test examples/aide-fast-loop/minecraft-*.test.mjs
node --test examples/aide-fast-loop/verify-minecraft-bridge.mjs
```

The tests read canonical `spec/v0.1/` directly, never copied schemas. They cover executable
HTTP routing, strict grammar, ownership, gap merging (60 s / 32 distinct keys), per-body
freshness, spacing, receipt semantics and no replay. No inference is used. These are not
live Paper latency or five-minute idle evidence.

This runs the real policy, `Aide2Bridge`, and `Connector` over two real WebSocket hops to a strict local
adapter fixture. It verifies follow start, stop/dig terminal adapter receipts, real pseudonymous owner IDs,
and zero builder/model calls. Distinct user commands are spaced beyond the advertised action pacing gap;
a refused action is never automatically retried. This optional check is not a Paper server benchmark.