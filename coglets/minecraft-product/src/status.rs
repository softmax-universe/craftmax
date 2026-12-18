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

/// (requested word, registry-id fragments in a placement that satisfy it). A cottage that was
/// only cleared and floored/walled must not settle as done: the independent verifier refuses it
/// for a missing roof/door/windows/bed/table/chairs (#1017).
const FURNISHINGS: [(&str, &[&str]); 5] = [
    ("door", &["_door"]),
    ("window", &["glass"]),
    ("bed", &["_bed"]),
    ("table", &["table", "_slab", "_fence"]),
    ("chair", &["_stairs"]),
];

/// Requested furnishings of a building intent that no verified placement receipt names yet.
pub(crate) fn missing_building_features(job: &Job) -> Vec<&'static str> {
    let intent = job.intent.to_lowercase();
    // Whole words only ("outdoor" is not a door, "bedroom" is not a bed).
    let words: Vec<&str> = intent.split(|c: char| !c.is_ascii_alphabetic()).filter(|w| !w.is_empty()).collect();
    let has = |w: &str| words.iter().any(|x| *x == w || x.strip_suffix('s') == Some(w));
    let wants_building = ["cottage", "house", "cabin", "hut"].iter().any(|w| has(w));
    if !wants_building || job.construction_required != Some(true) { return vec![]; }
    let placed: Vec<String> = job.receipts.iter()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .filter(|row| row["superseded"] != true && row["verified"] != false
            && matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program"))
            && row["outcome"]["result"]["status"] == "done")
        .map(|row| row["args_json"].as_str().unwrap_or("").to_lowercase())
        .collect();
    FURNISHINGS.iter()
        .filter(|(word, _)| has(word)
            && !intent.contains(&format!("no {word}")) && !intent.contains(&format!("without {word}")))
        .filter(|(_, ids)| !placed.iter().any(|args| ids.iter().any(|id| args.contains(id))))
        .map(|(word, _)| *word)
        .collect()
}

/// A `done` claim for a furnished building whose requested features were never placed continues
/// the run (bounded) instead of settling as answered (#1017).
pub(crate) fn needs_feature_nudge(job: &Job, disposition: Option<&Disposition>) -> bool {
    !matches!(disposition, Some(Disposition::NeedsHelp))
        && job.feature_nudges < MAX_FEATURE_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && !missing_building_features(job).is_empty()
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
                && missing_building_features(job).is_empty()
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
