# Owner replies (pure host boundary)

Use `initialMemory(body, owner, groundingContext, replyPolicy)` and `step(event,
memory)` from `minds/replies/index.js` instead of calling the grounding reducer
or core directly for owner-visible talk. This wrapper composes #54; it does not
change the host server's endpoint, install a mind in the server, or implement a production host.
All effects are ordinary `mc.reply` actions, sent only to the authenticated owner
by the existing endpoint and still subject to the host server moderation.

Host contract

- Supply trusted `reply.context` events, with `body` and payload
  `{data_class, owner_online, reply_allowed, reply_chars, helper_name?}`.
  Copy `reply_chars` from authenticated `hello.limits.reply_chars`; never from
  player chat or model output. Missing/invalid class, presence, setting or limit
  suppresses talk. A limit too small for a complete sentence suppresses it rather
  than truncating its meaning. `helper_name` is the authenticated body display name
  (with or without `[AI] `), used only for the exact addressed status fast path.
- Normalize schema-validated `mc.heard` with `heard(message, sessionSequenceId)`.
  It preserves the wire data class, checks owner/duplicates via grounding and
  updates classification only for accepted owner instructions. The host owns
  authentication and monotonically identified receipts, not the model.
- Other grounding/core events retain their documented envelopes. Send actions
  via the connector and translate actual results back to `mc.result` with the
  original correlation ID. Reply IDs have their own `:reply:` namespace; reply
  receipts never advance, reset or replan the physical controller.
- Route `llm.complete` through the existing model port and enqueue `llm.reply` in
  a later step. No provider/model is chosen here. The Paper fixture uses the
  scripted fake's fixed authored move-block answer; offline cases use recorded
  grounding replies and a deliberately disobedient scripted answer fake.
- A multi-helper host can send wrapper replies through `OwnerReplyGate` from
  `minds/reply-filter/owner.js` with one persistent root per host and the same
  authenticated owner ID across helpers. It rechecks current policy and shared
  drop/uncertain-send history just before delivery; feed only its returned matched
  receipt back to the reducer. See the durable gate contract in the shared README.
  The Paper fixture now uses it; this does not cover raw connector/product sends.
- Persist the complete wrapper memory when using checkpoints. Pending reply IDs
  (cap 32, then suppress new talk), dropped-text bans and sequence numbers must
  survive together. Do not evict bans to make room. Host reconnect, presence and
  policy updates precede dispatch; the adapter remains the final presence gate.

Policy

All lines from this wrapper now pass through the [shared filter](../reply-filter/README.md)
and reviewed `rules.json`. `memory.filterCounts` tracks attempts by rule; existing
v1 checkpoints acquire counters lazily. Strict-mode model answers use the narrower
answer vocabulary; both modes reserve factual completion/count templates to trusted
job evidence. This is Part of #71, not
proof that raw connector/direct-core and future menu/villager sends are covered.

Acknowledgement, stop/replacement, done, stuck, missing material, clarification
and refusal are templates. Refusals map known reason strings/codes to plain game
meanings; unknown reasons never echo model prose. Exact `How's it going?` and
`status` (including the known helper's comma address) are model-free. Other
status questions can use the recorded grounding classification, not model-authored
counts. Progress is confirmed placed/source-dug counts for the one-block skill,
not raw plan cursor (which includes movement and resets on a replan). A physically
completed action awaiting its receipt can account for one unit of lag. This is
not a claim about future haul/build/mine counters or independently changed worlds.

In strict-allowlist mode, how-to/open answers select from two approved Minecraft
sentences. Arbitrary prose is replaced with a fixed game redirect. This remains
mandatory for minors and the default for adults. Trusted hosts may opt adults into
blocklist-moderation, permitting safe free-form answers while enforcing length,
control-character stripping, contact/personal-info/unsafe-topic heuristics and
mandatory Paper moderation. Neither mode is a general semantic safety classifier;
see the [mode and host-policy contract](../reply-filter/README.md). The code applies
length, one-line and no-link checks to every template too. Late model answers are
invalidated on a new owner turn, policy change or body disappearance.

A correlated `moderation_dropped` bans the original text. At most one different
template follows, under current presence/class/length/setting gates; its own drop
cannot recurse. Duplicate/stale/misrouted receipts do nothing. Rewrites are not
resent. Work continues independently. Strict-mode output uses a finite vocabulary;
adult free-form output still passes the owner-wide durable drop/uncertain-send gate.

Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs npm --prefix minds test
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/replies/run.mjs

The offline eval generates 1,000 hostile answer proposals through the model port;
all yield nonempty safe redirects. Its independent tiny world applies effects
before releasing receipts. It also drops both the ack and its fallback and verifies
job completion. These are synthetic fixtures, not live-model accuracy.

With an isolated disposable reference server already started (driver and minds
npm dependencies installed; `eval "$(demo/server.sh env)"`):

    CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs

This uses actual owner chat, connector actions, visible owner replies, inventory,
and independent RCON/client block views. Four status samples occur between actual
world mutation and receipt release. A labelled injected ack-drop receipt tests the
one-follow-up rule while the physical job continues; it is not represented as a
real server drop. The positive fixture corpus passes through the actual reference
moderator unchanged. This narrow corpus is not #71's future full story/red-team
score, the host server staging evidence or production integration. Demo CI runs this test after
starting Paper. Without the explicit flag it reports skip, never evidence of pass.

The Paper proof exposed floored arrival evidence: a diagonal cell's lower corner
may be outside the radius even when the entity is inside it. The core now checks
that the integer evidence cell intersects the arrival sphere, still requiring a
successful `arrived` receipt and rejecting malformed or disjoint cells. Targets
and actual cell observations remain integer block coordinates.
