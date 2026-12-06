# Shared outgoing-line filter (partial #71)

`filterLine(text, policy, banned, purpose)` is a synchronous pure function. It
returns `{text, decision, rule}`; `text: null` means suppress. This first slice is
wired into `minds/replies/`, not every outgoing path in the repository. It does
not replace the reference or the host server moderator and does not bypass their decisions.

Policy and state

- `rules.json` contains reviewed templates, approved exact prose, the bounded
  one-block progress grammar, per-class diagnostic patterns and the fallback.
  The imported data is deeply frozen. No world/model-supplied rule configuration.
- `policy.data_class` and `policy.reply_chars` come from the authenticated host.
  Unknown classes, malformed limits or unknown modes fail closed. Mode is a
  trusted host setting, never a field in model output or wire action arguments.
- In strict mode, `purpose: 'answer'` permits only the two existing how-to/redirect sentences.
  Models cannot select acknowledgement, completion, refusal or progress templates.
  The default `template` purpose is for trusted reducer-generated text only.
- The caller supplies a persistent per-owner list of actual dropped text. The
  gate checks NFKC/case-equivalent repeats and suppresses them, without eviction
  or retries. The pure wrapper retains its per-helper ledger. The optional durable
  host gate below adds owner-wide custody to its dispatch path; raw callers and
  production routing are not automatically covered.
- A failure returns the fixed fallback only if that fallback independently passes
  every rule, current length limit and drop ledger. Tiny limits or a dropped
  fallback produce silence, not truncation. The original text is never emitted.
- Length uses JS UTF-16 units (conservative for supplementary characters). NFKC
  is used to detect contacts/control characters, not to silently rewrite approved
  prose in strict mode. Noncanonical or arbitrary prose is redirected in that mode, even if no regex matches.
  The closed vocabulary is the semantic safety mechanism, not a classifier.

## Safety modes

`rules.json.mode` is the reviewed server-wide default, initially
`"strict-allowlist"`. The authenticated host can override it with `policy.mode`:

    const policy = {
      data_class: 'adult', mode: 'blocklist-moderation',
      owner_online: true, reply_allowed: true,
      reply_chars: hello.limits.reply_chars
    };

Pass this policy in the existing `reply.context` reducer event and in the
`textSafety.context(body)` host callback / `OwnerTextGate` context. Connector
negotiated hello limits still override supplied limits. Configure every filtering
layer consistently: a strict upstream reducer cannot be undone by a permissive
last-hop gate. Editing the reviewed default is another server-wide option; no new
environment variable, action parameter, or unauthenticated server class is added.
Adult opt-in requires a host callback that supplies the CURRENT authoritative
class and fences class changes before admission, not merely the last observed
chat/click/body class. The event-only demo `TextAuthority` (CLI/MCP/examples)
explicitly pins strict mode for both classes: Paper can silently reclassify a
player, so changing `rules.mode` alone cannot safely enable those demo paths.
Use a host with current-class custody for adult opt-in; this card adds no such
production integration or class-freshness protocol.

- `strict-allowlist`: the existing closed answer/template/menu/villager
  vocabularies. This is the default for both classes, and is ALWAYS the effective
  mode for `minor`, even if the configured mode is `blocklist-moderation`.
- `blocklist-moderation`: adult-only opt-in for safe free-form `mc.reply` and
  `villager.say` prose, and custom menu titles/labels for existing known jobs.
  The owner-how-to model prompt requests a brief Minecraft answer instead of
  selecting one of two sentences. The reply is still checked, not trusted.
  Exact reserved acknowledgement/completion/progress templates still require
  trusted `template` purpose; model answers, villager prose and menu titles/labels
  cannot select them. A reserved menu field suppresses the whole menu.
  Labels are not semantically certified against the selected job in this mode;
  the trusted menu producer owns that correspondence. Job IDs, params, slots,
  icons, capability checks and the adapter-owned Stop slot are not rewritten.

Adult mode removes Cc/Cf control/format characters and CR/LF/Unicode line
separators BEFORE checking the NFKC-normalized blocklist. It does not insert
spaces: `oak\n planks` becomes `oak planks`; split blocked words/links are
rejoined and caught. Both original and sanitized lengths must fit the current
UTF-16 limit; there is no truncation. Empty/whitespace-only output fails closed.
Links/email/@handles, phone numbers, contact services/Discord discriminators,
personal-information prompts and unsafe-topic patterns still cause replacement
by the independently checked fallback (or silence). Unsafe menus are withheld
atomically, never relabeled or partially displayed. Sanitized titles/labels are
the exact fields reserved in the ledger and sent to the server.

The blocklist is a deterministic heuristic, NOT a complete safety or semantic
classifier. Adult opt-in intentionally gives up the closed-vocabulary guarantee;
it is unsuitable for minors and does not certify arbitrary prose as safe. ALL
emitted output still requires Paper/server-side moderation. Its actual
`moderation_dropped` receipts permanently fence the emitted text, including
sanitized/Unicode-equivalent retries. Presence, permission, clicked-player
binding, atomic menu reservations and uncertain-send custody apply in both modes.
Free-form adult output also means the permanent drop ledger is no longer bounded
by a finite vocabulary: provision/monitor private local disk; I/O failure remains
fail-closed, with no eviction or retry bypass.

Integration

The owner-reply wrapper applies the gate to templates, model answers and its one
moderation follow-up, after existing presence/permission/pending-capacity checks.
`memory.filterCounts[rule]` counts attempted gated lines, including `allowed` and
suppressed repeats. Keys are fixed rule IDs; counters contain no text or player
identity. Older v1 checkpoints lazily acquire counters. Pending receipts record
the actual filtered text, so a moderator drop bans what was sent, not the proposal.

Verification

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/reply-filter.test.js minds/test/replies.test.js
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/replies/run.mjs

These prove this boundary with authored recordings/scripted hostile replies,
not a live model or the full #71 red-team/story score. No provider is selected.
Full send-site enumeration/enforcement (including raw connector APIs, direct
core/program/haul/limits callers, examples/MCP and future menu/villager dispatch),
universal use of the owner custody gate, and real reference-moderator story rates
remain open in the linked implementation spec. Deliberately malicious conformance tests
must remain able to exercise the server moderator; do not silently filter those
probes and then claim server safety coverage.

## Durable owner dispatch seam (second partial slice)

`OwnerReplyGate` from `owner.js` is host I/O, not part of the pure reducer.
Create it with an existing host-owned parent and a private local state directory:

    const gate = new OwnerReplyGate(stateDirectory, authenticatedOwnerId);
    const out = await gate.send(action, body => trustedCurrentContext(body), async a => {
      const response = await connector.act(a.kind, a.body, a.payload, {id:a.correlation_id});
      if (!response.result) throw new Error('protocol refusal: delivery uncertain');
      return {kind:'mc.result', body:a.body, correlation_id:a.correlation_id, payload:response.result};
    }, {purpose:'template'});
    if (out.sent) enqueueMindEvent(out.receipt);

This seam accepts only `mc.reply`, not arbitrary frames, menus or villager text.
It is used by the existing narrow reply Paper fixture, not installed as a
universal connector interceptor. The remaining acceptance boxes stay open.

- Context must be a synchronous host lookup returning
  `{owner, available, policy}`. The owner must match this gate's exact authenticated
  owner ID. Supply current class/hello limits/presence/permission in `policy`, never
  action/model-supplied values. Recheck happens after queue admission, not enqueue.
- All helpers for an owner use the same local state root and owner ID, including
  after restart. Do not use per-helper roots or a disposable root in a real host.
  The example Paper fixture uses a temporary root because it is disposable.
- Default purpose is `answer`; only trusted reducer templates may opt into
  `template`. The action is copied at enqueue and only its normalized envelope
  plus filtered text reaches `deliver`. There is no automatic retry/follow-up;
  the existing reply reducer alone controls its one follow-up.
- Every send first fsyncs an exclusive pending reservation. Matching validated
  receipts record `moderation_dropped` durably before being returned to the mind.
  A shown/rejected/failed/cancelled/timed-out terminal result releases pending.
  Throws, process death and malformed/misrouted receipts retain the pending fence.
  On restart, both permanent drops and uncertain pending text suppress emission;
  no timeout, FIFO eviction, or silent recovery forgets them. An uncertain send
  may therefore suppress a safe sentence indefinitely; reconciliation/production
  routing is not implemented. Do not delete a fence just to make a retry pass.
- Serialization within one instance orders helper sends; exclusive local-file
  reservations also prevent concurrent equal-text sends across instances/processes.
  Different lines are independent. This requires a local filesystem with atomic
  exclusive create and fsync semantics, not shared remote/object-store state.
- State contains empty 0600 files named by normalized-text SHA256 under an
  owner-hash 0700 directory. Roots must also be 0700; symlink/non-file/corrupt state
  fails closed. No plaintext text, prompts, player IDs or credentials are saved.
  Hashes of a finite template dictionary are guessable, not anonymization. Treat
  the directory as private safety state. No records are evicted; strict-mode
  vocabulary bounds do not apply to adult free-form output. Disk/I/O failure aborts,
  never dispatches without durable reservation. `counts` are process-local
  fixed-rule metrics only, not durable receipts or player/text labels.
- The caller must use durably unique correlation IDs and a bounded `deliver`
  deadline. Never reuse an ID for different payloads or feed an unauthenticated
  cached receipt into this seam. The gate does not replace request-ID custody.
- This is an additional last-hop guard, not a replacement for reducer checkpoint
  persistence, adapter authentication/schema validation, owner-shard scheduling,
  or the host server moderation. Never trust receipt evidence prose as an outgoing proposal.

Verification:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/owner-reply-gate.test.js

Eleven tests include two helpers, isolated owners, Unicode-equivalent repeats,
separate instances, a new process and real SIGKILL during delivery/after drop,
malformed receipts, mutable queued input, fallback drops and fail-closed I/O.
## Multi-surface host seam (fourth partial slice)

`OwnerTextGate` (same module/root/owner as `OwnerReplyGate`) additionally accepts
`menu.open` and `villager.say`. It is OPTIONAL host integration, not an installed
Connector/raw-frame/CLI/MCP interceptor. The universal-send and story-rate boxes
remain open. Existing hostile conformance probes still reach the server unchanged.

All visible fields pass the same `filterLine`. In strict mode, frozen surface-specific data applies:
- Menus allow `Helper jobs` and exact job/label pairs in `rules.surfaces`. Every
  title/label must pass current class/length/drop gates. Unknown/mismatched labels,
  duplicate/reserved slots and extra visible fields suppress the WHOLE menu. No
  relabeling a selectable job, no item removal and no change to job/params/slots.
  Non-visible params/icons still require normal wire schema validation.
- Strict villagers allow only `Welcome to the village.`; arbitrary/hostile
  prose becomes that independently checked role-only fallback, never a claim/job
  redirect or completion assertion. Pack prose is NOT automatically approved;
  a future pack-to-host integration needs reviewed vocabulary/semantic checks.
  Context adds `{villager,click}` from the CURRENT authenticated clicked event.
  Action body/villager, player/owner and click must match; missing/stale context
  suppresses. A per-click gate must use that clicked player's owner root, not the
  allay owner or a per-villager ledger. The adapter still owns single-use click
  windows, final moderation and its own scripted fallback.

Multi-field custody de-duplicates equal lines, reserves every unique line before
the effect and withholds the entire display on contention. Reservations acquired
by an aborted pre-effect attempt are released without touching a competing writer's
fence. Process death/I/O errors/malformed receipts retain uncertainty. An aggregate
menu moderation drop bans ALL fields (the receipt cannot identify the offending
field). All surfaces share the same owner ledger, including across processes.

`deliver` must dispatch immediately after admission, not enqueue behind another
unrechecked pacing queue. Apply the gate inside admission or use direct bounded
transport dispatch. The Paper surface fixture uses `pace:false` for this reason.
The host must supply fresh authenticated presence/class/permission/context and
unique IDs; receipt evidence is never proposed output.

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/owner-text-gate.test.js
    CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs

Nine new unit tests include multi-field SIGKILL, exact post-projection reservation
race injection, restart/drop custody and both-class context/semantic controls.
The additional real Paper test has two successful menu actions (four fields),
two withheld unsafe menus and two villager actions across minor/adult classes,
with client-visible fields and actual shown receipts checked. This is narrow
surface integration, NOT the full story set or production dispatch clearance.
