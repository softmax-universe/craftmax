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
/// Max times a completion claim missing requested building features is bounced back (#1017).
const MAX_FEATURE_NUDGES: u64 = 2;

/// A `done` claim for a furnished building whose requested features were never placed continues
/// the run (bounded) instead of settling as answered (#1017).
pub(crate) fn needs_feature_nudge(job: &Job, disposition: Option<&Disposition>) -> bool {
    matches!(disposition, Some(Disposition::Done))
        && job.feature_nudges < MAX_FEATURE_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && !crate::requirements::missing(job).is_empty()
}


/// Max times a no-construction completion claim is bounced back to the planner (#1010).
const MAX_UNBUILT_NUDGES: u64 = 2;

/// True when the planner claims completion of a construction request after only inspection
/// (query, Stop, move receipts) and never attempted a placement. The run continues instead of
/// settling unbuilt (#1010); attempted-but-unchanged placements keep settling as `needs_help`.
pub(crate) fn needs_construction_nudge(job: &Job, disposition: Option<&Disposition>) -> bool {
    let rows = job.parsed_receipts();
    job.construction_required == Some(true)
        && !matches!(disposition, Some(Disposition::NeedsHelp))
        && job.unbuilt_nudges < MAX_UNBUILT_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && rows.iter().any(|row| !row.is_null())
        && !rows.iter().any(|row| matches!(row["op"].as_str(),
            Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run")))
}
fn is_air_block(block: Option<&str>) -> bool {
    matches!(block, Some("air" | "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"))
}

fn dig_target(row: &Value) -> Option<[i64; 3]> {
    let args: Value = serde_json::from_str(row["args_json"].as_str()?).ok()?;
    Some([args["x"].as_i64()?, args["y"].as_i64()?, args["z"].as_i64()?])
}

fn is_target_changed_dig(row: &Value) -> bool {
    let result = &row["outcome"]["result"];
    row["op"] == "mc.dig"
        && row["outcome"]["source"] == "adapter"
        && ((result["status"] == "rejected" && result["code"] == "target_changed")
            || (result["status"] == "failed"
                && result["code"] == "interrupted"
                && result["note"] == "target_changed"
                && result["evidence"]["changed"].as_array().is_none_or(Vec::is_empty)))
}

fn row_dig_cleared_cells(row: &Value) -> Vec<[i64; 3]> {
    if row["op"] != "mc.dig" || row["superseded"] == true || row["verified"] != true || !receipt_complete(row) {
        return Vec::new();
    }
    let mut cells: Vec<[i64; 3]> = dig_target(row).into_iter().collect();
    let evidence = &row["outcome"]["result"]["evidence"];
    for cell in evidence["changed"].as_array().into_iter().flatten() {
        if is_air_block(cell["to"].as_str()) {
            if let (Some(x), Some(y), Some(z)) = (cell["pos"]["x"].as_i64(), cell["pos"]["y"].as_i64(), cell["pos"]["z"].as_i64()) {
                if !cells.contains(&[x, y, z]) { cells.push([x, y, z]); }
            }
        }
    }
    for cell in evidence["cleared_cells"].as_array().into_iter().flatten() {
        if let (Some(x), Some(y), Some(z)) = (cell[0].as_i64(), cell[1].as_i64(), cell[2].as_i64()) {
            if !cells.contains(&[x, y, z]) { cells.push([x, y, z]); }
        }
    }
    cells
}

fn placement_invalidates_cells(row: &Value) -> bool {
    matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run"))
        && row["outcome"]["result"]["status"] != "rejected"
}

fn later_dig_resolves(rows: &[&Value], from: usize, [tx, ty, tz]: [i64; 3]) -> bool {
    for later in &rows[from + 1..] {
        if placement_invalidates_cells(later) {
            return false;
        }
        if row_dig_cleared_cells(later).iter().any(|&[cx, cy, cz]| cx == tx && cz == tz && (cy - ty).abs() <= 1) {
            return true;
        }
    }
    false
}

pub(crate) fn completion_status(job: &Job, reply: &str, disposition: Option<Disposition>) -> &'static str {
    let receipts = job.parsed_receipts();
    let done = match disposition {
        Some(Disposition::NeedsHelp) => false,
        // Done is always spoken. Retries use the latest receipt, except a target_changed dig
        // already cleared (e.g., upper half of a 2-tall plant) or resolved by a subsequent column dig.
        Some(Disposition::Done) => !reply.trim().is_empty() && {
            let rows: Vec<&Value> = receipts.iter().filter(|row| row["superseded"] != true).collect();
            let mut cleared_cells: Vec<[i64; 3]> = Vec::new();
            let mut latest: Vec<(String, bool, bool)> = Vec::new();
            for (idx, &row) in rows.iter().enumerate() {
                if placement_invalidates_cells(row) {
                    cleared_cells.clear();
                    for (k, _, verified) in &mut latest {
                        if k.starts_with("mc.dig\u{0}") {
                            *verified = false;
                        }
                    }
                }
                let op = row["op"].as_str().unwrap_or("");
                let args_key = row["args_hash"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| crate::receipts::fnv1a_hex(row["args_json"].as_str().unwrap_or("")));
                let parsed = row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok());
                let args_key = if op == "actor.assign_program" && parsed.as_ref().is_some_and(|p| p["program"] == "build_plan") {
                    "build_plan".to_owned()
                } else { args_key };
                let key = format!("{op}\u{0}{args_key}");
                let ok = receipt_complete(row);
                let duplicate_dig = is_target_changed_dig(row);
                let resolved_dig = duplicate_dig
                    && dig_target(row).is_some_and(|cell| cleared_cells.contains(&cell) || later_dig_resolves(&rows, idx, cell));
                if ok {
                    for cell in row_dig_cleared_cells(row) {
                        if !cleared_cells.contains(&cell) { cleared_cells.push(cell); }
                    }
                }
                let verified = ok && row["verified"] == true;
                match latest.iter_mut().find(|(k, _, _)| *k == key) {
                    Some(slot) if duplicate_dig && slot.1 && slot.2 => {},
                    Some(_) if resolved_dig => {},
                    Some(slot) => { slot.1 = ok; slot.2 = verified; },
                    None if resolved_dig => { latest.push((key, true, false)); },
                    None => latest.push((key, ok, verified)),
                }
            }
            latest.iter().all(|(_, ok, _)| *ok) && job.construction_required.is_some()
                && crate::requirements::missing(job).is_empty()
                && (job.construction_required == Some(false) || receipts.iter().any(constructed))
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
        && matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run"))
        && row["verified"] == true
        && receipt_complete(row)
        && (row["construction_changed"] == true || row["outcome"]["result"]["evidence"]["changed"]
            .as_array().is_some_and(|cells| !cells.is_empty() && cells.iter().all(|cell|
                ["x", "y", "z"].iter().all(|axis| cell["pos"][axis].as_i64().is_some()))
                && (row["op"] != "skill.run" || cells.iter().any(|cell| cell["to"].as_str()
                    .is_some_and(|block| !matches!(block, "air" | "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air") && !block.is_empty())))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn duplicate_dig_exception_requires_exact_verified_success_and_no_other_failure() {
        let success = json!({"op":"mc.dig","args_json":"{\"x\":1,\"y\":91,\"z\":-35}","verified":true,
            "outcome":{"source":"adapter","result":{"status":"done","code":"broken"}}});
        let mut duplicate = success.clone();
        duplicate["verified"] = json!(false);
        duplicate["outcome"]["result"] = json!({"status":"rejected","code":"target_changed"});
        let check = |rows: Vec<Value>| {
            let job: Job = serde_json::from_value(json!({"correlation":"test","intent":"Harvest that",
                "rounds":2,"receipts":rows.iter().map(Value::to_string).collect::<Vec<_>>(),
                "construction_required":false})).unwrap();
            completion_status(&job, "Done.", Some(Disposition::Done))
        };
        assert_eq!(check(vec![success.clone(), duplicate.clone(), duplicate.clone()]), "answered");
        assert_eq!(check(vec![duplicate.clone()]), "needs_help");
        for invalid in [json!({"verified":false}), json!({"verified":null}), json!({"superseded":true}),
            json!({"args_json":"{\"x\":2,\"y\":91,\"z\":-35}"})] {
            let mut prior = success.clone();
            for (key, value) in invalid.as_object().unwrap() { prior[key] = value.clone(); }
            assert_eq!(check(vec![prior, duplicate.clone()]), "needs_help");
        }
        for code in ["not_in_claim", "out_of_reach", "timeout"] {
            let mut failed = duplicate.clone();
            failed["outcome"]["result"]["code"] = json!(code);
            assert_eq!(check(vec![success.clone(), failed.clone()]), "needs_help");
            assert_eq!(check(vec![success.clone(), failed, duplicate.clone()]), "needs_help");
        }
        for op in ["mc.place", "mc.goto"] {
            let mut prior = success.clone(); prior["op"] = json!(op);
            let mut failed = duplicate.clone(); failed["op"] = json!(op);
            assert_eq!(check(vec![prior, failed]), "needs_help");
        }
        assert_eq!(check(vec![duplicate, success]), "answered", "successful retry still wins");
    }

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

    #[test]
    fn target_changed_dig_accepts_two_tall_clears_and_column_retry_without_weakening_failures() {
        let check = |mut rows: Vec<Value>, compact: bool| {
            let mut receipts: Vec<String> = rows.drain(..).map(|v| v.to_string()).collect();
            if compact { crate::receipts::compact_evidence(&mut receipts); }
            let job: Job = serde_json::from_value(json!({"correlation":"test","intent":"Pick all flowers",
                "rounds":2,"receipts":receipts,"construction_required":false})).unwrap();
            completion_status(&job, "Done.", Some(Disposition::Done))
        };
        let dig_ok = |x: i64, y: i64, z: i64, changed: Vec<Value>| json!({
            "op":"mc.dig","args_json":json!({"x":x,"y":y,"z":z}).to_string(),"verified":true,
            "outcome":{"source":"adapter","result":{"status":"done","code":"broken","evidence":{"changed":changed}}}
        });
        let changed_air = |x: i64, y: i64, z: i64| json!({"pos":{"x":x,"y":y,"z":z},"to":"minecraft:air"});
        let dig_rejected = |x: i64, y: i64, z: i64| json!({
            "op":"mc.dig","args_json":json!({"x":x,"y":y,"z":z}).to_string(),"verified":false,
            "outcome":{"source":"adapter","result":{"status":"rejected","code":"target_changed"}}
        });
        let dig_interrupted = |x: i64, y: i64, z: i64, note: &str| json!({
            "op":"mc.dig","args_json":json!({"x":x,"y":y,"z":z}).to_string(),"verified":false,
            "outcome":{"source":"adapter","result":{"status":"failed","code":"interrupted","note":note}}
        });
        let bottom = dig_ok(-14, 87, 5, vec![changed_air(-14, 87, 5), changed_air(-14, 88, 5)]);
        let top_dup = dig_rejected(-14, 88, 5);
        // Compaction keeps cleared_cells on `bottom` even after FULL_RECEIPTS newer rows.
        assert_eq!(check(vec![bottom.clone(), top_dup.clone(), dig_ok(0,87,0,vec![]), dig_ok(1,87,0,vec![]), dig_ok(2,87,0,vec![])], true), "answered");
        // Intervening placement clears prior cleared_cells AND duplicate-dig bypasses (both
        // different-cell and same-cell), while never erasing an earlier unrecovered dig failure.
        let place = json!({"op":"mc.place","args_json":"{\"x\":-14,\"y\":88,\"z\":5,\"block\":\"minecraft:dirt\"}","verified":true,"outcome":{"source":"adapter","result":{"status":"done","code":"placed"}}});
        assert_eq!(check(vec![bottom.clone(), place.clone(), top_dup], false), "needs_help");
        assert_eq!(check(vec![bottom, place.clone(), dig_rejected(-14, 87, 5)], false), "needs_help");
        assert_eq!(check(vec![dig_interrupted(-11, 87, 7, "out_of_reach"), place], false), "needs_help");
        // Off-by-1 column interrupted/target_changed recovers when (x, y+1, z) succeeds cleanly.
        assert_eq!(check(vec![dig_interrupted(-11, 87, 7, "target_changed"), dig_ok(-11, 88, 7, vec![changed_air(-11, 88, 7)])], false), "answered");
        // Unrecovered interrupted/target_changed, non-column dig, or other interrupted code stays needs_help.
        assert_eq!(check(vec![dig_interrupted(-11, 87, 7, "target_changed")], false), "needs_help");
        assert_eq!(check(vec![dig_interrupted(-11, 87, 7, "target_changed"), dig_ok(-10, 87, 7, vec![])], false), "needs_help");
        assert_eq!(check(vec![dig_interrupted(-11, 87, 7, "out_of_reach"), dig_ok(-11, 88, 7, vec![])], false), "needs_help");
    }
}
