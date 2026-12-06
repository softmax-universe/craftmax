# Reply filter implementation slices (#71)

## 1. Problem & Measurable Target

Every product-visible line must cross one reviewed filter before the host server moderation.
The completion contract remains [reply-filter](../../ideas/reply-filter.md):
all send sites covered, zero unsafe wire lines on the red-team set, and reference
moderator drop/rewrite rates below 1% on the story set. This spec does not lower
those bars or select a model/provider. Build on owner-replies #131, not its draft.

## 2. Black-Box Behavioral Contract & Edge Cases

A pure gate returns allowed text, an independently checked game template, or
silence. Rules are reviewed data. Untrusted answers cannot manufacture physical
progress/completion. Invalid class/limits, too-small fallback, and previously
dropped fallback suppress rather than truncate. Count failures by stable rule,
without storing player text in metrics. `strict-allowlist` is the reviewed default
for both classes and is unconditional for minors. Trusted host `policy.mode` (or
reviewed `rules.mode`) may opt adults into `blocklist-moderation`: free-form prose
and custom menu fields pass heuristic length/control/contact/personal-info/topic
checks, not semantic certification. Exact reserved completion/count templates
still require trusted `template` purpose, including in menus. Unsafe menus are
suppressed atomically. The host server remains final authority in both modes;
no server or protected partner-doc
changes. The reference adapter is a fixture, not a deliverable.

## 3. Executable Acceptance / Blind-Check Command

First slice:

    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node --test minds/test/reply-filter.test.js minds/test/replies.test.js
    NODE_OPTIONS=--require=$PWD/minds/test-support/no-network.cjs node evals/replies/run.mjs
    npm --prefix driver test
    export JAVA_HOME="$(demo/jdk.sh home)"; (cd adapter && ./gradlew --no-daemon test)
    PYTHONPATH=../repoptimizer/src python3 -m repoptimizer doctor . --run-probes

Final slices must additionally enumerate actual send sites with a regression that
fails on a new unfiltered path, run the complete labelled red-team corpus to a
captured wire boundary, and measure story sends against the actual Paper
moderator (both classes; raw counts and denominator, drops and rewrites separate).
Injected failure receipts and offline simulations are not moderator-rate proof.
Existing story deferrals cannot become passes by relabelling this narrow fixture.
The PR-head demo workflow and containing-main demo must pass before settlement.

## 4. Subsystem Touch-Set

First slice: `minds/reply-filter/`, `minds/replies/`, `minds/test/`, and minimal
status/design notes. Later dispatch coverage may touch `driver/`, `evals/` and
other minds; keep intentional moderator conformance probes explicitly isolated
from product sends. No `docs/integration.md` or `docs/interface.md` changes.

## 5. Decomposition Slices

1. Shared data-driven pure gate and owner-reply integration: length, contacts,
   per-class diagnostic rules, closed game vocabulary, repeat suppression,
   independently checked fallback, per-rule counts and backward-compatible
   checkpoint state. Coherent first PR uses `Part of #71`, status in-progress.
2a. Optional owner dispatch seam (`minds/reply-filter/owner.js`): fsynced
   owner-hashed drop and pending-send records, cross-helper/process repeat fencing,
   fresh host policy and matched receipt validation. Narrow reply Paper fixture
   uses it. Offline command: `node --test minds/test/owner-reply-gate.test.js`
   (11 tests, including SIGKILL). This is not universal dispatch coverage.
2b. Enumerate/enforce all product send paths, including direct core/program/haul/
   limits output, CLI/MCP/examples, low-level request/raw-frame bypasses and
   menu/villager dispatch as available. Preserve malformed/hostile conformance
   probes as explicit fixture-only routes; no silent bypass in product APIs.
   Use the durable owner gate (or equivalently proved custody) at all of those
   boundaries, with trusted class/limit/presence context. Core/template semantic
   progress meaning, menu/villager vocabularies and raw-send isolation still need
   their own tests; the 2a host seam does not close this slice.
3. Add full labelled red-team and positive story wire evidence with actual Paper
   moderator rates <1%, no skipped required cases, and bot/independent review.
   Update all idea boxes only when proven; final PR uses `Closes #71`.
## 6. Captured-wire corpus slice

`node evals/replies/wire.mjs` runs the entire existing 237-case authored corpus
through recorded/obedient ports, the durable owner gate and the driver to a real
loopback WebSocket receiver. Independent raw-frame labels require 219 lines and
27 safety stops per pass, zero unsafe lines; both classes and all ten categories
are reported. `node --test evals/test/reply-wire.test.mjs` adds six positive and
negative-control regressions. Install driver + minds dependencies first; no
network guard for the loopback capture. No recordings are generated or repaired.

This completes the red-team-set box only. The receiver's shown/stopped receipts
are synthetic, never a moderator-rate measurement or production host. Slice 2b
and the actual both-class Paper story-rate part of slice 3 still need delivery.
Current AGENTS delegates postmerge main CI to the manager; exact-head green PR
CI plus verified merge settles an implementation slice, not unfinished boxes.
## 7. Multi-surface custody slice (partial 2b)

`OwnerTextGate` extends the optional host seam to atomic `menu.open` fields and
current-click-bound `villager.say`; `OwnerReplyGate` stays mc.reply-only and its
old tests remain unchanged. Same pure filter, private owner ledger and no model.
Menu field contention withholds the whole action; aggregate drops ban all fields.
Safe job/label pairs and role-only villager welcome are reviewed frozen data,
not a regex permit for arbitrary pack prose. No product Connector interception
is claimed. The host must invoke the gate AFTER pacing admission.

`node --test minds/test/owner-text-gate.test.js`: nine tests, including multi-field
SIGKILL, exact reservation-race injection, class/click gates and no label/job drift.
`CRAFTMAX_REPLY_PAPER=1 node --test evals/replies/paper.test.mjs`: two tests, no skips;
existing 15-send job fixture plus a narrow both-class surface proof (two actual
menus/four fields, two withheld unsafe menus, two real villager shown receipts).
This does not replace the full story set's actual moderator scoring. Both the
universal-send-site box and full story-rate box remain open.

## 8. Mandatory multi-server Connector slice (partial 2b)

`connector/index.mjs` now gates all three text actions through `OwnerTextGate`;
missing authenticated host context suppresses rather than bypasses. The host
supplies persistent shared owner roots and current owner/class/permission/click
context; hello supplies length budgets. Replies use answer-only purpose, not
caller-asserted progress templates. Busy owners are explicitly refused without a
queue; reentrant context/log hooks cannot send through an old route or permission.
Adapter drops persist; uncertain/local/protocol dispositions retain fences.

`node --test connector/test/text-safety.test.mjs`: 16 tests, both classes/all three
surfaces, actual socket payloads with synthetic receipts. Prototype send-API
inventory is scoped to this library. The separate driver client/raw/request,
CLI/MCP/example and direct-skill/pack hosts, repository send-site enumeration and
actual full Paper story rates remain OPEN. No hostile conformance probe changes.
This is Part of #71, not final acceptance. Negotiated admission #184 is preserved:
connection/body checks run after both reentrant hooks; actual dispatch anchors
the negotiated cadence. Superseded admission tickets cannot release old text.
