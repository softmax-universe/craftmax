//! Owner steering cues and planner context; no dispatch authority.
// Legacy non-Fast ingress retains its established compatibility behavior.
pub(super) fn additive_steering(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    ["as well", "and add", "also", "too"].iter().any(|cue| text.contains(cue))
}

/// True when the owner explicitly anchors a steering turn to their current gaze/pointer.
pub(super) fn explicit_gaze_cue(text: &str) -> bool {
    let lower = text.to_ascii_lowercase().replace('’', "'");
    [
        "where i'm pointing",
        "where i am pointing",
        "where im pointing",
        "pointed spot",
        "pointing at",
        "where i'm looking",
        "where i am looking",
        "where im looking",
        "at my cursor",
        "over here",
        "right here",
        "over there",
        "right there",
        "this spot",
        "that spot",
    ]
    .iter()
    .any(|cue| lower.contains(cue))
}
use super::*;

/// Shared admission bound for command and steering observations.
pub(super) fn owner_snapshot(e: &Event) -> Result<Option<Value>, HostError> {
    e.payload.get("owner_snapshot_json").map(|value| {
        let raw = value.as_text().filter(|s| bounded(s, 4096)).ok_or_else(bad)?;
        let parsed: Value = serde_json::from_str(raw).map_err(|_| bad())?;
        parsed.is_object().then_some(parsed).ok_or_else(bad)
    }).transpose()
}

pub(super) const STEER_ADDITIVE: &str = "\nAlso do this (keep all earlier unfinished work): ";
pub(super) const STEER_REPLACE: &str =
    "\nOwner adjustment (supersedes conflicting earlier instructions): ";

fn is_cancellable_op(op: &str) -> bool {
    goal_stack::is_non_follow_mutating(op, "{}") || op == "mc.follow"
}

pub(super) fn apply_steer<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &mut State,
    e: &Event,
) -> Result<(), HostError> {
    apply(ctx, s, e, None)
}

pub(super) fn apply<H: Host>(
    ctx: &mut Context<'_, H>, s: &mut State, e: &Event,
    kind: Option<concierge::SteerKind>,
) -> Result<(), HostError> {
    let adjustment = text(e, "text")?;
    if !bounded(adjustment, 4096) {
        return Err(bad());
    }
    let snapshot = owner_snapshot(e)?;
    if s.active
        .as_ref()
        .or(s.settled.as_ref())
        .is_none_or(|job| job.correlation != e.correlation_id)
    {
        return Ok(());
    }
    let Some(mut job) = s.active.take().or_else(|| s.settled.take()) else {
        return Ok(());
    };
    if job.correlation != e.correlation_id {
        s.active = Some(job);
        return Ok(());
    }
    // Keep the current turn's grounding even when Fast answers without replanning.
    // Missing snapshots clear stale edit targets; build-anchor adoption stays below.
    job.steering_owner_snapshot = snapshot.clone();
    job.steering_text = Some(adjustment.to_owned());
    if kind.is_none() {
        push_turn(&mut s.recent_turns, "user", adjustment, snapshot.as_ref());
    }
    if kind.is_none() && matches!(e.payload.get("fast_concierge"), Some(Cbor::Bool(true))) {
        return concierge::steer(ctx, s, job, e, snapshot);
    }
    if kind.is_none() && goal_stack::is_pure_stop(adjustment) { return stop(ctx, s, job); }
    if let Some(flight) = &mut job.flight {
        if flight.origin_request.is_empty() { flight.origin_request = job.active_request.clone(); }
    }
    let was_cancelled = job.cancel_requested;
    job.cancel_requested = false; // A later pivot replaces a pending cancellation.
    // Cancellation is terminal for the old goal: even additive/confirmation
    // wording starts fresh rather than suspending or extending cancelled work.
    let explicit_supersede = kind == Some(concierge::SteerKind::Replace)
        || (kind.is_none() && matches!(e.payload.get("supersede"), Some(Cbor::Bool(true))));
    let has_non_follow_work = job.parsed_receipts().iter().any(|r| {
        r["superseded"] != true
            && r["op"].as_str().is_some_and(|op| {
                op != "mc.follow" && !crate::is_readonly_lookup(op)
                    && !receipts::is_follow_op(op, r["args_json"].as_str().unwrap_or(""))
            })
    });
    let follow_active = job
        .flight
        .as_ref()
        .is_some_and(|f| receipts::is_follow_op(&f.op, &f.args_json))
        || (!has_non_follow_work
            && job
                .last_done
                .as_ref()
                .is_some_and(|(op, args)| receipts::is_follow_op(op, args)));
    let additive = !was_cancelled && match kind {
        // A continuous follow cannot remain underneath a new planning turn.
        // Restart even a follow refinement so Slow applies its updated parameters;
        // questions/confirmations and malformed Fast output keep the flight.
        Some(concierge::SteerKind::Refine) => !follow_active,
        Some(concierge::SteerKind::Confirm | concierge::SteerKind::Unclassified) => true,
        Some(_) => false,
        None => !explicit_supersede && additive_steering(adjustment),
    };
    let confirmation = !was_cancelled && if kind.is_some() { kind == Some(concierge::SteerKind::Confirm) } else { is_confirmation(adjustment) };
    let nudge = kind.is_none() && !was_cancelled && confirmation::is_incomplete_nudge(adjustment);
    let tentative_push = kind.is_none() && !was_cancelled && !additive && !confirmation && !nudge && !goal_stack::is_hard_cancel(adjustment);
    if was_cancelled {
        goal_stack::clear(s, true);
        job.goal_uid = goal_stack::allocate_uid(s);
        goal_memory::open_goal_with_uid(&mut s.goals, &job.correlation, adjustment, snapshot.as_ref(), false, job.goal_uid);
    } else if tentative_push {
        goal_stack::push(s, goal_stack::snapshot_job(&job), &job.correlation);
        if let Some(f) = job.flight.as_mut() { if !f.from_suspended { f.from_suspended = true; f.from_goal_uid = job.goal_uid; } }
        job.goal_uid = goal_stack::allocate_uid(s);
        goal_memory::open_goal_with_uid(&mut s.goals, &job.correlation, adjustment, snapshot.as_ref(), false, job.goal_uid);
    } else if !additive && !confirmation && !nudge {
        goal_stack::clear(s, true);
        goal_memory::supersede_active_with_uid(&mut s.goals, &job.correlation, adjustment, snapshot.as_ref(), job.goal_uid);
    } else { goal_memory::modify_goal_by_uid(&mut s.goals, &job.correlation, adjustment, snapshot.as_ref(), job.goal_uid); }
    if !additive && !confirmation && !nudge {
        // A new goal measures relative motion from where the helper is now.
        let pos = receipts::body_observation(&s.observation)["pos"].clone();
        if pos.is_object() { job.start_pos = Some(pos); }
    }
    if job.flight.is_some() { job.steer_pending = true; }
    if additive && !nudge && job.construction_required != Some(true) {
        job.construction_required = None;
    }
    let mut superseded_cancellable_flight = false;
    if nudge {
        let base = if !job.active_request.is_empty() { &job.active_request } else { &job.intent };
        job.active_request = confirmation::append_nudge(base, adjustment);
        job.intent = job.active_request.clone();
    } else if (was_cancelled || explicit_supersede || follow_active) && !additive && !confirmation {
        if adjustment.len() + 80 > 16384 {
            return Err(HostError::ResourceExhausted);
        }
        job.intent = adjustment.into();
        job.active_request = adjustment.into();
        receipts::supersede(&mut job.receipts);
        if let Some(flight) = job.flight.as_mut() {
            if is_cancellable_op(&flight.op) { flight.superseded = true; superseded_cancellable_flight = true; }
        }
        job.rounds = 0;
        job.query_rounds = 0;
        job.placement_progress = placement_progress::Progress::default();
        job.validation_errors.clear();
        job.last_done = None;
        job.build_plan = None;
        job.construction_required = None;
        job.preserve_existing = None;
        job.finishing_plan = None;
        job.completion_requirements = None;
        job.feature_nudges = 0;
    } else {
        let prefix = if additive {
            STEER_ADDITIVE
        } else {
            STEER_REPLACE
        };
        if !additive && !confirmation {
            if let Some((base, _)) = job.intent.split_once(STEER_REPLACE) {
                job.intent = base.to_owned();
            }
            receipts::supersede(&mut job.receipts);
            if let Some(flight) = job.flight.as_mut() {
                if is_cancellable_op(&flight.op) {
                    flight.superseded = true;
                    superseded_cancellable_flight = true;
                }
            }
            job.rounds = 0;
            job.query_rounds = 0;
            job.placement_progress = placement_progress::Progress::default();
            job.validation_errors.clear();
            job.last_done = None;
            job.build_plan = None;
            job.construction_required = None;
            job.preserve_existing = None;
            job.finishing_plan = None;
            job.completion_requirements = None;
            job.feature_nudges = 0;
        }
        if job.intent.len() + adjustment.len() + 80 > 16384 {
            return Err(HostError::ResourceExhausted);
        }
        job.intent.push_str(prefix);
        job.intent.push_str(adjustment);
        job.active_request = job.intent.clone();
    }
    if additive { goal_memory::modify_goal_by_uid(&mut s.goals, &job.correlation, &job.active_request, None, job.goal_uid); }
    s.goal = Some(job.active_request.clone());
    let has_gaze = snapshot.as_ref().is_some_and(|v| !v["looking_at"].is_null());
    let adopt_gaze = if kind.is_some() && additive {
        has_gaze && explicit_gaze_cue(adjustment)
    } else {
        !nudge || adopt_nudge_gaze(s.goal_snapshot.as_ref(), snapshot.as_ref())
    };
    if adopt_gaze { s.goal_snapshot = snapshot.clone(); }
    s.goal_receipts = job.receipts.clone();
    world_memory::merge(&mut job.memory_context, &s.builds, &s.evicted_builds);
    if adopt_gaze { job.command_owner_snapshot = snapshot; }
    job.concierge_reply = if kind.is_some() { e.payload.get("concierge_reply").and_then(|v| v.as_text()).map(str::to_owned) } else { concierge_reply(e)? };
    if job.concierge_reply.is_none() && !additive && !confirmation && superseded_cancellable_flight
        && !(tentative_push && goal_stack::looks_like_question(adjustment))
    {
        if let Some(value) = e.payload.get("admission_reply") {
            let reply = value
                .as_text()
                .filter(|s| bounded(s, 1200))
                .ok_or_else(bad)?;
            say(ctx, &mut s.recent_turns, reply, &job.correlation)?;
            job.concierge_reply = Some(reply.to_owned());
        }
    }
    job.queue.clear();
    concurrent::clear_pending(&mut job);
    job.model_errors = 0;
    job.model = None; // Any already-running draft belongs to the old goal.
    job.concierge_pending = false;
    job.last_reply = None;
    let survey = job.flight.as_ref().is_some_and(|f| f.survey);
    if survey && !additive && !confirmation {
        if let Some(f) = job.flight.as_mut() { f.superseded = true; }
        if let Some(target) = concurrent::should_launch_survey(&job, &s.observation) { concurrent::launch_survey(ctx, &mut job, target)?; }
    }
    if job.flight.as_ref().is_none_or(|f| f.survey || (f.op == "actor.assign_program" && !f.from_suspended && !nudge)) {
        request(ctx, &mut job, s)?;
    }
    report(ctx, &job, "steering")?;
    s.active = Some(job);
    Ok(())
}
/// Clear all continuations before waiting for the host's single cancellation fence.
pub(super) fn stop<H: Host>(ctx: &mut Context<'_, H>, s: &mut State, mut job: Job) -> Result<(), HostError> {
    goal_stack::clear(s, true);
    goal_memory::mark_cancelled(&mut s.goals, &job.correlation);
    s.goal = None;
    s.goal_snapshot = None;
    s.goal_receipts.clear();
    job.queue.clear();
    concurrent::clear_pending(&mut job);
    job.model = None;
    job.concierge_pending = false;
    job.steer_pending = false;
    job.cancel_requested = true;
    let retiring = job.flight.as_mut().is_some_and(|f| {
        if is_cancellable_op(&f.op) {
            f.superseded = true;
            f.from_suspended = false;
            true
        } else { false }
    });
    let reply = if retiring { "Stopping." } else { "Stopped." };
    say(ctx, &mut s.recent_turns, reply, &job.correlation)?;
    job.last_reply = Some(reply.into());
    if retiring {
        report(ctx, &job, "steering")?;
        s.active = Some(job);
    } else {
        job.flight = None;
        settle_stop(ctx, s, job)?;
    }
    Ok(())
}

// Cancellation stops continuation, not receipt-backed knowledge of world changes.
pub(super) fn remember_retiring(s: &mut State, job: &Job, e: &Event) -> Result<bool, HostError> {
    let raw = text(e, "outcome_json")?;
    if raw.len() > 8192 { return Err(HostError::ResourceExhausted); }
    let receipt: Value = serde_json::from_str(raw).map_err(|_| bad())?;
    if let Some(flight) = &job.flight {
        if !receipts::valid_source_status(&flight.op, job.parcel_workers, &receipt) { return Ok(false); }
        let origin = if flight.origin_request.is_empty() { &job.active_request } else { &flight.origin_request };
        world_memory::remember(&mut s.builds, &mut s.evicted_builds, &job.correlation, origin, &flight.op, &flight.args_json, &receipt);
    }
    Ok(true)
}

pub(super) fn settle_stop<H: Host>(ctx: &mut Context<'_, H>, s: &mut State, mut job: Job) -> Result<(), HostError> {
    job.flight = None;
    world_memory::merge(&mut job.memory_context, &s.builds, &s.evicted_builds);
    report(ctx, &job, "cancelled")?;
    s.settled = Some(job);
    Ok(())
}

/// A follow-up nudge ("You're not done") must not re-anchor the build on a new gaze:
/// by then the owner is usually looking at the half-built structure itself, so adopting
/// that gaze shifts the fountain audit window away from the grounded gaze the independent
/// small-build audit measures and the rim lands on its outer face ("build exceeds audit
/// clearance"). Only adopt a nudge gaze when no grounded gaze was retained yet.
pub(super) fn adopt_nudge_gaze(current: Option<&Value>, incoming: Option<&Value>) -> bool {
    let grounded = |v: Option<&Value>| v.is_some_and(|s| !s["looking_at"].is_null());
    grounded(incoming) && !grounded(current)
}
