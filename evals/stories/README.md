# Story scripts (#65)

Run from the repository root on Node 22:

```sh
npm --prefix driver ci
npm --prefix evals ci
node evals/stories/run.mjs --check-coverage
# Build/start your own disposable Paper fixture, then:
eval "$(demo/server.sh env)"
node evals/stories/run.mjs
node evals/stories/run.mjs --id US-NBR-01
# Independent disposable baseline / claims-off / restored worlds (starts/stops its own servers):
node evals/stories/claims-mutation.mjs
```

Coverage is membership, not a product score: all 75 table IDs have one YAML
file; 21 are executable: US-SRV-07, US-NBR-01–03,
US-OWN-02/03/04/06/08/09/12/13/14/17/23, US-VIL-01–05 and US-GOL-03. The other 54 contain explicit
`manual:` deferrals pointing to their owning work items. Three also say
`needs: server`; output includes that reason. Never count skips as passes.
A selected manual story exits 2; a failed story or invalid input exits 1.
A whole catalog run prints every deferral and exits nonzero on executable failure.
`--check-coverage` never connects to Minecraft or reads adapter credentials.
Unknown flags, IDs, duplicate YAML keys, missing/orphan scripts, filename/ID
mismatches, unknown fields and malformed assertions fail closed.

Product job/instruction/follow/observation collectors use private AgentSession
controllers and mandatory owner custody, not raw helper fixture transport.
`--data-class minor|adult` selects authenticated class for each scenario.
Clean both-class transcripts and retained failed attempts live under
`docs/evidence/reply-filter/controller-prereq-a-*.json`; these are not full story
moderation rates or final-head release proof. OWN14 uses actual owner walking
over100 blocks, samples both vanilla and server positions within six blocks, and
crosses multiple four-second follow deadlines without teleporting.

US-SRV-07 checks a real hello version 9.9 refusal with unsupported_version and
close 4002. A PlayerOwner is connected before and after; independent RCON also
lists StoryOwner. It corroborates protocol/player isolation, not block protection.

US-NBR-01 uses a real helper claimed at the origin, moves it to x=7 inside the
claim, and probes dig/place at x=9 just outside it, otherwise within reach and
with valid support/hand. The wire must reject each with not_in_claim; the owner's
Mineflayer blocks/equipment and independent RCON must show the unchanged block
and hand. Both implemented block mutations are tested. Operator setup and queries
are fixed scaffolding; mutations use validated mc.dig/mc.place calls. This is an
adversarial scripted connector, not a claim that the future production mind's
clean-run policy or container protection has shipped.

Every asserted view prints JSONL with observed/expected values; partial transcripts
survive errors. Claims assertions collect all six views even when wire assertions
fail, so a mutant exposes the actual changes rather than stopping at a rejection
mismatch. Outgoing authenticated frames are never transcribed. No model/provider
is selected or called. `--mind script` is the default; `--mind real` refuses until
the recorded-reply mind integration lands (never select a live backend from ambient config).

## Menu capture (partial #74)

`node evals/stories/run.mjs --id US-OWN-08 --replay-tape NEW_PRIVATE_PATH`
opts into lossless recording at the actual pure menu reducer boundary, before
returned actions are dispatched. Keep the new file in a private local directory
outside Git/CI artifacts. On teardown (including failure/timeout), the result's
`replay` metadata carries a safely quoted offline command for the observed input
prefix only. A replayable prefix does not mean actions arrived or a story passed;
write failure stops dispatch and invalid/empty capture cannot pass. The four
villager stories also capture normalized inputs. US-SRV-07/US-NBR-01 have no mind:
their same flag records actual collector observations for separate offline
`script` assertion diagnostics, never fabricated reducer steps. `--replay-census`
names 21 executable hosts (eight supported, thirteen named unsupported) and 54 manual
deferrals without network access. Unsupported capture fails with the selected ID
and missing-binding reason before connection; ordinary execution is unchanged.
Manual, batch and coverage capture remain refused. See the
[full privacy, failure and replay contract](../replay/README.md). No world restore
is added; ordinary three-view logs are not mind tapes. All seven supported executable IDs have
owned real capture/offline proof; manual deferrals remain non-execution.

## Script format and fixture boundary

See `stories/US-SRV-07.yaml` and `stories/US-NBR-01.yaml`. Executable stories declare
`fixture`, `needs`, a bounded timeout and steps. All three views must be asserted.
Connection steps reuse the shared YAML owner runner, validated Connector and fixed
read-only `list` RCON query. The server expectation is an `includes` substring.
Claims steps use a fixed ordered dig/place probe with wire/owner/server expectations;
they accept no arbitrary shell/RCON commands. Scalars/arrays match exactly; mappings
match subsets. New fixtures require collectors and validation, not arbitrary YAML code.

Isolate ports and CRAFTMAX_STATE when another worker owns the defaults. The ordinary
runner closes only its own connections, never the Paper server. Run only on a
purpose-built test world: claims setup clears the test plot and spawns/dismisses a helper.

## Villager fixture (#61)

The menu and villager collectors use the shipped `AgentSession` private product
hosts, not fixture-only Connector text or the legacy send-callback villager
runtime. Select `--data-class minor|adult` (default minor) for these collectors.
Both classes use the same recorded/scripted model port; no provider is selected.
Menu pages retain exact job/label/slot/params; every title/label crosses mandatory
owner custody atomically. Adapter-owned Stop and fallback remain server text,
not fabricated product sends or moderated-send denominator samples.
The complete required-text/non-text/needs-the host server mapping and remaining work live in
[`evals/replies/STORY-MAP.md`](../replies/STORY-MAP.md). Product story execution
still is not full-story moderator-rate aggregation or #71 acceptance.

`--id US-VIL-01` (also 02–04) runs the `paper-villager` fixture with actual
click packets, the recorded model port, private client observations and RCON
NPC checks. The minor-adversary story injects a hostile scripted reply; the
slow story actually awaits a 4 s recording and also checks disconnected fallback.
The fixture has fixed collectors and complete scalar expectations for all three
views, not arbitrary YAML commands. Main/scheduled demo runs the entire catalog
(one summary; deferrals are skipped, not passes). The status importer accepts
the real `paper-stories-and-soak` job. Local/PR passes do not rewrite the
historical main snapshot. The invented town is not the server operator lore/quest logic.

## Claims-off mutation proof

`claims-mutation.mjs` builds the original jar, copies adapter/spec sources into a
temporary directory, removes exactly the block claim gate from copied BlockWorld.java,
and builds a separate jar. No tracked adapter source changes or production bypass
flags exist. It starts three fresh isolated Paper worlds on free loopback ports. Historical
proof below predates the four incoming villager stories; the comparison checks
the full current catalog dynamically, not hard-coded counts:

- Baseline: 75 stories, 2 passed, 0 failed, 73 skipped.
- Claims off: 75 stories, 1 passed, only US-NBR-01 failed, 73 skipped. Dig reports
  done/broken and place done/placed; client and RCON see the changed block/hand.
  All six assertions fail. The unrelated version-refusal story remains green.
- Restored original jar: 75 stories, 2 passed, 0 failed, 73 skipped.

The harness rejects incomplete/duplicate results, unexpected failures, missing views,
vacuous mutant failures and failed recovery. It always stops its own server; if stop
fails it retains the state path for recovery. It never stops a preexisting server.
Demo CI runs the complete normal catalog and this mutation proof separately.
Skipped future neighbour stories are not counted as protected or mutation-detected.

## Main-derived status

Refresh with `node evals/stories/status.mjs` under GitHub read credentials. It selects
the latest completed demo push on main and validates actual story results/summary.
The table cites the full main SHA and run URL; main-status.json retains only provenance
and statuses, never player transcripts. Missing executable results are `not run`;
manual/server deferrals never pass. An incomplete main run cannot replace the table.
The committed snapshot is historical, not a claim that later main runs auto-commit docs.
After the server-story rename, its old-ID pass is not relabelled as a new-ID run:
`US-SRV-07` stays `not run` until refreshed from main with the renamed catalog.
The importer deliberately rejects unknown historical IDs rather than guessing aliases.

Replace remaining deferrals as their owning skills/adapter features land; all future
model-driven fixtures must use the shipped recorded-reply model port.
