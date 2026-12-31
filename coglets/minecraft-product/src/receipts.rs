//! Bounded prompt projections of historical adapter receipts.
use serde_json::Value;
use std::{cell::RefCell, rc::Rc};
use crate::{FULL_RECEIPTS, Job};

/// Never persisted: `Job::receipts` stays the only record. The raw rows are kept
/// beside their parse, so any edit to the record invalidates it on the next read.
#[derive(Default)]
pub(crate) struct ParsedReceipts(RefCell<(Vec<String>, Rc<[Value]>)>);

impl Job {
    /// One row per receipt, in order (`Null` if unreadable), parsed once per
    /// receipt list however many policy checks read it during a wake.
    pub(crate) fn parsed_receipts(&self) -> Rc<[Value]> {
        let mut cache = self.parsed.0.borrow_mut();
        if cache.0 != self.receipts {
            let rows = self.receipts.iter()
                .map(|raw| serde_json::from_str(raw).unwrap_or(Value::Null))
                .collect();
            *cache = (self.receipts.clone(), rows);
        }
        cache.1.clone()
    }
}

/// Verify the pinned prediction, never a newly replanned expectation. Old flights
/// without a prediction migrate to the conservative terminal-done contract.
pub(crate) fn verify(guard: &mut crate::fast_policy::Guard, flight: &crate::Flight, before: &Value, after: &Value) -> Result<bool, coglet_guest_rust::HostError> {
    if flight.predictions.is_empty() {
        let Some(prediction) = guard.predict(&flight.op, &flight.args_json)? else { return Ok(false); };
        guard.verify(&[prediction], before, after)
    } else { guard.verify(&flight.predictions, before, after) }
}

pub(crate) fn fnv1a_hex(raw: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in raw.as_bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

pub(crate) fn is_follow_op(op: &str, args_json: &str) -> bool {
    op == "mc.follow"
        || (op == "actor.assign_program"
            && serde_json::from_str::<Value>(args_json)
                .ok()
                .is_some_and(|a| a["program"] == "follow_owner"))
}

/// Retain world evidence across goal replacement without carrying old goal authority.
pub(crate) fn supersede(receipts: &mut Vec<String>) {
    receipts.retain_mut(|raw| {
        let Ok(mut value) = serde_json::from_str::<Value>(raw) else { return true; };
        let op = value["op"].as_str().unwrap_or("");
        if crate::is_readonly_lookup(op)
            || is_follow_op(op, value["args_json"].as_str().unwrap_or(""))
        {
            return false;
        }
        value["superseded"] = Value::Bool(true);
        *raw = value.to_string();
        true
    });
}

/// Explicit live body grounding for L4; missing metadata is never inferred.
pub(crate) fn body_observation(observation: &Option<String>) -> Value {
    let wire: Value = observation.as_deref().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
    wire["params"]["data"].clone()
}

/// Target geometry comes before optional block/filter detail. Flatten blueprint
/// dimensions, and count filter lists instead of letting them crowd out targets.
fn summarize_args(raw: &str) -> String {
    let Ok(Value::Object(mut map)) = serde_json::from_str::<Value>(raw) else {
        return raw.chars().take(150).collect();
    };
    let mut fields = Vec::new();
    for key in ["x", "y", "z", "x2", "y2", "z2", "floor_y", "size"] {
        if let Some(value) = map.remove(key) { fields.push(format!("{key}={value}")); }
    }
    for (key, value) in map {
        match value {
            Value::Array(items) => fields.push(format!("{key}=[{}]", items.len())),
            other => fields.push(format!("{key}={other}")),
        }
    }
    fields.join(",").chars().take(150).collect()
}
/// One-line projection of an adapter receipt for older prompt entries.
fn summarize_receipt(raw: &str) -> String {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return raw.chars().take(240).collect();
    };
    if let Some(summary) = v["prompt_summary"].as_str() { return summary.into(); }
    let result = &v["outcome"]["result"];
    let mut line = format!(
        "[summary] {} {} -> {}",
        v["op"].as_str().unwrap_or("?"),
        summarize_args(v["args_json"].as_str().unwrap_or("{}")),
        result["status"].as_str().unwrap_or("?")
    );
    if let Some(code) = result["code"].as_str() {
        line.push_str(&format!("/{code}"));
    }
    let evidence = &result["evidence"];
    let truncated = v["outcome"]["truncated"] == true || evidence["truncated"] == true;
    if let Some(completed) = evidence["completed"].as_u64() {
        line.push_str(&format!(" completed={completed}"));
    }
    if truncated {
        line.push_str(" truncated=true");
    }
    for key in ["changed", "skipped", "placed", "cleared"] {
        if let Some(n) = evidence.get(key) {
            let n = n.as_array().map_or_else(|| n.to_string(), |a| a.len().to_string());
            let label = if truncated && evidence[key].is_array() {
                format!("{key}_samples")
            } else {
                key.to_string()
            };
            line.push_str(&format!(" {label}={n}"));
        }
    }
    if let Some(reachable) = evidence["reachable"].as_bool() {
        line.push_str(&format!(" reachable={reachable}"));
    }
    if let Some(steps) = evidence.get("steps").and_then(|n| n.as_u64().or_else(|| n.as_array().map(|a| a.len() as u64))) {
        line.push_str(&format!(" steps={steps}"));
    }
    let blocks: Vec<String> = crate::requirements::confirmed_blocks(&v).into_iter().take(3).collect();
    if !blocks.is_empty() {
        let suffix = format!(" blocks={}", blocks.join(","));
        if line.len() + suffix.len() < 238 {
            line.push_str(&suffix);
        }
    }
    line.chars().take(320).collect()
}
pub(crate) fn compact_actor_args(op: &str, raw_args: &str) -> Option<(String, String)> {
    if op != "actor.assign_program" || raw_args.len() <= 512 {
        return None;
    }
    let p = serde_json::from_str::<Value>(raw_args).ok()?;
    let steps = p["params"]["steps"].as_array()?;
    let compact = serde_json::json!({
        "program": p["program"],
        "steps": steps.len(),
        "summarized": true
    })
    .to_string();
    Some((compact, fnv1a_hex(raw_args)))
}

/// Keep verifier facts separate from the lossy prose sent to the planner.
/// Exact op/args retain retry identity; source/status/skips retain completion truth.
fn dig_cleared_cells(row: &Value) -> Option<Vec<Value>> {
    if row["op"] != "mc.dig" || row["superseded"] == true || row["verified"] != true
        || row["outcome"]["result"]["status"] != "done"
    {
        return None;
    }
    let evidence = &row["outcome"]["result"]["evidence"];
    if let Some(cells) = evidence["changed"].as_array() {
        let mut out = Vec::new();
        for cell in cells {
            if matches!(cell["to"].as_str(), Some("air" | "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air")) {
                if let (Some(x), Some(y), Some(z)) = (cell["pos"]["x"].as_i64(), cell["pos"]["y"].as_i64(), cell["pos"]["z"].as_i64()) {
                    let pt = serde_json::json!([x, y, z]);
                    if !out.contains(&pt) { out.push(pt); }
                    if out.len() >= 8 { break; }
                }
            }
        }
        if !out.is_empty() { return Some(out); }
    }
    evidence["cleared_cells"].as_array().filter(|a| !a.is_empty())
        .map(|a| a.iter().take(8).cloned().collect())
}

pub(crate) fn compact_evidence(receipts: &mut [String]) {
    let older = receipts.len().saturating_sub(FULL_RECEIPTS);
    for raw in &mut receipts[older..] {
        if !raw.starts_with('{') { continue; }
        let Ok(mut v) = serde_json::from_str::<Value>(raw) else { continue; };
        let op = v["op"].as_str().unwrap_or("");
        let raw_args = v["args_json"].as_str().unwrap_or("{}");
        if let Some((compact, hash)) = compact_actor_args(op, raw_args) {
            if v.get("fill_geometry").is_none() {
                v["fill_geometry"] = crate::validation::fill_projection(&v);
            }
            if v.get("args_hash").and_then(Value::as_str).is_none() {
                v["args_hash"] = Value::String(hash);
            }
            v["args_json"] = Value::String(compact);
            *raw = v.to_string();
        }
    }
    for raw in &mut receipts[..older] {
        let Ok(v) = serde_json::from_str::<Value>(raw) else { continue; };
        let summary = summarize_receipt(raw);
        let outcome = &v["outcome"];
        let mut result = serde_json::json!({"status":outcome["result"]["status"]});
        // Terminal refusal codes (for example `occupied`) and reach-loop markers are retry identity, not prose.
        if let Some(code) = outcome["result"]["code"].as_str() { result["code"] = code.into(); }
        if matches!(outcome["result"]["note"].as_str(), Some("target_changed" | "out_of_reach" | "too_far")) {
            result["note"] = outcome["result"]["note"].clone();
        }
        if let Some(skipped) = outcome["result"]["evidence"]["skipped"].as_array() {
            result["evidence"] = serde_json::json!({"skipped":skipped.iter()
                .map(|cell| serde_json::json!({"code":cell["code"]})).collect::<Vec<_>>()});
        }
        if matches!(outcome["result"]["evidence"]["last_note"].as_str(), Some("out_of_reach" | "too_far")) {
            result["evidence"]["last_note"] = outcome["result"]["evidence"]["last_note"].clone();
        }
        if let Some(sw) = outcome["result"]["evidence"]["skipped_work"].as_array().filter(|sw| sw.iter().any(|w| w["code"] == "out_of_reach")) {
            result["evidence"]["skipped_work"] = Value::Array(sw.clone());
        }
        for key in ["completed_cells", "completed", "completed_steps", "completed_plan_steps", "removed_cells"] {
            if let Some(n) = outcome["result"]["evidence"].get(key).filter(|n| n.is_u64()) {
                result["evidence"][key] = n.clone();
            }
        }
        if let Some(cells) = dig_cleared_cells(&v) {
            result["evidence"]["cleared_cells"] = Value::Array(cells);
        }
        // Structure facts are bounded guard evidence, not lossy planner prose.
        if v["op"] == "mc.query" {
            let e = &outcome["result"]["evidence"];
            for key in ["what", "found", "block_count", "bounds", "roof_y", "materials", "truncated"] {
                if let Some(value) = e.get(key) { result["evidence"][key] = value.clone(); }
            }
            // can_reach: keep the verdict and a bounded step count, never the path itself.
            if let Some(reachable) = e.get("reachable").filter(|r| r.is_boolean()) {
                result["evidence"]["reachable"] = reachable.clone();
            }
            match e.get("steps") {
                Some(n) if n.is_u64() => result["evidence"]["steps"] = n.clone(),
                Some(list) if list.is_array() => result["evidence"]["steps"] = list.as_array().map_or(0, Vec::len).into(),
                _ => {}
            }
        }
        let existing_hash = v.get("args_hash").and_then(Value::as_str).map(str::to_owned);
        let op = v["op"].as_str().unwrap_or("");
        let raw_args = v["args_json"].as_str().unwrap_or("{}");
        let (compact_args, args_hash) = if let Some((compact, hash)) = compact_actor_args(op, raw_args) {
            (Value::String(compact), Some(existing_hash.unwrap_or(hash)))
        } else if op == "actor.assign_program" && raw_args.len() > 512
            && serde_json::from_str::<Value>(raw_args).ok().is_none_or(|p| p["program"] != "clear_area" && p["program"] != "level_area")
        {
            let hash = existing_hash.unwrap_or_else(|| fnv1a_hex(raw_args));
            let compact = serde_json::from_str::<Value>(raw_args)
                .ok()
                .map(|p| {
                    serde_json::json!({
                        "program": p["program"],
                        "steps": p["params"]["steps"].as_array().map(|s| s.len()),
                        "summarized": true
                    })
                    .to_string()
                })
                .unwrap_or_else(|| raw_args.chars().take(160).collect());
            (Value::String(compact), Some(hash))
        } else {
            (v["args_json"].clone(), existing_hash)
        };
        let mut row = serde_json::json!({"op":v["op"],"args_json":compact_args,"prompt_summary":summary,"compact":true,
            "confirmed_blocks":crate::requirements::confirmed_blocks(&v),
            "construction_changed":crate::status::constructed(&v),
            "knowledge":v["knowledge"],"verified":v["verified"],"superseded":v["superseded"],"outcome":{"source":outcome["source"],"truncated":outcome["truncated"],"result":result}});
        if v["op"] == "actor.assign_program" {
            row["fill_geometry"] = crate::validation::fill_projection(&v);
        }
        if let Some(hash) = args_hash {
            row["args_hash"] = Value::String(hash);
        }
        *raw = row.to_string();
    }
}

/// Project every receipt to a bounded one-line value for the Fast Concierge prompt.
/// This deliberately does not retain raw params_schema or multi-KB evidence.
pub(crate) fn compact_all(receipts: &[String]) -> Vec<String> {
    receipts.iter().map(|raw| summarize_receipt(raw)).collect()
}

/// Keep full detail only for the newest `FULL_RECEIPTS`; older ones collapse to
/// one line. Idempotent: summaries are not JSON objects and stay unchanged.
pub fn compact_receipts(receipts: &mut [String]) {
    let older = receipts.len().saturating_sub(FULL_RECEIPTS);
    for raw in &mut receipts[..older] {
        if raw.starts_with('{') {
            *raw = summarize_receipt(raw);
        }
    }
    for raw in &mut receipts[older..] {
        if !raw.starts_with('{') { continue; }
        let Ok(mut v) = serde_json::from_str::<Value>(raw) else { continue; };
        let mut changed = v.as_object_mut().and_then(|o| o.remove("fill_geometry")).is_some();
        let op = v["op"].as_str().unwrap_or("");
        let raw_args = v["args_json"].as_str().unwrap_or("{}");
        if let Some((compact, hash)) = compact_actor_args(op, raw_args) {
            if v.get("args_hash").and_then(Value::as_str).is_none() {
                v["args_hash"] = Value::String(hash);
            }
            v["args_json"] = Value::String(compact);
            changed = true;
        }
        if changed {
            *raw = v.to_string();
        }
    }
}
pub(super) fn valid_source_status(op: &str, parcel_workers: bool, receipt: &serde_json::Value) -> bool {
    let source_ok = if op == "factory.request" { receipt["source"] == "factory" }
        else if op == "skill.run" { receipt["source"] == "actor" }
        else if matches!(op, "skill.search" | "skill.read") { receipt["source"] == "memory/skills" }
        else if op == "actor.assign_program" { receipt["source"] == "actor" }
        else if op.starts_with("kb.") { receipt["source"] == "memory/minecraft" }
        else { receipt["source"] == "adapter" || (parcel_workers && matches!(op, "mc.fill_area" | "mc.clear_area") && receipt["source"] == "coordinator") };
    source_ok && receipt["result"].is_object() && matches!(receipt["result"]["status"].as_str(),
        Some("done" | "uncertain" | "rejected" | "cancelled" | "failed" | "stuck" | "timed_out" | "error" | "timeout" | "needs_help"))
}

pub(crate) fn receipt_done(row: &Value) -> bool {
    if row["verified"] == false { return false; }
    matches!(row["outcome"]["source"].as_str(), Some("adapter" | "coordinator" | "actor" | "memory/skills" | "factory")) && row["outcome"]["result"]["status"] == "done"
}
/// A composite that skipped cells left part of the request unconfirmed (`done`, not complete).
pub(crate) fn receipt_complete(row: &Value) -> bool {
    if row["verified"] == false { return false; }
    let truncated = row["outcome"]["truncated"] == true;
    let skipped = row["outcome"]["result"]["evidence"]["skipped"].as_array();
    receipt_done(row)
        && match skipped {
            // A truncated projection keeps only a prefix, so only an empty list proves nothing skipped.
            Some(list) if truncated => list.is_empty(),
            // Cells already satisfied (already air / outside a clear filter) are not unfinished work.
            Some(list) => list.iter().all(|cell| matches!(cell["code"].as_str(), Some("already_air" | "already_placed" | "filtered"))),
            None => {
                let composite = matches!(row["op"].as_str(), Some("mc.fill_area" | "mc.clear_area" | "mc.blueprint"));
                !(composite && truncated)
            }
        }
}

/// A `done` composite fill whose only unfinished cells were skipped as `occupied`/`not_in_claim`
/// (#1219). Replaying the identical fill skips the same cells again and returns another
/// `area_filled` receipt without progress, so the planner loops instead of building the next story.
pub(crate) fn receipt_stalled(row: &Value) -> bool {
    if !receipt_done(row) || receipt_complete(row) || row["outcome"]["truncated"] == true { return false; }
    row["outcome"]["result"]["evidence"]["skipped"].as_array().is_some_and(|list| list.iter().all(|cell|
        matches!(cell["code"].as_str(), Some("already_air" | "already_placed" | "filtered" | "occupied" | "not_in_claim"))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn can_reach(i: usize, reachable: bool) -> String {
        json!({"op":"mc.query","args_json":json!({"what":"can_reach","to":{"x":i,"y":70,"z":0}}).to_string(),
            "outcome":{"source":"adapter","result":{"status":"done","code":"queried",
                "evidence":{"what":"can_reach","reachable":reachable,"steps":12,"path":vec![0; 300]}}}}).to_string()
    }

    #[test]
    fn parsed_receipts_are_reused_until_the_record_changes() {
        let mut job: Job = serde_json::from_value(serde_json::json!({
            "correlation":"test","intent":"Build","rounds":0,
            "receipts":[can_reach(0, true), "not json"]})).unwrap();
        let first = job.parsed_receipts();
        assert!(Rc::ptr_eq(&first, &job.parsed_receipts()));
        assert_eq!((first.len(), first[1].is_null()), (2, true));
        supersede(&mut job.receipts);
        job.receipts.push(can_reach(1, false));
        let next = job.parsed_receipts();
        assert_eq!(next.len(), 2, "the superseded query is gone");
        assert_eq!(next[1], serde_json::from_str::<Value>(&job.receipts[1]).unwrap());
        assert!(serde_json::to_value(&job).unwrap().get("parsed").is_none());
    }

    #[test]
    fn compacted_can_reach_receipts_keep_reachable_and_steps() {
        let mut receipts: Vec<String> = (0..FULL_RECEIPTS + 2).map(|i| can_reach(i, i % 2 == 0)).collect();
        compact_receipts(&mut receipts);
        assert!(receipts[0].starts_with("[summary]") && receipts[0].contains("reachable=true steps=12"), "{}", receipts[0]);
        assert!(receipts[1].contains("reachable=false steps=12"), "{}", receipts[1]);
        assert!(receipts[0].len() < 320);

        let mut evidence: Vec<String> = (0..FULL_RECEIPTS + 2).map(|i| can_reach(i, i % 2 == 0)).collect();
        compact_evidence(&mut evidence);
        let first: Value = serde_json::from_str(&evidence[0]).unwrap();
        let e = &first["outcome"]["result"]["evidence"];
        assert_eq!((e["reachable"].as_bool(), e["steps"].as_u64()), (Some(true), Some(12)));
        assert!(e.get("path").is_none(), "the bulky path is dropped");
        let second: Value = serde_json::from_str(&evidence[1]).unwrap();
        assert_eq!(second["outcome"]["result"]["evidence"]["reachable"], false);
    }
}
