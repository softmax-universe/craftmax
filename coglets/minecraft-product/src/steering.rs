//! Owner steering cues and planner context; no dispatch authority.
fn has_word(hay: &str, word: &str) -> bool {
    hay.split(|c: char| !c.is_ascii_alphabetic())
        .any(|w| w.eq_ignore_ascii_case(word))
}

/// Preserve an active work goal for refinements by default, but never swallow
/// explicit cancellation/replacement or a standalone new command/question.
pub(super) fn additive_steering(text: &str, active_work: bool, explicit_supersede: bool) -> bool {
    let t = goal_stack::strip_vocatives(text);
    let words: Vec<_> = t.split(|c: char| !c.is_ascii_alphabetic()).filter(|w| !w.is_empty()).collect();
    // Normalize conversational wrappers, not the owner's semantic requirements.
    let mut directive = words.as_slice();
    if let ["can" | "could" | "would", "you", rest @ ..] = directive { directive = rest; }
    if let ["please", rest @ ..] = directive { directive = rest; }
    let phrase = |cue: &str| {
        let cue: Vec<_> = cue.split_whitespace().collect();
        words.windows(cue.len()).any(|w| w == cue)
    };
    if explicit_supersede || ["stop", "cancel", "instead", "never mind", "nevermind",
        "forget it", "scratch that", "start over"].iter().any(|cue| phrase(cue)) {
        return false;
    }
    let addition = phrase("as well") || phrase("and add") || has_word(&t, "also") || has_word(&t, "too");
    // An explicit addition can itself be imperative ("also build a shed").
    if addition { return true; }
    let references_work = ["it", "its", "this", "that"].iter()
        .any(|word| has_word(&t, word));
    let command = directive.first().is_some_and(|w| matches!(*w,
        "build" | "make" | "create" | "dig" | "cut" | "clear" | "destroy" | "follow" | "come" | "go" | "fetch" | "collect"));
    let refinement = (references_work && !directive.first().is_some_and(|w| matches!(*w,
        "destroy" | "follow" | "come" | "go" | "fetch" | "collect")))
        || (directive.first() == Some(&"make") && has_word(&t, "the"));
    active_work && ((command && refinement) || !goal_stack::looks_like_question(text)) && !(command && !refinement)
}
use super::*;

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
    let adjustment = text(e, "text")?;
    if !bounded(adjustment, 4096) {
        return Err(bad());
    }
    let snapshot = e
        .payload
        .get("owner_snapshot_json")
        .map(|value| {
            let raw = value
                .as_text()
                .filter(|s| bounded(s, 4096))
                .ok_or_else(bad)?;
            let parsed: Value = serde_json::from_str(raw).map_err(|_| bad())?;
            parsed.is_object().then_some(parsed).ok_or_else(bad)
        })
        .transpose()?;
    if s.active
        .as_ref()
        .or(s.settled.as_ref())
        .is_none_or(|job| job.correlation != e.correlation_id)
    {
        return Ok(());
    }
    let active_work = s.active.is_some();
    let Some(mut job) = s.active.take().or_else(|| s.settled.take()) else {
        return Ok(());
    };
    if job.correlation != e.correlation_id {
        s.active = Some(job);
        return Ok(());
    }
    if goal_stack::is_pure_stop(adjustment) { return stop(ctx, s, job); }
    if let Some(flight) = &mut job.flight {
        if flight.origin_request.is_empty() { flight.origin_request = job.active_request.clone(); }
    }
    let was_cancelled = job.cancel_requested;
    job.cancel_requested = false; // A later pivot replaces a pending cancellation.
    // Cancellation is terminal for the old goal: even additive/confirmation
    // wording starts fresh rather than suspending or extending cancelled work.
    let explicit_supersede = matches!(e.payload.get("supersede"), Some(Cbor::Bool(true)));
    let has_non_follow_work = job.receipts.iter().any(|raw| {
        serde_json::from_str::<Value>(raw).is_ok_and(|r| {
            r["superseded"] != true
                && r["op"].as_str().is_some_and(|op| {
                    !matches!(op, "mc.query" | "mc.follow")
                        && !op.starts_with("kb.")
                        && !receipts::is_follow_op(op, r["args_json"].as_str().unwrap_or(""))
                })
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
    let additive = !was_cancelled && additive_steering(adjustment, active_work && !follow_active, explicit_supersede);
    let confirmation = !was_cancelled && is_confirmation(adjustment);
    let nudge = !was_cancelled && confirmation::is_incomplete_nudge(adjustment);
    let tentative_push = !was_cancelled && !additive && !confirmation && !nudge && !goal_stack::is_hard_cancel(adjustment);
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
    s.goal = Some(job.active_request.clone());
    let adopt_gaze = !nudge || adopt_nudge_gaze(s.goal_snapshot.as_ref(), snapshot.as_ref());
    if adopt_gaze { s.goal_snapshot = snapshot.clone(); }
    s.goal_receipts = job.receipts.clone();
    world_memory::merge(&mut job.memory_context, &s.builds, &s.evicted_builds);
    if adopt_gaze { job.command_owner_snapshot = snapshot; }
    job.concierge_reply = concierge_reply(e)?;
    if job.concierge_reply.is_none() && !additive && !confirmation && superseded_cancellable_flight
        && !(tentative_push && goal_stack::looks_like_question(adjustment))
    {
        if let Some(value) = e.payload.get("admission_reply") {
            let reply = value
                .as_text()
                .filter(|s| bounded(s, 1200))
                .ok_or_else(bad)?;
            say(ctx, reply, &job.correlation)?;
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
        request(ctx, &mut job, &s.observation, &s.learned, &s.surprises, &s.goals, &s.goal_stack)?;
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
    say(ctx, reply, &job.correlation)?;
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

#[cfg(test)]
mod additive_steering_tests {
    use super::*;

    #[test]
    fn active_work_refinements_preserve_goal_unless_explicitly_replaced() {
        for text in [
            "The house needs to be empty inside and I want furniture",
            "The house needs to be empty inside and I went furniture",
            "Make it taller", "Make the park five times larger", "Empty inside please",
            "Could you make it taller?", "Pip, please make it taller",
        ] {
            assert!(additive_steering(text, true, false), "{text}");
            assert!(!additive_steering(text, true, true), "{text}");
        }
        for text in ["instead build a tower", "stop", "cancel", "nevermind",
            "never mind", "forget it", "scratch that", "start over", "Follow me",
            "Build a tower", "What time is it?", "also start over",
            "Pip, follow me", "Please build a tower", "Destroy the house",
            "Could you please build a tower?"] {
            assert!(!additive_steering(text, true, false), "{text}");
        }
        assert!(!additive_steering("Build a house", false, false));
    }

    #[test]
    fn classifies_additive_vs_replacement_cues() {
        for text in [
            "Add some trees and animals as well.",
            "also add a dock",
            "and add some animals",
            "Add trees too",
        ] {
            assert!(additive_steering(text, false, false), "{text}");
        }
        for text in [
            "Follow me now instead",
            "stop",
            "never mind",
            "cancel the trees",
            "instead add trees as well",
            "Make the park five times larger",
        ] {
            assert!(!additive_steering(text, false, false), "{text}");
        }
    }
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
