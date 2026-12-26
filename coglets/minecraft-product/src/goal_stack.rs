//! Minecraft request interruptions: a bounded LIFO continuation, never a second executor.
use super::*;
pub(super) const MAX_GOAL_STACK: usize = 3;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SuspendedGoal {
    intent: String,
    active_request: String,
    command_owner_snapshot: Option<Value>,
    construction_required: Option<bool>,
    #[serde(default)]
    preserve_existing: Option<bool>,
    #[serde(default)]
    completion_requirements: Option<Vec<requirements::BlockRequirement>>,
    #[serde(default)]
    feature_nudges: u64,
    build_plan: Option<Value>,
    finishing_plan: Option<Value>,
    receipts: Vec<String>,
    before_receipt: Value,
    last_done: Option<(String, String)>,
    concierge_reply: Option<String>,
    rounds: u64,
    unbuilt_nudges: u64,
    goal_uid: u64,
}
pub(super) fn strip_vocatives(text: &str) -> String {
    let lower = text.trim().to_ascii_lowercase();
    let mut t = lower.as_str();
    loop {
        let end = t
            .find(|c: char| !c.is_ascii_alphabetic())
            .unwrap_or(t.len());
        if !matches!(&t[..end], "pip" | "dot" | "hey" | "okay" | "ok") {
            break;
        }
        t = t[end..]
            .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, ',' | ':' | '!'));
    }
    t.to_owned()
}
/// Exact safety cue only: compound directives and negation still need planning.
pub fn is_pure_stop(text: &str) -> bool {
    let t = strip_vocatives(text);
    matches!(
        t.trim_end_matches(
            |c: char| c.is_whitespace() || matches!(c, '.' | '!' | '?' | ',' | ';' | ':' | '…')
        ),
        "stop"
            | "stop now"
            | "stop it"
            | "stop that"
            | "stop please"
            | "please stop"
            | "cancel"
            | "cancel that"
            | "cancel it"
            | "never mind"
            | "nevermind"
            | "forget it"
    )
}
pub(super) fn is_hard_cancel(text: &str) -> bool {
    let t = strip_vocatives(text);
    ["stop", "cancel", "never mind", "nevermind", "forget it"]
        .iter()
        .any(|cue| {
            t == *cue
                || t.strip_prefix(cue)
                    .is_some_and(|rest| rest.starts_with(|c: char| !c.is_ascii_alphabetic()))
        })
}
pub(super) fn looks_like_question(text: &str) -> bool {
    let t = strip_vocatives(text).replace('’', "'");
    if t.contains('?') || t.contains('？') {
        return true;
    }
    let first = t
        .split(|c: char| !c.is_ascii_alphabetic() && c != '\'')
        .next()
        .unwrap_or("");
    matches!(
        first,
        "why"
            | "why's"
            | "what"
            | "what's"
            | "what're"
            | "where"
            | "where's"
            | "when"
            | "when's"
            | "how"
            | "how's"
            | "who"
            | "who's"
            | "which"
            | "whose"
            | "is"
            | "isn't"
            | "are"
            | "aren't"
            | "was"
            | "wasn't"
            | "were"
            | "weren't"
            | "do"
            | "don't"
            | "does"
            | "doesn't"
            | "did"
            | "didn't"
            | "can"
            | "can't"
            | "could"
            | "couldn't"
            | "will"
            | "won't"
            | "would"
            | "wouldn't"
            | "should"
            | "shouldn't"
            | "have"
            | "haven't"
            | "has"
            | "hasn't"
    )
}
pub(super) fn is_non_follow_mutating(op: &str, args_json: &str) -> bool {
    !matches!(op, "mc.stop" | "factory.request")
        && !crate::is_readonly_lookup(op)
        && !receipts::is_follow_op(op, args_json)
}
pub(super) fn snapshot_job(job: &Job) -> SuspendedGoal {
    let mut receipts = job.receipts.clone();
    receipts::compact_evidence(&mut receipts);
    SuspendedGoal {
        intent: job.intent.clone(),
        active_request: job.active_request.clone(),
        command_owner_snapshot: job.command_owner_snapshot.clone(),
        construction_required: job.construction_required,
        preserve_existing: job.preserve_existing,
        completion_requirements: job.completion_requirements.clone(),
        feature_nudges: job.feature_nudges,
        build_plan: job.build_plan.clone(),
        finishing_plan: job.finishing_plan.clone(),
        receipts,
        before_receipt: job.before_receipt.clone(),
        last_done: job.last_done.clone(),
        concierge_reply: job.concierge_reply.clone(),
        rounds: job.rounds,
        unbuilt_nudges: job.unbuilt_nudges,
        goal_uid: job.goal_uid,
    }
}
pub(super) fn allocate_uid(s: &mut State) -> u64 {
    s.next_goal_uid = s.next_goal_uid.saturating_add(1).max(1);
    s.next_goal_uid
}
pub(super) fn push(s: &mut State, saved: SuspendedGoal, corr: &str) {
    if s.goal_stack.len() == MAX_GOAL_STACK {
        let dropped = s.goal_stack.remove(0);
        if let Some(g) = s.goals.iter_mut().find(|g| g.uid == dropped.goal_uid) {
            g.status = goal_memory::GoalStatus::Superseded;
        }
    }
    goal_memory::suspend_goal(&mut s.goals, corr, saved.goal_uid);
    s.goal_stack.push(saved);
}
pub(super) fn clear(s: &mut State, cancelled: bool) {
    s.goal_stack.clear();
    goal_memory::cancel_or_supersede_suspended(&mut s.goals, cancelled);
}
pub(super) fn pop_resume(s: &mut State, job: &mut Job) -> bool {
    let Some(p) = s.goal_stack.pop() else {
        return false;
    };
    job.intent = p.intent;
    job.active_request = p.active_request;
    job.command_owner_snapshot = p.command_owner_snapshot;
    job.construction_required = p.construction_required;
    job.completion_requirements = p.completion_requirements;
    job.preserve_existing = p.preserve_existing;
    job.feature_nudges = p.feature_nudges;
    job.build_plan = p.build_plan;
    job.finishing_plan = p.finishing_plan;
    job.receipts = p.receipts;
    job.before_receipt = p.before_receipt;
    job.last_done = p.last_done;
    job.concierge_reply = p.concierge_reply;
    job.rounds = p.rounds;
    job.unbuilt_nudges = p.unbuilt_nudges;
    job.goal_uid = p.goal_uid;
    job.queue.clear();
    job.model = None;
    job.flight = None;
    job.validation_errors.clear();
    job.model_errors = 0;
    job.last_reply = None;
    goal_memory::resume_goal(&mut s.goals, &job.correlation, job.goal_uid);
    s.goal = Some(job.active_request.clone());
    s.goal_snapshot = job.command_owner_snapshot.clone();
    s.goal_receipts = job.receipts.clone();
    true
}
pub(super) fn prompt_context(stack: &[SuspendedGoal]) -> Value {
    json!(
        stack
            .iter()
            .rev()
            .enumerate()
            .map(|(i, p)| {
                let mut tail: Vec<String> = p
                    .receipts
                    .iter()
                    .skip(p.receipts.len().saturating_sub(3))
                    .cloned()
                    .collect();
                crate::compact_receipts(&mut tail);
                json!({"priority":i+2,
            "goal_uid":p.goal_uid,"active_request":p.active_request,"build_plan":p.build_plan,
            "adapter_receipts_json":tail })
            })
            .collect::<Vec<_>>()
    )
}
pub(super) fn migrate_checkpoint(s: &mut State) {
    world_memory::migrate(&mut s.builds, &mut s.recent_builds);
    if let Some(job) = s.active.as_ref().or(s.settled.as_ref()) {
        goal_memory::migrate(
            &mut s.goals,
            &job.correlation,
            if job.active_request.is_empty() {
                &job.intent
            } else {
                &job.active_request
            },
            job.command_owner_snapshot.as_ref(),
            &job.receipts,
        );
    }
    goal_stack::backfill_uids(s);
    // Old checkpoints predate the pinned goal fields. Repair from the active
    // job before processing a receipt or model continuation.
    if let Some(job) = s.active.as_mut().filter(|job| !job.cancel_requested) {
        if job.active_request.is_empty() {
            job.active_request = job.intent.clone();
        }
        if s.goal.is_none() {
            s.goal = Some(job.active_request.clone());
            s.goal_snapshot = job.command_owner_snapshot.clone();
        }
        // The running job owns the receipt history; restore the standing copy
        // so it survives the job's end without being persisted twice.
        if s.goal_receipts.is_empty() {
            s.goal_receipts = job.receipts.clone();
        }
    }
}
pub(super) fn backfill_uids(s: &mut State) {
    s.next_goal_uid = s
        .next_goal_uid
        .max(s.goals.iter().map(|g| g.uid).max().unwrap_or(0))
        .max(s.goal_stack.iter().map(|g| g.goal_uid).max().unwrap_or(0));
    for job in [&mut s.active, &mut s.settled].into_iter().flatten() {
        if job.goal_uid == 0 {
            s.next_goal_uid = s.next_goal_uid.saturating_add(1);
            job.goal_uid = s.next_goal_uid;
        }
        if let Some(g) = s.goals.iter_mut().rev().find(|g| {
            g.id == job.correlation && g.uid == 0 && g.status != goal_memory::GoalStatus::Superseded
        }) {
            g.uid = job.goal_uid;
        }
    }
}
pub(super) fn handle_suspended_receipt<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &mut State,
    mut job: Job,
    e: &Event,
) -> Result<(), HostError> {
    let flight = job.flight.take().ok_or_else(bad)?;
    let raw = text(e, "outcome_json")?;
    if raw.len() > 8192 {
        return Err(HostError::ResourceExhausted);
    }
    let receipt: Value = serde_json::from_str(raw).map_err(|_| bad())?;
    let valid = receipts::valid_source_status(&flight.op, job.parcel_workers, &receipt);
    let cancelled = receipt["result"]["status"] == "cancelled";
    let index = s
        .goal_stack
        .iter()
        .rposition(|p| p.goal_uid == flight.from_goal_uid);
    let before = index
        .map(|i| &s.goal_stack[i].before_receipt)
        .unwrap_or(&job.before_receipt);
    // Cancellation is not a failed prediction. Only a valid done receipt can verify.
    let verified = valid
        && receipt["result"]["status"] == "done"
        && receipts::verify(&mut s.fast_policy, &flight, before, &receipt)?;
    let mut row = knowledge::failure_row(
        &flight.id,
        &flight.op,
        &flight.args_json,
        cancelled || !valid,
        &receipt,
        s.observation.as_deref(),
    );
    row["verified"] = json!(verified);
    if let Some(i) = index {
        if cancelled || !valid {
            goal_memory::record_partial_by_uid(
                &mut s.goals,
                &job.correlation,
                &flight.op,
                &flight.args_json,
                &receipt,
                flight.from_goal_uid,
            );
        } else {
            goal_memory::record_receipt_by_uid(
                &mut s.goals,
                &job.correlation,
                &flight.op,
                &flight.args_json,
                false,
                receipts::receipt_complete(&row),
                &receipt,
                flight.from_goal_uid,
            );
        }
        let p = &mut s.goal_stack[i];
        p.before_receipt = receipt.clone();
        p.last_done = verified.then(|| (flight.op.clone(), flight.args_json.clone()));
        p.receipts.push(row.to_string());
        receipts::compact_evidence(&mut p.receipts);
    }
    // Keep historical superseding semantics: non-cancelled physical evidence also
    // grounds P1, but cannot satisfy P1's completion or ledger accounting.
    if !cancelled && is_non_follow_mutating(&flight.op, &flight.args_json) {
        row["superseded"] = json!(true);
        job.receipts.push(row.to_string());
        receipts::compact_evidence(&mut job.receipts);
    }
    if !valid {
        say(
            ctx,
            &mut s.recent_turns,
            "I couldn't confirm the interrupted work. I'll keep that uncertainty in mind.",
            &job.correlation,
        )?;
    }
    if job.rounds >= MAX_ROUNDS {
        clear(s, false);
        report(ctx, &job, "bounded")?;
        s.settled = Some(job);
    } else {
        request(ctx, &mut job, s)?;
        report(ctx, &job, "planning")?;
        s.active = Some(job);
    }
    Ok(())
}
pub(super) fn finish_resume_answer<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &mut State,
    mut job: Job,
    decision: &Decision,
) -> Result<(), HostError> {
    if let Some(reply) = &decision.reply {
        if job.last_reply.as_ref() != Some(reply) {
            say(ctx, &mut s.recent_turns, reply, &job.correlation)?;
        }
    }
    goal_memory::mark_completed_by_uid(&mut s.goals, &job.correlation, job.goal_uid);
    report(ctx, &job, "answered")?;
    if !pop_resume(s, &mut job) {
        return Ok(());
    }
    if job.rounds >= MAX_ROUNDS {
        clear(s, false);
        report(ctx, &job, "bounded")?;
        s.settled = Some(job);
        return Ok(());
    }
    request(ctx, &mut job, s)?;
    report(ctx, &job, "planning")?;
    emit(
        ctx,
        "product.thought",
        json!({"text":"Resuming the suspended goal.","goal_title":job.active_request}),
        &job.correlation,
    )?;
    s.active = Some(job);
    Ok(())
}
