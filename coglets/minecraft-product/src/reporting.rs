//! Action emission, spoken replies, receipt classification and mission reports.
use super::*;

pub(super) fn emit<H: Host>(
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
pub(super) fn say<H: Host>(ctx: &mut Context<'_, H>, reply: &str, corr: &str) -> Result<(), HostError> {
    if !reply.is_empty() {
        emit(ctx, "face.say", json!({"text":reply}), corr)?;
    }
    Ok(())
}
/// Reconciled single-mission progress: `mission` is the owner request's correlation id, and
/// terminal statuses (`done`, `failed`) are never followed by another report. Progress counts
/// exact adapter receipts (`done`) against rounds requested; not proof of physical completion.
pub fn intent_status(status: &str) -> (&'static str, &'static str) {
    match status {
        "planning" => ("working", "planning"),
        "working" => ("working", "acting"),
        "uncertain" => ("needs_help", "unconfirmed"),
        "answered" => ("done", "answered"),
        "needs_help" => ("needs_help", "needs help"),
        _ => ("failed", "stopped"),
    }
}
pub(super) fn receipt_done(row: &Value) -> bool {
    matches!(row["outcome"]["source"].as_str(), Some("adapter" | "coordinator")) && row["outcome"]["result"]["status"] == "done"
}
/// A composite that skipped cells left part of the request unconfirmed (`done`, not complete).
pub(super) fn receipt_complete(row: &Value) -> bool {
    let truncated = row["outcome"]["truncated"] == true;
    let skipped = row["outcome"]["result"]["evidence"]["skipped"].as_array();
    receipt_done(row)
        && match skipped {
            // A truncated projection keeps only a prefix, so only an empty list proves nothing skipped.
            Some(list) if truncated => list.is_empty(),
            // Cells already satisfied (already air / outside a clear filter) are not unfinished work.
            Some(list) => list.iter().all(|cell| matches!(cell["code"].as_str(), Some("already_air" | "filtered"))),
            None => {
                let composite = matches!(row["op"].as_str(), Some("mc.fill_area" | "mc.clear_area" | "mc.blueprint"));
                !(composite && truncated)
            }
        }
}

pub(super) fn completion_status(job: &Job, reply: &str, disposition: Option<Disposition>) -> &'static str {
    let receipts = || {
        job.receipts
            .iter()
            .map(|raw| serde_json::from_str::<Value>(raw).unwrap_or(Value::Null))
    };
    let done = match disposition {
        Some(Disposition::NeedsHelp) => false,
        // Done is always spoken (a silent reply is never a completion). A retried action
        // (same op and args) is judged by its latest receipt; an unretried failure blocks.
        Some(Disposition::Done) => !reply.trim().is_empty() && {
            let mut latest: Vec<(String, bool)> = Vec::new();
            for row in receipts() {
                let key = format!("{}\u{0}{}", row["op"], row["args_json"]);
                let ok = receipt_complete(&row);
                match latest.iter_mut().find(|(k, _)| *k == key) {
                    Some(slot) => slot.1 = ok,
                    None => latest.push((key, ok)),
                }
            }
            latest.iter().all(|(_, ok)| *ok)
        },
        // Completion is a structured planner claim, never inferred from receipts.
        None => false,
    };
    if done { "answered" } else { "needs_help" }
}

pub(super) fn report<H: Host>(ctx: &mut Context<'_, H>, job: &Job, status: &str) -> Result<(), HostError> {
    let (intent_status, phase) = intent_status(status);
    let intent: String = job.intent.chars().take(256).collect();
    let done = job
        .receipts
        .iter()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .filter(receipt_done)
        .count();
    // A terminal `done` reads as complete, not "0/1 steps", for an answer-only mission.
    let total = job.rounds.max(job.receipts.len() as u64);
    let done = if intent_status == "done" { total.max(done as u64) } else { done as u64 };
    emit(
        ctx,
        "product.report",
        json!({"status":status,"rounds":job.rounds,"receipts":job.receipts.len(),
            "mission":job.correlation,"intent":intent,"intent_status":intent_status,
            "progress":{"done":done,"total":total,"unit":"steps","phase":phase}}),
        &job.correlation,
    )?;
    Ok(())
}
pub(super) fn is_world_state(wire: &str) -> bool {
    serde_json::from_str::<Value>(wire).is_ok_and(|value| value["method"] == "mc.state")
}
