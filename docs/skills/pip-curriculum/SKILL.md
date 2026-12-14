---
name: pip-curriculum
description: Run Pip's progressive L0-L7 live sparring ladder on an owned Fabric 26.4 and native Coglet Flightdeck.
---

# Pip curriculum

Required invariant: run only against a disposable, operator-owned Fabric 26.4
world. Requests enter native Flightdeck chat; the harness never supplies scripted
helper decisions or injects fabricated world observations. RCON moves the owner,
aims their gaze and deliberately damages explicitly configured wall/window/roof cells.
It does not construct benchmark builds for Pip.

## Offline inventory and tests

From the CraftMax root (Node 22+, no dependencies, ports or credentials required):

    node scripts/pip-curriculum/run.mjs --dry-run
    node scripts/pip-curriculum/run.mjs --dry-run --level L3 --episode repair
    node --test scripts/pip-curriculum/test/*.test.mjs

The plan includes all 51 catalog IDs/prompts from evals/build-quality/catalog/,
not copied blueprints or invented live results. --suite standard (default) retains
exactly the original 19 L0-L5 episodes. --suite quick selects come-here, dance
and park-bench. --suite full-10x runs L0-L7, covering all 51 catalog builds plus
coordination episodes; the campaign name is not a claim of 10x measured coverage.
--level L0..L7 selects one level, overriding suite membership; --episode selects
an ID (within --level when supplied), also overriding suite membership. Invalid
suite values still fail. The runner stops at the first failed episode.

    node scripts/pip-curriculum/run.mjs --dry-run --suite full-10x
    node scripts/pip-curriculum/run.mjs --dry-run --level L6

## Live setup

Suggested mechanism: follow demo/fabric-server.md and scripts/demo-coglet.sh
--help to build/start an isolated creative Fabric 26.4 + native Deck. Keep the
server/Deck running separately; this runner attaches, does not install Minecraft,
accept an EULA, start inference, or stop somebody else's server. Install driver
and connector dependencies with npm ci. Set CRAFTMAX_PLAYER to the offline owner
name, evaluate the owned fixture's env locally (never log its credential output),
and set the Deck's CRAFTMAX_OWNER to that same player's wire identity.

For unattended mode do not log in a second client with that owner's name. The
runner joins a real Mineflayer owner via MC_PORT (the pinned ViaProxy bridge),
using the repository's Fabric tick framing. Arrange the fixture's normal
scripts/demo-coglet-setup.mjs --join bootstrap for that owner before running; Pip
must be selected and idle. Spawn an owned helper named Dot for follow-dot.

For --watch, log into Minecraft 26.4 directly at FABRIC_MC_PORT as the configured
owner first, open Flightdeck alongside it, and let the runner control that
owner's pose over RCON. It does not open a competing headless login. Do not steer
or change helper selection manually during an episode.

Create a private local module, outside Git, e.g. /absolute/private/curriculum.mjs:

    export default {
      ownedFixture: true,
      // A loaded, visible specific block, within the owner's native gaze reach.
      gaze: {x: 4, y: 64, z: 4},
      // Choose an actual completed house wall/roof cell, not terrain or air.
      sabotage: {pos: {x: 4, y: 66, z: 4}, block: 'minecraft:stone_bricks'},
    };

    node scripts/pip-curriculum/run.mjs --level L0 --config /absolute/private/curriculum.mjs --output /absolute/private/l0
    node scripts/pip-curriculum/run.mjs --watch --level L1 --config /absolute/private/curriculum.mjs --output /absolute/private/l1
    node scripts/pip-curriculum/run.mjs --level L3 --episode repair --config /absolute/private/curriculum.mjs --output /absolute/private/repair

Use separate, clear build pads for sequential objects to avoid overlapping builds
and blocked sightlines. gaze also accepts an episode-ID map with optional default:

    gaze: {
      'park-bench': {x: 4, y: 64, z: 4},
      'stone-fountain': {x: 34, y: 64, z: 4},
      'christmas-tree': {x: 64, y: 64, z: 4},
      default: {x: 94, y: 64, z: 4},
    }

Alternatively use a synchronous (episode) => point function. Every selected gaze
episode must resolve to an integer block. The harness moves owners outside the
2..10-block horizontal range to (x-4, y+1, z) before facing; keep that vantage
clear and supported. Upward follow teleports tolerate gravity, then require Pip
to converge within four blocks of the observed owner, not the airborne target.

--origin defaults to http://127.0.0.1:25800. Only loopback HTTP origins are accepted.
--timeout is the observation budget in seconds (default 180, range 1..3600).
Use new output directories per attempt; existing events.jsonl is never overwritten.
Keep worlds, credentials and transcripts private. Headless owner/RCON resources
are closed on failure; admitted work receives Stop on exit. An unconfirmed Stop
is a failure requiring inspection, never an automatic action retry.

## Advanced L3 interrupts and live gates

L3 also selects follow-to-build, multi-steer, stop-and-pivot, multi-sabotage,
gaze-shift, ambiguous-stop-conditional and ambiguous-stop-negated. Run an ID alone
with --episode to isolate failures. The conditional trailing “stop” episode is
intentionally treated as an ambiguous continuation, not the unambiguous “Stop”
control used by stop-and-pivot.

Required config for these episodes:
- gazeShift: integer block at least 8 horizontal blocks from the initial gaze.
  player.gaze moves the owner when outside native gaze reach and waits for the
  adapter looking_at snapshot before redirecting. Keep both pads loaded/clear.
- multiSabotage: exactly three distinct {role, pos, block} entries in wall, window and
  roof order (role must be wall, window, roof respectively). The hook first builds, waits for completion, verifies these cells,
  breaks all three and independently checks all three after the repair request.
  Coordinate/material mismatches fail rather than silently choosing new targets.
- verifySteer({text, ops, overview, ctx}): async independent fixture verifier.
  Return exactly true only when subsequent ops/world scans corroborate that
  specific ceiling-height, dark-oak roof or front-balcony change. Admission or
  arbitrary new block placement is not semantic proof. Missing verifier refuses.
- verifyPivot({ops, outcome, ctx}): return exactly true only when all post-pivot
  ops belong to the stone bridge and no old cottage work remains. Wire-ID checks
  alone cannot recognize an old goal issuing fresh IDs. Missing verifier refuses.

Stop halt budget is 2500ms including chat admission; follow cancellation budget
is 5000ms and requires the original follow terminal row, not a concurrent build.
Any later follow dispatch fails through build settlement. Live runs always gate
first reply <=8000ms, first action <=20000ms, longest consecutive identical query
repeats <=2, and zero cancelled-wire-ID resurrections. config.latencyBudget can
override the nonnegative numeric limits. Reply-only recall episodes exempt the action milestone. Other missing live milestones fail, never
become zero. episodes.json and episode_gates events retain measurements and
failure reasons; “completed” remains diagnostic, not world acceptance.

Observer scorecards report worst measured turn latency (including later slow
interrupts), longest query spin and zombie counts. Explicit episode.latencyBudget
also marks missing latency evidence incomplete for historical replay contracts.

## Ladder and evidence

| Level | Episodes | Required observations |
| --- | --- | --- |
| L0 | come-here, follow-me, follow-dot, bounce, dance | Four-block arrival; three actual follow waypoints including vertical travel; owned Dot present; inspect flight/bounce count and dance trajectory. |
| L1 | park-bench, stone-fountain, christmas-tree | RCON aims owner; adapter owner.snapshot.looking_at must match configured block before chat. Grade resulting small object, not a reference blueprint. |
| L2 | cottage, stories, hallway, building-recall | Furnished cottage, two added stories with windows/stairs, second cottage plus hallway; memory/world contains builds; verify all requested parts and recall against scans. |
| L3 | steering, repair, recent-recall | Wait for in-flight mutation dispatch, then require steering admission for “make it twice as big and add furniture”; assert wall/roof block, setblock air, corroborate hole before repair request and restored block after; compare recall with transcript. |
| L4 | town-square, large-park, mountain-retreat-center | Tier-5 catalog prompts; independently inspect all composition parts and connectors. |
| L6 | parallel-village, parallel-cliffside, parallel-castle | Pip + Dot; parallel ground/elevated parcels; independent unified world completion and no timeouts. |
| L7 | Expanded Object & Architecture Mastery | Remaining catalog objects/buildings/compositions, each with its own gaze pad and independent grading. |
| L5 | factory | Fresh capability ticket matching op, actual skill patch + Fast Loop install, independently observed installed capability, then a fresh adapter done receipt for execution. |

Completion means sequencing finished, not that a reply proves the requested
world effect. By default episode verdicts are ungraded; near-owner, follow,
gaze, memory presence, steering timing and the damaged cell have automatic
checks, but bounce counts, furniture, floors, N-part completeness, composition
quality and truthful recall require independent observations. A config.verify
async function receives (episode, {outcome, deck, player, ...}) and can scan/grade
these. Return a structured verdict or throw on failure. Use
checkCatalogCapture(capture, getEntry(episode.catalogId)) for properly scoped
before/after scans with raw receipts, not owner prose or memory metadata.

L2/L3 deliberately retain continuity on the same selected body/world. Running
only repair requires an already built house and matching sabotage cell. Large
catalog builds may need separate owned plots/longer budgets; the harness never
clears other work automatically. Trace loss, disconnect or helper-selection
change fails closed, preserving the failed prefix and not_run IDs.

## Factory boundary

The current native Factory API can update installed skill guidance and append
native journal notes; it explicitly rejects arbitrary missing primitive/Manage
promotion (examples/aide-command-deck/native-factory-patches.mjs). Do not label
a guidance patch a newly installed capability, create a fake ticket, or pretend
an unsupported promotion succeeded.

L5 therefore requires an operator-owned factory config with request, op,
execution, install and verifyInstalled. install receives the real fresh ticket
and must run the actual approved Factory/skill patch/Fast Loop installation,
returning {status:'applied', patch_id, install_id}; verifyInstalled must read back
the installed artifact/capability, returning true only on confirmation. Hooks
receive signal and must honor cancellation. Native factory.request tasks expose
title/target rather than capability_gap.op: supply verifyTicket({ticket, op, ...})
to read back and corroborate that fresh native ticket against the requested
capability. Without it only exact capability_gap.op tickets match. Missing
installation hooks refuse before effects.
This extension point does not grant authority to alter adapters or bypass
advertised capabilities. Deployments without that install path cannot finish L5;
a local ticket is only a request, not builder admission or installation proof.

## Observer files

Each private output directory holds events.jsonl and episodes.json. Every JSONL
row has schema_version:1, run_id, monotonic seq, numeric epoch-ms at, type,
episode and level. Types include prompt_sent, chat_admission, chat_message,
action_request, action_receipt, action_disposition, body_state, perturbation,
factory_ticket, factory_install, episode_completed/failed and run_completed.
These retain pip-e2e/pip-observer event vocabulary and distinguish connector
attempts/local dispositions from adapter receipts; raw sanitized Deck trace
entries/receipts are retained. No pip-observer consumer is shipped in this
checkout: consumers can ingest JSONL directly and must not count admission or
completed as a physical pass. episodes.json indexes results, ungraded or supplied
verdicts, failed prefixes, and not_run inventory. Dry runs print only a plan and
never emit live transcripts or claim Factory/world acceptance.
## Multi-helper verification boundary

L6 requires an owned live Dot (Pip remains selected), separate clear build pads,
and config.verifyCoordination(episode, ctx). Native scheduling stays in the
One-Cogent-Many-Bodies runtime; the curriculum does not inject helper actions.
The asynchronous hook must observe fresh native parcel receipts and independently
scan the unified build, honoring ctx.signal. It returns:

    { runId: ctx.runId, episode: episode.id,
      parallel: true, unifiedComplete: true, timedOut: false,
      parcels: [
        {id: 'actual-ground-parcel', helper: 'Dot', kind: 'ground',
         status: 'done', receipt: actualGroundReceipt},
        {id: 'actual-upper-parcel', helper: 'Pip', kind: 'elevated',
         status: 'done', receipt: actualUpperReceipt}
      ] }

These are contract field names, not example evidence to return unconditionally.
Bind receipts to this run/episode, verify overlapping execution intervals for
parallel=true, and verify every parcel terminal without timeout. A reply, idle
Deck or reference blueprint is insufficient. Missing hook, either helper, either
parcel kind, receipts, unique IDs or unified completion fails L6. The generic
config.verify remains available for additional grading and cannot bypass L6.
Offline unit tests exercise this contract only; no live multi-helper acceptance
is claimed by those tests.
