# Reply-filter story scope (Part of #71)

`story-map.json` is the machine-readable input inventory for the **downstream
actual Paper-rate leaf**, not its results. It covers every ID in
[`docs/stories.md`](../../docs/stories.md). All decisions have written reasons.
The contract remains [`T-EVAL-replies`](../../docs/tests.md) and
[reply-filter](../../docs/ideas/reply-filter.md); this inventory closes neither
universal dispatch nor the story moderator-rate acceptance criterion.

From the repository root (Node 22+; inventory requires no packages/server/model).
Execution additionally requires installed dependencies and a configured owned Paper fixture:

```sh
node evals/replies/story-map.mjs --inventory # schema/inventory only, exit 0
node evals/replies/story-map.mjs             # full-readiness gate, currently exit 1
node evals/replies/story-map.mjs --run-ready # actual ready-ID diagnostics, still exit 1
node --test evals/replies/story-map.test.mjs evals/replies/story-readiness.test.mjs
```

## Interpretation

- `measured-player-visible-text` means **selected for required measurement**,
  never “already measured.” There are 35 selected stories: 19 have executable
  story scripts (including legacy away), but only 18 have product-path scripts.
  Seventeen remain product-deferred, including executable legacy US-OWN-17. Deferred jobs, shortage/help/refusal
  lines, minor redirects, forbidden bystander delivery, menus, villager answers,
  and golem reports stay in scope. Selection is not limited to stories that name
  `T-EVAL-replies` in their Tests column.
- `non-text` has 37 entries, each with a story-specific reason. These are
  physical/protocol/operator/developer acceptance properties, not exemptions for
  their underlying libraries to send unfiltered text. Where the same physical
  job has feedback elsewhere, the reason names that retained scope. No separate
  product text producer is applicable for these entries (`profile: null`).
- `needs-host-server` has 3 entries: `US-MOD-04`, `US-MOD-05`, `US-SRV-01`. **MOD-04 is one
  of the three** `needs: server` stories, not an additional fourth story. MOD-04
  explicitly retains all three outgoing text surfaces; the other two require
  operator staging for non-text properties. Reference fixtures cannot settle
  these stories or substitute for operator configuration/moderation authority.

`storyExecutable` and `storyNeeds` are checked against the actual
`stories/<id>.yaml`, not stale generated pass/fail columns. `storyCommand` names
that exact existing runner entry; **a manual entry remains a deferral when
invoked**. The 21 executable story scripts do not imply universal product
coverage or any completed measurements. `--inventory` invokes no runner; the
default command is now a fail-closed readiness gate, not an inventory success.

For each selected story, `profile` resolves to exact existing code paths, a
supporting executable command, current `partial`/`blocked` product readiness and
the command's limited evidence scope. `missingWork` identifies story-specific
semantics/integration still needed. Commands are diagnostics/fixtures, **not
assertions that those commands execute that complete story through the product**.
Direct move-block/haul/build/mine, small jobs, guard, team, program, owner replies
and owner-wide limits now have private reviewed product hosts. OWN02/03/04/06/12/14
and NBR02/03 have executable product scenarios with both-class clean transcripts;
OWN08/VIL01–04 retain their product paths. Typed setup is not universal natural-
language grounding. OWN13 now owns restock polling and exact shortage feedback;
OWN23 checks confirmed cancellation/switch and VIL05 checks clicker-only speech.
Pure reducers alone do not
make complete stories ready. Server-owned resting/name-tag/fallback text is retained as
`server-text`, without pretending Softmax can filter or moderate server output.

## Fresh public-repository acceptance

`../../docs/evidence/reply-filter/controller-prereq-a-public-stories.json` retains
fresh command output for all 26 prerequisite-A IDs under both classes: 28 passing
invocations (14 IDs, zero skipped in each) and 24 explicit manual deferrals
(12 IDs, exit 2). The nine newly executable IDs and five existing product stories
are unchanged from the imported map; no deferral was promoted by this refresh.
See `../../docs/evidence/reply-filter/controller-prereq-a-remaining.md` for exact
remaining semantics. This is readiness evidence, not moderator-rate measurement.

## Lifecycle prerequisite B (partial)

OWN13, OWN23 and VIL05 execute through shipped product controllers and mandatory
owner custody for both classes. See
`../../docs/evidence/reply-filter/lifecycle-prereq-b-stories.json` and
`../../docs/evidence/reply-filter/lifecycle-prereq-b-remaining.md`.
OWN13 checks exact missing block/count, autonomous source reinspection, no new
instruction, real completion and item/world conservation. OWN23 checks real
owner-chat mid-flight replacement, confirmed Stop/cancel receipts and no old-plan
placement. VIL05 checks a no-click wire window, a positive clicker-only answer and
nearby silence, joined with real shown receipts and adapter audit.

OWN17's existing runner passes its reference callback fixture but remains a
product-host deferral; executable membership is NOT product readiness. OWN18
recovery and OWN20 give remain manual. All twelve explicit A carryovers remain
deferred. This prerequisite does not establish full readiness or release the
measurement leaf; the next gate must inspect missingWork as well as membership.

## Golem prerequisite C and full-readiness gate (partial)

Schema v2 separates `storyExecutable` (runner membership) from explicit
`productReadiness.status` and reasoned `blockers`. Non-text and needs-host-server
entries have null product readiness. `missingWork` still retains downstream
measurement work and must not be mistaken for completed moderator evidence.

The default CLI fails before acquiring Paper if any selected product deferral
remains. Once none remain, it serially executes every selected ID through the
public story CLI, under BOTH minor and adult classes. Every invocation needs
exit 0, one matching passed result, ordered successful wire/owner/server views
and a 1 passed / 0 failed / 0 skipped summary. Missing/duplicate class results,
timeouts, malformed output and false view matches fail. `--run-ready` executes
the ready subset for diagnostics; it cannot make the full gate pass while any
selected ID remains deferred. These cheap gate regressions run in `npm --prefix
evals test`; no heavy Paper suite was added to PR triggers.

US-GOL-03 now uses the shipped private GuardMindHost via AgentSession, not the
legacy fixture dispatcher. Actual vanilla visitor movement exercises two visits,
inside-state changes without repeated reports, observed exit and re-entry. Both
classes require the exact private report at owner client, wire result and adapter
audit, with visitor silence, unchanged health/pose/inventory and 2048 unchanged
claim cells. States are change-driven: move the visitor within the claim to test
fresh observations rather than waiting for nonexistent stationary heartbeats.

US-GOL-01 remains deferred: the bounded basement/owner/mesh reducers and legacy
Paper exams do not supply a generation-bound product lifecycle through mandatory
owner custody. US-GOL-02 remains deferred: private TeamMindHost's aggregate text
is not a complete walking hut plus paired allay-baseline timing/conservation
story. Neither is substituted with generic replies or a smaller physical job.
See `../../docs/evidence/reply-filter/golem-prereq-c-stories.json` for actual
per-ID/class invocation results and `golem-prereq-c-remaining.md` for all exact
remaining IDs. Full readiness is RED; the measurement leaf must not be released.

## Downstream evidence requirements

Every entry has `measurementStatus: "not-run"`; this schema deliberately rejects
passes, rates and other result fields. Keep actual measurements in a separate
artifact keyed by story ID, class and variant, with executable revision/path,
receiver wire bytes, matched real moderator receipts, owner-client observation
and server/world evidence. Both classes need coverage where applicable; do not
relabel adult/minor differences as exclusions. Keep raw send denominators,
drops and rewrites separate, and distinguish whole menu actions from title/label
fields. A zero-send privacy case has no invented positive denominator.

Synthetic shown/drop receipts, the injected moderation-drop branch in the narrow
Paper reply fixture, suppressed unsupported jobs, missing required redirects,
manual deferrals and the host server staging gaps are **not successful moderator samples**.
Report them separately and keep completion open. Adapter-owned name tags and
scripted fallbacks need their own observations, not additions to Softmax's
moderated-send denominator. A generic redirect must not replace required
progress, shortage, clarification, reason-specific refusal, hint or completion
meaning merely to obtain an unchanged moderator receipt.

The validator fails on missing/duplicate/unknown IDs, executable/needs drift,
missing reasons or work, invented paths/commands/readiness, unknown fields, and
attempts to convert staging/deferred entries into passes. Tests also pin the
reviewed text scope so a convenient deferral cannot silently shrink coverage.
No provider, live inference, adapter or moderation policy is changed here.
