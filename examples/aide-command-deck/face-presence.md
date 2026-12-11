# Face presence & narrator

## Required invariants

`face-presence.mjs` is an I/O-free observation state machine, not a planner or
executor. Its output is `{mood,label,detail,milestoneText}`; labels are at most
48 UTF-16 units and never split surrogate pairs. Moods are `idle`, `listening`,
`thinking`, `revising`, `working`, `snag`, and `done`. Unknown actions never expose
raw tool names, arguments, private reasoning or task descriptions.

The embedding owns source authentication, selected-helper custody and observation
ordering. IntentReport is application-local FSF-3, not an ADR-0051 Work result.
`createFsfIntentProjection` feeds only reports accepted by its existing source,
mission, shape, sequence and terminal fences to the reducer, and includes
`presence` in its snapshot. Close clears it. Native launcher cutover is separate;
this feature does not start a native runtime or invent Factory tasks.

Connector dispatch attempts describe attempted activity, not success. Only
adapter evidence counts confirmed block placements. An action's success is not
a completed objective. Loop/IntentReport objective completion holds `done` for
three seconds, then a supplied `tick` settles to idle; polling cannot replay the
completion. A genuine new objective resets counts. Refusals enter `snag`, and
subsequent planning enters `revising`, not initial layout planning.

Milestones occur only at phase transitions, at most once per 1.5 seconds (final
completion may announce immediately). Per-block counter updates never append
chat. Milestones are local status chips, not assistant speech, model messages,
Minecraft chat or TTS. No world action, retry, credential or moderation authority
is added.

## Suggested embedding

    const face = createFacePresence({now: () => performance.now()});
    face.consume('intent.report', acceptedReport);
    face.consume('action.start', {id, op, args});
    face.consume('action.result', {id, op, source, status, changed});
    face.consume('loop.activity', {phase: 'thinking'});
    face.consume('tick');
    const presence = face.snapshot();

`voice` returns an ephemeral listening overlay; it does not replace the work
state. `objective {id}` resets counters for new task/job lifetimes. The optional
`createFaceObserver` compatibility edge normalizes task phases, selected-body
Connector results and controller jobs without importing any runtime. Confirmed
Stop retires previous observations; disconnect resets observation bookkeeping.

The Deck Sidecar retains current presence and emits `presence.update` when its
visible fields change. It retains only milestone-bearing presence events in its
bounded replay history. The launcher ticks once per second, including without
RCON, so completion settles within one refresh after its three-second hold.

The existing voice HUD keeps its turn-ID, admission, expiry and serialization
fences. Successful `hud.update` observations overlay listening on the pill while
voice is active, then restore the current work phase. Voice does not generate
milestone chips.

## HUD compatibility

Set `CRAFTMAX_HUD_MOODS=1` only with an adapter supporting
`helper hud <body> --mood <mood> <label>`. Default is the legacy plain label:
older adapters accept unknown flags as literal text, so runtime probing would
leak `--mood` into the bubble. Explicit command rejection falls back to plain
text and disables mood syntax for that HUD session. Body-language rendering and
bubble placement remain adapter-owned; this PR supplies the mood, not a new
animation engine. RCON and live pinned body/owner checks are unchanged.

## Verification

    node --test examples/aide-command-deck/test/face-presence.test.mjs
    node --test examples/aide-command-deck/test/*.test.mjs

The first suite is deterministic and sub-two-second on the development host.
The Deck suite covers safe DOM hydration, SSE updates, voice overlay restoration
and milestone-only chat. These are Node/DOM-fixture proofs, not a live Minecraft
visual or acoustic qualification.
