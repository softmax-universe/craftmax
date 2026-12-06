# Reply-filter story scope (Part of #71)

`story-map.json` is the machine-readable input inventory for the **downstream
actual Paper-rate leaf**, not its results. It covers every ID in
[`docs/stories.md`](../../docs/stories.md). All decisions have written reasons.
The contract remains [`T-EVAL-replies`](../../docs/tests.md) and
[reply-filter](../../docs/ideas/reply-filter.md); this inventory closes neither
universal dispatch nor the story moderator-rate acceptance criterion.

From the repository root (Node 22+, no packages/server/model required):

```sh
node evals/replies/story-map.mjs
node --test evals/replies/story-map.test.mjs
```

## Interpretation

- `measured-player-visible-text` means **selected for required measurement**,
  never “already measured.” There are 35 selected stories: 15 have executable
  story scripts and 20 remain deferred. Deferred jobs, shortage/help/refusal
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
invoked**. The 17 executable story scripts do not imply universal product
coverage or any completed measurements. No runner is invoked by this validator.

For each selected story, `profile` resolves to exact existing code paths, a
supporting executable command, current `partial`/`blocked` product readiness and
the command's limited evidence scope. `missingWork` identifies story-specific
semantics/integration still needed. Commands are diagnostics/fixtures, **not
assertions that those commands execute that complete story through the product**.
Direct move-block/haul/build/mine, small jobs, guard, team, program, owner replies
and owner-wide limits now have private reviewed product hosts. OWN02/03/04/06/12/14
and NBR02/03 have executable product scenarios with both-class clean transcripts;
OWN08/VIL01–04 retain their product paths. Typed setup is not universal natural-
language grounding. Build restock polling and exact shortage feedback remain missing. Pure reducers alone do not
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
