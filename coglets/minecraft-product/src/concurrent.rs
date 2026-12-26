//! Concurrent planning and acting: zero-latency site survey, steer/lookahead pipelining.
//! A live flight is never aborted by planning; speech and terminal verdicts that arrive while a
//! real flight runs are deferred on the job and replayed when that flight retires.
use super::*;
use crate::steering::STEER_REPLACE;

/// Is the job's current flight a real (non-survey) action?
pub(crate) fn real_flight(job: &Job) -> bool {
    job.flight.as_ref().is_some_and(|f| !f.survey)
}
/// No planning draft, deferred speech or deferred verdict is outstanding.
pub(crate) fn idle(job: &Job) -> bool {
    job.model.is_none() && job.pending_reply.is_none() && job.pending_terminal.is_none()
}
pub(crate) fn clear_pending(job: &mut Job) {
    job.pending_reply = None;
    job.pending_say = None;
    job.pending_terminal = None;
}
fn integers(text: &str) -> usize {
    text.split(|c: char| !(c.is_ascii_digit() || c == '-'))
        .filter(|t| t.trim_matches('-').parse::<i64>().is_ok())
        .count()
}
/// A spawn-site survey target `(x, y, z)` when this fresh request is spatial world-work.
pub(crate) fn should_launch_survey(job: &Job, obs: &Option<String>) -> Option<(i64, i64, i64)> {
    if job.play_profile.as_deref() != Some("creative-sandbox") {
        return None;
    }
    if !job
        .advertised_ops
        .as_ref()
        .is_some_and(|ops| ops.iter().any(|op| op == "mc.goto"))
    {
        return None;
    }
    let body = receipts::body_observation(obs);
    if body.pointer("/capabilities/moves") == Some(&json!("walk")) {
        return None;
    }
    let segment = job
        .intent
        .rsplit(STEER_REPLACE)
        .next()
        .unwrap_or(&job.intent);
    let lowered = segment.trim().to_lowercase();
    if lowered.is_empty()
        || is_confirmation(segment)
        || lowered.ends_with('?')
        || integers(segment) >= 3
    {
        return None;
    }
    if ["stop", "come here", "follow me"]
        .iter()
        .any(|cue| lowered.starts_with(cue))
    {
        return None;
    }
    let snapshot = job.command_owner_snapshot.as_ref()?;
    let look = snapshot.get("looking_at")?;
    let (lx, ly, lz) = (
        look["x"].as_i64()?,
        look["y"].as_i64()?,
        look["z"].as_i64()?,
    );
    let y = snapshot
        .get("water_surface")
        .and_then(|w| w["y"].as_f64())
        .map_or(ly, |w| (w.ceil() as i64).max(ly));
    let pos = body.get("pos")?;
    let (px, py, pz) = (pos["x"].as_f64()?, pos["y"].as_f64()?, pos["z"].as_f64()?);
    let d = ((px - lx as f64).powi(2) + (py - y as f64).powi(2) + (pz - lz as f64).powi(2)).sqrt();
    (d > 4.0).then_some((lx, y, lz))
}
/// Emit the `survey_site` program beside the planner request, in the same commit.
pub(crate) fn launch_survey<H: Host>(
    ctx: &mut Context<'_, H>,
    job: &mut Job,
    (x, y, z): (i64, i64, i64),
) -> Result<(), HostError> {
    let args_json = json!({"program":"survey_site","params":{"x":x,"y":y,"z":z}}).to_string();
    let id = emit(
        ctx,
        "actor.assign_program",
        json!({"op":"actor.assign_program","args_json":args_json}),
        &job.correlation,
    )?;
    job.flight = Some(Flight {
        origin_request: job.active_request.clone(),
        id,
        op: "actor.assign_program".into(),
        args_json,
        superseded: false,
        from_suspended: false,
        from_goal_uid: 0,
        predictions: vec![],
        survey: true,
    });
    Ok(())
}
/// Site prep (clear/level) is long enough to plan the next steps while it runs.
pub(crate) fn should_lookahead_plan(job: &Job) -> bool {
    job.model.is_none()
        && job.queue.is_empty()
        && job.rounds < MAX_ROUNDS
        && job.placement_progress.rounds < placement_progress::MAX_NON_PROGRESS_ROUNDS
        && job.construction_required == Some(true)
        && job.flight.as_ref().is_some_and(|f| {
            !f.superseded
                && !f.survey
                && f.op == "actor.assign_program"
                && (f.args_json.contains("\"program\":\"clear_area\"")
                    || f.args_json.contains("\"program\":\"level_area\""))
        })
}
pub(crate) fn lookahead<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &State,
    job: &mut Job,
) -> Result<(), HostError> {
    if should_lookahead_plan(job) {
        request(ctx, job, s)?;
    }
    Ok(())
}
/// The live flight, for the planner prompt (`in_flight_action`).
pub(crate) fn in_flight_prompt_context(job: &Job) -> Option<Value> {
    let f = job.flight.as_ref().filter(|f| !f.survey)?;
    let mut entry = json!({"op":f.op,"args_json":f.args_json,"superseded":f.superseded,"queued_steps":job.queue.len()});
    if let Some((compact, hash)) = crate::receipts::compact_actor_args(&f.op, &f.args_json) {
        entry["args_json"] = json!(compact);
        entry["args_hash"] = json!(hash);
    }
    Some(entry)
}
/// Terminal verdict: settle now, or defer it behind a live flight. Returns true when deferred.
pub(crate) fn terminal<H: Host>(
    ctx: &mut Context<'_, H>,
    turns: &mut Vec<TurnRecord>,
    job: &mut Job,
    status: &str,
    speech: &str,
) -> Result<bool, HostError> {
    if real_flight(job) {
        job.queue.clear();
        job.pending_terminal = Some((status.into(), speech.into()));
        return Ok(true);
    }
    job.flight = None;
    say(ctx, turns, speech, &job.correlation)?;
    report(ctx, job, status)?;
    Ok(false)
}
/// Defer a planner reply behind a live flight. Returns true when deferred.
pub(crate) fn defer_reply(
    job: &mut Job,
    reply: &str,
    call_empty: bool,
    disposition: &Option<Disposition>,
    factory: bool,
) -> bool {
    if !real_flight(job) {
        return false;
    }
    if call_empty {
        job.pending_reply = Some((reply.into(), disposition.clone()));
    } else if !factory && !reply.is_empty() && job.last_reply.as_deref() != Some(reply) {
        job.pending_say = Some(reply.into());
        job.last_reply = Some(reply.into());
    }
    true
}
/// Stage a validated plan behind a live flight instead of dispatching it.
pub(crate) fn stage(job: &Job) -> bool {
    real_flight(job)
}
/// Drop a finished survey and speak any reply that was deferred for the next dispatch.
pub(crate) fn pre_dispatch<H: Host>(
    ctx: &mut Context<'_, H>,
    turns: &mut Vec<TurnRecord>,
    job: &mut Job,
) -> Result<(), HostError> {
    if job.flight.as_ref().is_some_and(|f| f.survey) {
        job.flight = None;
    }
    if let Some(text) = job.pending_say.take() {
        say(ctx, turns, &text, &job.correlation)?;
    }
    Ok(())
}
/// A real flight just retired. Continue in order: staged queue, deferred reply, deferred
/// terminal, outstanding planning. `Some(job)` means nothing was pending; the caller continues.
pub(crate) fn cascade<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &mut State,
    mut job: Job,
) -> Result<Option<Job>, HostError> {
    if dispatch_next(ctx, &mut job, &s.fast_policy)? {
        job.guard_blocked_rounds = 0;
        if let Some(text) = job.pending_say.take() {
            say(ctx, &mut s.recent_turns, &text, &job.correlation)?;
        }
        lookahead(ctx, s, &mut job)?;
        s.active = Some(job);
        return Ok(None);
    }
    if job.guard_blocked {
        clear_pending(&mut job);
        job.model = None;
        fast_policy::blocked(ctx, s, job)?;
        return Ok(None);
    }
    if let Some((reply, disposition)) = job.pending_reply.take() {
        if !reply.is_empty() && job.last_reply.as_deref() != Some(reply.as_str()) {
            say(ctx, &mut s.recent_turns, &reply, &job.correlation)?;
            job.last_reply = Some(reply.clone());
        }
        let status = completion_status(&job, &reply, disposition);
        if status == "answered" {
            goal_memory::mark_completed(&mut s.goals, &job.correlation);
        }
        report(ctx, &job, status)?;
        s.settled = Some(job);
        return Ok(None);
    }
    if let Some((status, speech)) = job.pending_terminal.take() {
        say(ctx, &mut s.recent_turns, &speech, &job.correlation)?;
        report(ctx, &job, &status)?;
        s.settled = Some(job);
        return Ok(None);
    }
    if job.model.is_some() {
        report(ctx, &job, "planning")?;
        s.active = Some(job);
        return Ok(None);
    }
    Ok(Some(job))
}
