//! Mission status vocabulary and planner-claim completion judgement.
use crate::receipts::receipt_complete;
use crate::{Disposition, Job};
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
    let rows: Vec<Value> = job
        .receipts
        .iter()
        .filter_map(|raw| serde_json::from_str(raw).ok())
        .collect();
    job.construction_required == Some(true)
        && !matches!(disposition, Some(Disposition::NeedsHelp))
        && job.unbuilt_nudges < MAX_UNBUILT_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && !rows.is_empty()
        && !rows.iter().any(|row| {
            matches!(
                row["op"].as_str(),
                Some(
                    "mc.place"
                        | "mc.fill_area"
                        | "mc.blueprint"
                        | "actor.assign_program"
                        | "skill.run"
                )
            )
        })
}
pub(crate) fn completion_status(
    job: &Job,
    reply: &str,
    disposition: Option<Disposition>,
) -> &'static str {
    let receipts = || {
        job.receipts
            .iter()
            .map(|raw| serde_json::from_str::<Value>(raw).unwrap_or(Value::Null))
    };
    let done = match disposition {
        Some(Disposition::NeedsHelp) => false,
        // Done is always spoken. Retries use the latest receipt, except a redundant
        // dig target_changed cannot erase a prior verified success for that exact action.
        Some(Disposition::Done) => {
            !reply.trim().is_empty() && {
                let mut latest: Vec<(String, bool, bool)> = Vec::new();
                for row in receipts() {
                    if row["superseded"] == true {
                        continue;
                    }
                    let args_key =
                        row["args_hash"]
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| {
                                crate::receipts::fnv1a_hex(row["args_json"].as_str().unwrap_or(""))
                            });
                    let parsed = row["args_json"]
                        .as_str()
                        .and_then(|s| serde_json::from_str::<Value>(s).ok());
                    let args_key = if row["op"] == "actor.assign_program"
                        && parsed
                            .as_ref()
                            .is_some_and(|p| p["program"] == "build_plan")
                    {
                        "build_plan".to_owned()
                    } else {
                        args_key
                    };
                    let key = format!("{}\u{0}{args_key}", row["op"]);
                    let ok = receipt_complete(&row);
                    let duplicate_dig = row["op"] == "mc.dig"
                        && row["outcome"]["source"] == "adapter"
                        && row["outcome"]["result"]["status"] == "rejected"
                        && row["outcome"]["result"]["code"] == "target_changed";
                    let verified = ok && row["verified"] == true;
                    match latest.iter_mut().find(|(k, _, _)| *k == key) {
                        Some(slot) if duplicate_dig && slot.1 && slot.2 => {}
                        Some(slot) => {
                            slot.1 = ok;
                            slot.2 = verified;
                        }
                        None => latest.push((key, ok, verified)),
                    }
                }
                latest.iter().all(|(_, ok, _)| *ok)
                    && job.construction_required.is_some()
                    && crate::requirements::missing(job).is_empty()
                    && (job.construction_required == Some(false)
                        || receipts().any(|row| constructed(&row)))
            }
        }
        // Completion is a structured planner claim, never inferred from receipts.
        None => false,
    };
    if done { "answered" } else { "needs_help" }
}

/// A construction-required job is only complete with a verified placement receipt that changed the
/// world. Queries, stops, moves and zero-change placements are not fresh construction (#956).
pub(crate) fn constructed(row: &Value) -> bool {
    row["superseded"] != true
        && matches!(
            row["op"].as_str(),
            Some(
                "mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run"
            )
        )
        && row["verified"] == true
        && receipt_complete(row)
        && (row["construction_changed"] == true
            || row["outcome"]["result"]["evidence"]["changed"]
                .as_array()
                .is_some_and(|cells| {
                    !cells.is_empty()
                        && cells.iter().all(|cell| {
                            ["x", "y", "z"]
                                .iter()
                                .all(|axis| cell["pos"][axis].as_i64().is_some())
                        })
                        && (row["op"] != "skill.run"
                            || cells.iter().any(|cell| {
                                cell["to"].as_str().is_some_and(|block| {
                                    !matches!(
                                        block,
                                        "air"
                                            | "minecraft:air"
                                            | "minecraft:cave_air"
                                            | "minecraft:void_air"
                                    ) && !block.is_empty()
                                })
                            }))
                }))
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
            let job: Job =
                serde_json::from_value(json!({"correlation":"test","intent":"Harvest that",
                "rounds":2,"receipts":rows.iter().map(Value::to_string).collect::<Vec<_>>(),
                "construction_required":false}))
                .unwrap();
            completion_status(&job, "Done.", Some(Disposition::Done))
        };
        assert_eq!(
            check(vec![success.clone(), duplicate.clone(), duplicate.clone()]),
            "answered"
        );
        assert_eq!(check(vec![duplicate.clone()]), "needs_help");
        for invalid in [
            json!({"verified":false}),
            json!({"verified":null}),
            json!({"superseded":true}),
            json!({"args_json":"{\"x\":2,\"y\":91,\"z\":-35}"}),
        ] {
            let mut prior = success.clone();
            for (key, value) in invalid.as_object().unwrap() {
                prior[key] = value.clone();
            }
            assert_eq!(check(vec![prior, duplicate.clone()]), "needs_help");
        }
        for code in ["not_in_claim", "out_of_reach", "timeout"] {
            let mut failed = duplicate.clone();
            failed["outcome"]["result"]["code"] = json!(code);
            assert_eq!(check(vec![success.clone(), failed.clone()]), "needs_help");
            assert_eq!(
                check(vec![success.clone(), failed, duplicate.clone()]),
                "needs_help"
            );
        }
        for op in ["mc.place", "mc.goto"] {
            let mut prior = success.clone();
            prior["op"] = json!(op);
            let mut failed = duplicate.clone();
            failed["op"] = json!(op);
            assert_eq!(check(vec![prior, failed]), "needs_help");
        }
        assert_eq!(
            check(vec![duplicate, success]),
            "answered",
            "successful retry still wins"
        );
    }

    #[test]
    fn only_verified_current_positive_changes_survive_repeated_compaction() {
        for changes in [
            Value::Null,
            json!([]),
            json!("placed"),
            json!([null]),
            json!([{"pos":{"x":1,"y":70,"z":0}}]),
        ] {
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
            for invalid in [
                json!({"superseded":true}),
                json!({"verified":false}),
                json!({"op":"mc.goto"}),
                json!({"outcome":{"source":"adapter","result":{"status":"done"}}}),
            ] {
                let mut invalid_row = row.clone();
                for (key, value) in invalid.as_object().unwrap() {
                    invalid_row[key] = value.clone();
                }
                assert!(!constructed(&invalid_row));
            }
        }
    }
}
