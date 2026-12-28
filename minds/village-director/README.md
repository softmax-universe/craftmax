# Living Village Director (disposable reference demo)

`demo/village.sh up` builds the isolated Demo Village and runs the external
`examples/demo-village.mjs` WebSocket host in the foreground. It is not a
production helper-mind installation. The host server still owns movement bounds,
kill switches, proximity, reply windows and moderation. Only one sidecar may be
connected to the adapter at once.

## Run

Install Node 22+, choose an OpenAI-compatible model and supply credentials in the
environment (or a scoped secret launcher; never put keys in argv or Git):

    export OPENAI_BASE_URL=https://api.openai.com/v1
    export LLM_MODEL='your-model'   # replace with your provider's model ID
    # Supply OPENAI_API_KEY through your secret manager/environment.
    demo/village.sh up

The command installs locked dependencies, fetches the pinned JDK/Paper, builds
the reference adapter and creates a disposable world. Join vanilla Java 26.4 at
`127.0.0.1:25766` (`25765` is the 1.21.8 test-owner bridge). Ctrl-C stops the director and its owned server. `demo/village.sh
down` stops that isolated server; it never targets the ordinary demo state.
`CRAFTMAX_STATE`, `MC_PORT`, `RCON_PORT`, and `ADAPTER_PORT` may override defaults.
Loopback binding is intentional. The legacy `demo/village.sh` (no argument) still
builds just the scenic preset without any model.

Five townsfolk: Tavi the Blacksmith, Mira the Baker, Ada the Librarian, Cora the
Herbalist and Oren the Farmer. Five is the entire cast; no extra golem is spawned.
Every 60 seconds they visit their next landmark, including the square/fountain.
These are lightweight repeating routines, not a Minecraft calendar/weather model.
Positions advance only from actual adapter receipts. Two stationary neighbours
within eight blocks alternate four turns (the scheduler accepts 2–4), facing one
another with `villager.look`. One village-wide conversation is active at a time,
with at least six seconds between ambient attempts and a 45-second meeting cooldown.
Failed/refused speech ends the conversation without retry. With no nearby player,
Paper may return `no_owner_online`; no conversation is claimed as delivered.

Right-click a townsfolk within six blocks, or type `Tavi, hello` (also `Tavi: ...`
or `Tavi ...`). The preset enables `/cmvillager chat on`; this is staff-only,
fixture-local (reset by clear/restart) and off by default in ordinary fixtures. Addressed chat uses the
existing `villager.clicked` event with optional bounded `text` and the same
single-use, session-bound click token. It does not suppress normal player chat.
An interaction stops that villager's movement, interrupts ambient model work,
sends a private reviewed welcome and pauses routines/chatter for 15 seconds.
An overloaded host leaves the adapter's fallback armed; no queued greetings.
Chat admission has a per-player 1.5-second cooldown.

## LLM and safety boundary

The model makes a new choice each turn from `dialogue.js`, with fixed persona
cards, the conversation transcript and the last 16 anonymous village-memory
entries. This is intentionally finite, reviewed dialogue, NOT unconstrained
role-play prose. Unknown/malformed answers are silent, not repaired into speech.
Player names/IDs, click tokens, raw chat and quest snapshots never enter model
prompts or shared memory. Only anonymous visits and closed helper/build topic
classifications are retained, in RAM, and erased on close. Helper appearances
and visible building observations can supply context; no world scans or RCON
are used by the director itself. The separate destructive builder uses staff
RCON only during setup.

`examples/village-model.mjs` is the explicit opt-in provider adapter. It requires
`OPENAI_API_KEY` and `LLM_MODEL`; accepts `OPENAI_BASE_URL` (default OpenAI v1);
uses HTTPS except for loopback providers; bounds requests to eight seconds and
responses to 16 KiB; and makes no automatic retries. The injectable model-port
validates the finite reply schema. The routine scheduler allows only one pending
ambient model call, even if a backend hangs. Click welcomes do not wait for it.

Every line still crosses the ordinary product Connector, negotiated pacing,
one-use reviewed-village provenance, the durable drop/uncertain-send ledger, and
Paper minor-class moderation. Generic CLI/MCP and ungranted ambient text remain
fail-closed. The private ledger is under the isolated village state directory;
do not erase it to retry dropped/uncertain text. Session replacement/disconnect
never replays actions. The live demo host/provider are fixture-only in the AST
capability graph and cannot be imported by product hosts.

## Deterministic verification

    NODE_OPTIONS="--require=$PWD/minds/test-support/no-network.cjs" node --test minds/village-director/director.test.js
    node --test driver/test/village-director.test.mjs
    npm --prefix driver test
    npm --prefix minds test
    export JAVA_HOME="$(demo/jdk.sh home)"
    (cd adapter && ./gradlew --no-daemon test)

The committed four-turn recordings are authored fixtures, not provider outputs.
`test-support/record-fixtures.mjs` is a manual, review-required fixture tool; CI
never generates recordings or calls a live provider. The OpenAI adapter test
injects a fake fetch. Loopback WebSocket tests prove the actual product transport
boundary with synthetic adapter receipts, not Minecraft execution.

For real movement, broadcast and player join-in on an owned disposable Paper
fixture (after `demo/server.sh up` and loading its environment):

    eval "$(demo/server.sh env)"
    CRAFTMAX_VILLAGE_PAPER=1 node --test driver/test/village-paper.test.mjs

This destructive test rebuilds the village. Never run it against production.
