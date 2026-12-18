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
            latest.iter().all(|(_, ok)| *ok) && job.construction_required.is_some()
                && (job.construction_required == Some(false) || receipts().any(|row| constructed(&row)))
        },
        // Completion is a structured planner claim, never inferred from receipts.
        None => false,
    };
    if done { "answered" } else { "needs_help" }
}

/// A construction-required job is only complete with a verified placement receipt that changed the
/// world. Queries, stops, moves and zero-change placements are not fresh construction (#956).
pub(crate) fn constructed(row: &Value) -> bool {
    row["superseded"] != true
        && matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program"))
        && row["verified"] == true
        && receipt_complete(row)
        && (row["construction_changed"] == true || row["outcome"]["result"]["evidence"]["changed"]
            .as_array().is_some_and(|cells| !cells.is_empty() && cells.iter().all(|cell|
                ["x", "y", "z"].iter().all(|axis| cell["pos"][axis].as_i64().is_some()))))
}

/// #987: a spoken `done` for a Christmas tree is only accepted when verified construction receipts
/// already contain a trunk and at least three foliage tiers reaching all four cardinal directions
/// around it (the independent verifier's layered-foliage rule). Returns the missing-evidence reason.
/// Conservative: unknown (summarized actor program) evidence never blocks.
pub(crate) fn tree_foliage_gap(job: &Job) -> Option<String> {
    let intent = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if job.construction_required == Some(false) || !(intent.contains("christmas tree") || intent.contains("xmas tree")) {
        return None;
    }
    let (mut logs, mut leaves): (Vec<[i64; 3]>, Vec<[i64; 3]>) = (vec![], vec![]);
    for row in job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok()) {
        if !constructed(&row) { continue; }
        let args: Value = row["args_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
        match row["op"].as_str() {
            Some("actor.assign_program") => {
                if args["summarized"] == true { return None; }
                for step in args["params"]["steps"].as_array().into_iter().flatten() {
                    collect_tree_cells(step["op"].as_str().unwrap_or(""), &step["args"], &mut logs, &mut leaves);
                }
            }
            Some(op) => collect_tree_cells(op, &args, &mut logs, &mut leaves),
            None => {}
        }
    }
    let Some(base) = logs.iter().min_by_key(|c| c[1]).copied() else {
        return Some("no confirmed spruce_log trunk".into());
    };
    let (x, z) = (base[0], base[2]);
    let trunk: Vec<i64> = logs.iter().filter(|c| c[0] == x && c[2] == z).map(|c| c[1]).collect();
    let (bottom, top) = (*trunk.iter().min()?, *trunk.iter().max()?);
    let mut tiers = 0;
    let mut weak = Vec::new();
    let mut levels: Vec<i64> = leaves.iter().map(|c| c[1]).filter(|y| (bottom..=top).contains(y)).collect();
    levels.sort_unstable();
    levels.dedup();
    for y in levels {
        let cells: Vec<&[i64; 3]> = leaves.iter().filter(|c| c[1] == y && !(c[0] == x && c[2] == z)).collect();
        if cells.len() < 4 { continue; }
        let reach = |dx: i64, dz: i64| cells.iter().any(|c| (c[0] - x).signum() == dx && (c[2] - z).signum() == dz);
        if [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().all(|&(dx, dz)| reach(dx, dz)) { tiers += 1; } else { weak.push(y); }
    }
    (tiers < 3).then(|| format!("only {tiers} confirmed spruce_leaves tier(s) reach all four cardinal directions around the trunk at x={x},z={z} (y {bottom}..{top}); lopsided heights: {weak:?}"))
}

fn collect_tree_cells(op: &str, args: &Value, logs: &mut Vec<[i64; 3]>, leaves: &mut Vec<[i64; 3]>) {
    let int = |k: &str| args[k].as_i64();
    let block = args["block"].as_str().unwrap_or("");
    let target = if block.ends_with("spruce_log") { logs } else if block.ends_with("spruce_leaves") { leaves } else { return };
    let (Some(x), Some(y), Some(z)) = (int("x"), int("y"), int("z")) else { return };
    match op {
        "mc.place" => target.push([x, y, z]),
        "mc.fill_area" => {
            let (x2, y2, z2) = (int("x2").unwrap_or(x), int("y2").unwrap_or(y), int("z2").unwrap_or(z));
            let (lo, hi) = ([x.min(x2), y.min(y2), z.min(z2)], [x.max(x2), y.max(y2), z.max(z2)]);
            if (0..3).any(|i| hi[i] - lo[i] > 32) { return; }
            let hollow = args["hollow"] == true;
            for cx in lo[0]..=hi[0] { for cy in lo[1]..=hi[1] { for cz in lo[2]..=hi[2] {
                let edge = [cx, cy, cz].iter().enumerate().any(|(i, v)| *v == lo[i] || *v == hi[i]);
                if !hollow || edge { target.push([cx, cy, cz]); }
            } } }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_verified_current_positive_changes_survive_repeated_compaction() {
        for changes in [Value::Null, json!([]), json!("placed"), json!([null]),
            json!([{"pos":{"x":1,"y":70,"z":0}}])] {
            let positive = changes.is_array() && changes[0].is_object();
            let row = json!({"op":"mc.place","args_json":"{}","verified":true,
                "outcome":{"source":"adapter","result":{"status":"done","evidence":{"changed":changes}}}});
            let mut receipts = vec![row.to_string(); crate::FULL_RECEIPTS + 1];
            for _ in 0..3 {
                crate::receipts::compact_evidence(&mut receipts);
                let compact: Value = serde_json::from_str(&receipts[0]).unwrap();
                assert_eq!(constructed(&compact), positive);
                assert!(compact["outcome"]["result"]["evidence"]["changed"].is_null());
            }
            for invalid in [json!({"superseded":true}), json!({"verified":false}),
                json!({"op":"mc.goto"}), json!({"outcome":{"source":"adapter","result":{"status":"done"}}})] {
                let mut invalid_row = row.clone();
                for (key, value) in invalid.as_object().unwrap() { invalid_row[key] = value.clone(); }
                assert!(!constructed(&invalid_row));
            }
        }
    }
}
