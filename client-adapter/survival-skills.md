# Opt-in player survival orchestration

`createSurvivalSkills` in `survival-skills.mjs` composes existing schema-validated
player acts. It adds no wire methods, Paper helper capability, native inventory
clicks, control injections, respawn command or protection exemption. The optional
prerequisite acts shipped in PRs #60 (feed/breed), #67 (trade), #87 (gate/portal).

Required invariant: the embedding host owns the actor's single execution slot,
current authorization, exclusive recovery custody, durable checkpoints and job
reconciliation. Do not expose host callbacks/checkpoints as model or chat tools.
No other actor/job/inventory writer may race a skill. The observer is read-only;
a claim grant is not exclusive drop ownership.

Suggested mechanism:

    import {createPlayerLifecycle} from './player.mjs';
    import {createSurvivalSkills} from './survival-skills.mjs';

    let skills, current;
    const player = await createPlayerLifecycle({
      ...nativePlayerOptions,
      deathRecovery: {timeoutMs: 10000, capture: snapshot =>
        skills.recordDeath({...snapshot, job: unfinishedJob, fence: recoveryLeaseId})}
    });
    current = await player.createSession();
    // Obtain the ops array from this session's body.appeared announcement.
    skills = createSurvivalSkills({
      bodyId: player.bodyId, session: () => current,
      observe: cells => player.observeSurvival(cells), capabilities: appearedOps,
      persist: durableCheckpointWriter, checkpoint: savedCheckpoint,
      exclusiveRecovery: validateExclusiveLease,
      resumeJob: reconcileThenResumeJob
    });

`persist` must atomically durably replace the supplied checkpoint before resolving.
The host must persist it outside public logs/model memory and reload it without
alteration. The writer must preserve invocation order even across concurrent Stop
and effect completion saves (atomic rename alone is not an ordering guarantee).
`pending` effects, terminal `stopped` latches and `blocked` states fence restored hosts; no old
outbox is replayed. Failed/uncertain effects issue Stop and retain obligations.
An operator must reconcile those states, not delete flags to retry. A successful
resume callback receives an idempotency key and fresh inventory/pose; it must
reconcile the unfinished goal against the current world, never resend its old
queue. Callback uncertainty is terminal rather than an automatic duplicate resume.

## Death recovery

Default lifecycle behavior is unchanged: death/end is terminal. With explicit
`deathRecovery`, physics ticks and native inventory slot/packet events cache the last live plain inventory and
coordinates; death immediately closes the old session and independently starts
durable capture even if cleanup fails. Reuse awaits full executor release,
durable capture and native Mineflayer respawn. There is
no new respawn/control call. Missing snapshots, capture failure, bounded timeout,
end, or cleanup failure fence/dispose the actor. After respawn the host obtains
a fresh `player.createSession()` and replaces `current`; old sessions stay closed.
This does not reconnect Minecraft or provide process-persistent account identity.

`recover({route,budget})` accepts at most 32 neighboring foot-cell waypoints and a
1–60s total budget. It verifies observed route progress and reconciles the full
pre-death manifest before resuming the interrupted job. `mc.goto` has radius 1;
its receipt does not prove the exact destination cell. Failure to reach the death
cell refuses recovery rather than inventing a walked edge or progress.

Captures persist before any lease check. Equipment, offhand, crafting-grid/cursor,
complex-stack or unknown native inventory custody is retained as an unresolved
capture, never omitted to declare plain-storage recovery complete. Unsupported
holdings require operator reconciliation; no pickup or unfinished-job resume is
allowed. A later distinct death after successful recovery gets a fresh durable
resume key, even for the same job. Additional deaths while an obligation remains
unresolved are retained without overwriting it and fence automatic continuation.
The resume boundary rechecks cancellation and the exclusive lease after awaited
writes; a persisted `resuming` status records callback uncertainty, not replayable
work. Route targets require observed safe support/headroom before dispatch and
actual foot-cell arrival afterward, not merely an `arrived` receipt.

No native per-drop ownership proof exists in this profile. Therefore recovery
requires a continuously host-enforced exclusive area lease, established before
death, covering the death/respawn/route footprint and every pickup sweep. The
validator returns `{id,dimension,bounds:{min,max}}` only while that same lease is
valid. It must exclude foreign deposits, merged foreign entities and other
inventory writers through the final native authorization gate. Item/count/nearby
coordinates alone never create a lease. Without that enforcement, do not enable
recovery: the controller refuses absent/revoked leases and mixed, extra, hidden,
out-of-scope or unreconciled drops. It does not manufacture ownership metadata.

The existing pickup profile remains narrow (dirt/stone/cobblestone/snowball,
plain stacks, homogeneous sweep). Unsupported inventory/drop combinations leave
the death obligation open; they do not broaden native pickup authority. Incidental
movement pickups are reconciled but are not a proof of ownership outside the lease.

## Pastures and trades

`pasture({pen:{min,max},mob,count,breed,cap,budget})` supports cows, sheep and
chickens in a flat rectangular pen of side length 3–13, 1–4 ordinary gates and
population cap 2–32. Every boundary/headroom cell and interior floor must be
visible and safe; missing cells are unknown, not air. All observed nearby farm
animals must belong to the pen, so native nearest-animal selection cannot silently
care for an outside herd. Gates close before care and after completion. Care
requires gate facing aligned with a non-corner boundary. Both feed and pair
operations induce love mode: every feed reserves one possible offspring and
every pair-feeding operation reserves two (each animal can mate with an already
loving partner) before dispatch. Reservations persist across calls/restoration, conservatively
dimension-wide so resizing a pen cannot erase them. The narrow observer cannot
prove parentage or cooldown; only an operator's trusted checkpoint reconciliation
may release reservations. No visible birth or elapsed time automatically releases
capacity, and no immediate offspring claim is made. Native food/cooldown/reach rules still apply.
There is no automatic gate opening, entry route or pen construction.

`trade({give:[{item,count}],get:{item,count},count,budget})` lists the visible
merchant's native offers before each of at most eight purchases. Exact terms,
current stock and complete inventory deltas must agree; unrelated inventory
changes, offer replacement or missing evidence fence continuation. Native clicks,
merchant LOS, stationary reach and final packet authorization remain unchanged.

## Portal obligations

`buildPortal({origin,axis,budget})` is separate from `visitPortal({entry,axis,budget})`.
Build uses an ordinary supported 14-obsidian frame (corners make the placement
frontier explicit), then the shipped minimum 2x3 ignition act. It does not navigate,
replace occupied blocks, fabricate scaffolding or acquire ownership of portal
cells. Existing placement/reach/material/protection refusals remain authoritative.

Visit records the original dimension, portal and departure foot cell before
movement. Only native observer dimension changes prove crossing; wire `arrived`
coordinates never do. It verifies grounded, visible solid non-hazardous exit
support and headroom. A supported neighboring air cell is required to leave the
Nether portal; observed exit, bounded cooldown and a second native crossing precede
verified return to the original portal/foot cell. A radius-1 goto need not enter
or exit a portal: the skill refuses/time-bounds that case rather than using raw
controls. Unsafe/blocked/missing exits, wrong portals, Stop, timeout and uncertain
movement retain the open return obligation across checkpoint serialization.

## Evidence boundary

`node --test driver/test/client-survival-skills.test.mjs minds/test/survival.test.js`
exercises all four invariants, native read/lifecycle seams, supported/refused
orchestration, schema-valid acts, persistence-before-effects and JSON restoration.
These are deterministic unit tests, not a physical Nether/death restart claim.
The existing native feeding/trading/gate/ignition proofs qualify their individual
acts, not this composite. No production runner, arbitrary exploration, durable
SIGKILL claim or Paper helper survival authority is added.

Wire deadlines are integral seconds. The host rounds remaining native authority
down, refusing dispatch with less than one second left; it never rounds up beyond
the original total operation budget.
