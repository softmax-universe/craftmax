//! Action emission and `product.report` helpers shared by the product policy.
use crate::receipts::receipt_done;
use crate::steering::STEER_REPLACE;
use crate::{ID, Job, TurnRecord, bad, clip_chars, intent_status, push_turn};
use coglet_guest_rust::{Action, Context, Host, HostError};
use serde_json::{Value, json};

pub(crate) fn emit<H: Host>(
    ctx: &mut Context<'_, H>,
    cap: &str,
    args: Value,
    corr: &str,
) -> Result<String, HostError> {
    let id = ctx.next_id()?;
    // Action payloads here contain only strings, integers and maps. Minecraft
    // receipts/observations remain opaque JSON, preserving fractional positions.
    let action: Action = serde_json::from_value(json!({"id":id,"coglet":ID,
        "capability":cap,"args":args,"correlation_id":corr,
        "deadline":ctx.logical_time.checked_add(30_000_000).ok_or_else(bad)?}))
    .map_err(|_| bad())?;
    ctx.emit(&action)?;
    Ok(id)
}
pub(crate) fn say<H: Host>(
    ctx: &mut Context<'_, H>,
    turns: &mut Vec<TurnRecord>,
    reply: &str,
    corr: &str,
) -> Result<(), HostError> {
    if !reply.is_empty() {
        emit(ctx, "face.say", json!({"text":reply}), corr)?;
        push_turn(turns, "assistant", reply, None);
    }
    Ok(())
}
pub(crate) fn report<H: Host>(
    ctx: &mut Context<'_, H>,
    job: &Job,
    status: &str,
) -> Result<(), HostError> {
    report_with_goal(ctx, job, status, None, None)
}
// Reuse progress metadata on existing action/thought events, without extra reports.
pub(crate) fn mission_progress(job: &Job, phase: &str) -> Value {
    let done = job
        .receipts
        .iter()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .filter(receipt_done)
        .count();
    json!({"done":done,"total":job.rounds.max(job.receipts.len() as u64),"unit":"steps","phase":phase})
}
pub(crate) fn report_with_goal<H: Host>(
    ctx: &mut Context<'_, H>,
    job: &Job,
    status: &str,
    goal_status: Option<&str>,
    reason: Option<&str>,
) -> Result<(), HostError> {
    let (intent_status, phase) = intent_status(status);
    let intent: String = job
        .intent
        .rsplit(STEER_REPLACE)
        .next()
        .unwrap_or(&job.intent)
        .chars()
        .take(256)
        .collect();
    let done = job
        .receipts
        .iter()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .filter(receipt_done)
        .count();
    // A terminal `done` reads as complete, not "0/1 steps", for an answer-only mission.
    let total = job.rounds.max(job.receipts.len() as u64);
    let done = if intent_status == "done" {
        total.max(done as u64)
    } else {
        done as u64
    };
    let mut payload = json!({"status":status,"rounds":job.rounds,"receipts":job.receipts.len(),
        "mission":job.correlation,"intent":intent,"intent_status":intent_status,
        "progress":{"done":done,"total":total,"unit":"steps","phase":phase}});
    if let Some(value) = goal_status {
        payload["goal_status"] = json!(value);
    }
    if let Some(value) = reason {
        payload["reason"] = json!(value);
    }
    if status == "refused" {
        if let Some(r) = job
            .validation_errors
            .last()
            .and_then(|v| v["reason"].as_str())
        {
            payload["reason"] = json!(clip_chars(r, 240));
        }
    }
    emit(ctx, "product.report", payload, &job.correlation)?;
    Ok(())
}
pub(crate) fn is_world_state(wire: &str) -> bool {
    serde_json::from_str::<Value>(wire).is_ok_and(|value| value["method"] == "mc.state")
}
