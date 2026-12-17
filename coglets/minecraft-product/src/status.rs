//! Mission status vocabulary and planner-claim completion judgement.
use crate::{Disposition, Job};
use crate::receipts::receipt_complete;
use serde_json::Value;

/// Reconciled single-mission progress: `mission` is the owner request's correlation id, and
/// terminal statuses (`done`, `failed`) are never followed by another report. Progress counts
/// exact adapter receipts (`done`) against rounds requested; not proof of physical completion.
pub fn intent_status(status: &str) -> (&'static str, &'static str) {
    match status {
        "planning" => ("working", "planning"),
        "steering" => ("working", "steering"),
        "working" => ("working", "acting"),
        "uncertain" => ("needs_help", "unconfirmed"),
        "answered" => ("done", "answered"),
        "needs_help" => ("needs_help", "needs help"),
        _ => ("failed", "stopped"),
    }
}
pub(crate) fn completion_status(job: &Job, reply: &str, disposition: Option<Disposition>) -> &'static str {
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
                if row["superseded"] == true {
                    continue;
                }
                let args_key = row["args_hash"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| crate::receipts::fnv1a_hex(row["args_json"].as_str().unwrap_or("")));
                let key = format!("{}\u{0}{args_key}", row["op"]);
                let ok = receipt_complete(&row);
                match latest.iter_mut().find(|(k, _)| *k == key) {
                    Some(slot) => slot.1 = ok,
                    None => latest.push((key, ok)),
                }
            }
            latest.iter().all(|(_, ok)| *ok) && (job.build_plan.is_none() || receipts().any(|row| constructed(&row)))
        },
        // Completion is a structured planner claim, never inferred from receipts.
        None => false,
    };
    if done { "answered" } else { "needs_help" }
}

/// A planned (new-build) job is only complete with a verified placement receipt that changed the
/// world. Queries, stops, moves and zero-change placements are not fresh construction (#956).
fn constructed(row: &Value) -> bool {
    row["superseded"] != true
        && matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program"))
        && receipt_complete(row)
        && row["outcome"]["result"]["evidence"]["changed"].as_array().is_none_or(|c| !c.is_empty())
}
