//! Bounded prompt projections of historical adapter receipts.
use serde_json::Value;
use crate::FULL_RECEIPTS;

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
        if op == "mc.query"
            || op.starts_with("kb.")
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
    line.chars().take(320).collect()
}
/// Keep verifier facts separate from the lossy prose sent to the planner.
/// Exact op/args retain retry identity; source/status/skips retain completion truth.
pub(crate) fn compact_evidence(receipts: &mut [String]) {
    let older = receipts.len().saturating_sub(FULL_RECEIPTS);
    for raw in &mut receipts[..older] {
        let Ok(v) = serde_json::from_str::<Value>(raw) else { continue; };
        let summary = summarize_receipt(raw);
        let outcome = &v["outcome"];
        let mut result = serde_json::json!({"status":outcome["result"]["status"]});
        let mut ev = serde_json::Map::new();
        if let Some(skipped) = outcome["result"]["evidence"]["skipped"].as_array() {
            ev.insert("skipped".into(), serde_json::json!(skipped.iter()
                .map(|cell| serde_json::json!({"code":cell["code"]})).collect::<Vec<_>>()));
        }
        if v["op"] == "mc.goto" && outcome["result"]["evidence"]["pos"].is_object() {
            ev.insert("pos".into(), outcome["result"]["evidence"]["pos"].clone());
        }
        if !ev.is_empty() {
            result["evidence"] = Value::Object(ev);
        }
        let existing_hash = v.get("args_hash").and_then(Value::as_str).map(str::to_owned);
        let raw_args = v["args_json"].as_str().unwrap_or("{}");
        let (compact_args, args_hash) = if v["op"] == "actor.assign_program" && raw_args.len() > 512 {
            let hash = existing_hash.unwrap_or_else(|| fnv1a_hex(raw_args));
            let compact = serde_json::from_str::<Value>(raw_args)
                .ok()
                .map(|p| {
                    let mut c = serde_json::json!({
                        "program": p["program"],
                        "steps": p["params"]["steps"].as_array().map(|s| s.len()),
                        "summarized": true
                    });
                    if let Some((x0, x1, z0, z1)) = super::validation::steps_xz_bounds(&p["params"]["steps"]) {
                        c["bounds"] = serde_json::json!([x0, x1, z0, z1]);
                    }
                    c.to_string()
                })
                .unwrap_or_else(|| raw_args.chars().take(160).collect());
            (Value::String(compact), Some(hash))
        } else {
            (v["args_json"].clone(), existing_hash)
        };
        let mut row = serde_json::json!({"op":v["op"],"args_json":compact_args,"prompt_summary":summary,
            "knowledge":v["knowledge"],"verified":v["verified"],"superseded":v["superseded"],"outcome":{"source":outcome["source"],"truncated":outcome["truncated"],"result":result}});
        if let Some(hash) = args_hash {
            row["args_hash"] = Value::String(hash);
        }
        *raw = row.to_string();
    }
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
}
pub(super) fn valid_source_status(op: &str, parcel_workers: bool, receipt: &serde_json::Value) -> bool {
    let source_ok = if op == "factory.request" { receipt["source"] == "factory" }
        else if op == "actor.assign_program" { receipt["source"] == "actor" }
        else if op.starts_with("kb.") { receipt["source"] == "memory/minecraft" }
        else { receipt["source"] == "adapter" || (parcel_workers && matches!(op, "mc.fill_area" | "mc.clear_area") && receipt["source"] == "coordinator") };
    source_ok && receipt["result"].is_object() && matches!(receipt["result"]["status"].as_str(),
        Some("done" | "uncertain" | "rejected" | "cancelled" | "failed" | "stuck" | "timed_out" | "error" | "timeout" | "needs_help"))
}

pub(crate) fn receipt_done(row: &Value) -> bool {
    if row["verified"] == false { return false; }
    matches!(row["outcome"]["source"].as_str(), Some("adapter" | "coordinator" | "actor")) && row["outcome"]["result"]["status"] == "done"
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
            Some(list) => list.iter().all(|cell| matches!(cell["code"].as_str(), Some("already_air" | "filtered"))),
            None => {
                let composite = matches!(row["op"].as_str(), Some("mc.fill_area" | "mc.clear_area" | "mc.blueprint"));
                !(composite && truncated)
            }
        }
}

fn push_material(mats: &mut Vec<String>, block: Option<&str>) {
    if let Some(b) = block.filter(|s| !s.is_empty() && *s != "minecraft:air") {
        if mats.len() < 8 && !mats.iter().any(|m| m == b) { mats.push(b.to_owned()); }
    }
}

fn collect_build_step(op: &str, args: &Value, bounds: &mut Option<([i64; 3], [i64; 3])>, mats: &mut Vec<String>) {
    let mut merge = |lo: [i64; 3], hi: [i64; 3]| {
        *bounds = Some(match *bounds {
            Some((a, b)) => ([a[0].min(lo[0]), a[1].min(lo[1]), a[2].min(lo[2])], [b[0].max(hi[0]), b[1].max(hi[1]), b[2].max(hi[2])]),
            None => (lo, hi),
        });
    };
    let (Some(x), Some(y), Some(z)) = (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64()) else { return; };
    match op {
        "mc.place" => { merge([x, y, z], [x, y, z]); push_material(mats, args["block"].as_str()); }
        "mc.fill_area" => {
            if args["block"].as_str() == Some("minecraft:air") { return; }
            let (Some(x2), Some(y2), Some(z2)) = (args["x2"].as_i64(), args["y2"].as_i64(), args["z2"].as_i64()) else { return; };
            merge([x.min(x2), y.min(y2), z.min(z2)], [x.max(x2), y.max(y2), z.max(z2)]);
            push_material(mats, args["block"].as_str());
        }
        "mc.blueprint" => {
            let (Some(sx), Some(sy), Some(sz)) = (args["size"]["x"].as_i64(), args["size"]["y"].as_i64(), args["size"]["z"].as_i64()) else { return; };
            merge([x, y, z], [x + sx - 1, y + sy - 1, z + sz - 1]);
            push_material(mats, args["block"].as_str());
        }
        _ => {}
    }
}

/// Record confirmed construction footprint and materials across turns so later
/// spatial adjustments around an earlier build remain grounded even when owner gaze moves.
pub(crate) fn record_recent_build(builds: &mut Vec<Value>, correlation: &str, goal: &str, op: &str, args_json: &str) {
    let Ok(args) = serde_json::from_str::<Value>(args_json) else { return; };
    let (mut bounds, mut mats) = (None, Vec::new());
    if op == "actor.assign_program" && args["program"] == "build_plan" {
        for step in args["params"]["steps"].as_array().into_iter().flatten() {
            if let Some(sop) = step["op"].as_str() { collect_build_step(sop, &step["args"], &mut bounds, &mut mats); }
        }
    } else {
        collect_build_step(op, &args, &mut bounds, &mut mats);
    }
    let Some((min, max)) = bounds else { return; };
    if let Some(last) = builds.last_mut().filter(|b| b["correlation"] == correlation) {
        let pmin = &last["bounds"]["min"];
        let pmax = &last["bounds"]["max"];
        let nmin = [min[0].min(pmin["x"].as_i64().unwrap_or(min[0])), min[1].min(pmin["y"].as_i64().unwrap_or(min[1])), min[2].min(pmin["z"].as_i64().unwrap_or(min[2]))];
        let nmax = [max[0].max(pmax["x"].as_i64().unwrap_or(max[0])), max[1].max(pmax["y"].as_i64().unwrap_or(max[1])), max[2].max(pmax["z"].as_i64().unwrap_or(max[2]))];
        last["bounds"] = serde_json::json!({"min":{"x":nmin[0],"y":nmin[1],"z":nmin[2]},"max":{"x":nmax[0],"y":nmax[1],"z":nmax[2]}});
        last["floor_y"] = serde_json::json!(nmin[1] - 1);
        let mut combined: Vec<String> = last["materials"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
        for m in mats { push_material(&mut combined, Some(&m)); }
        last["materials"] = serde_json::json!(combined);
        return;
    }
    if builds.len() >= 4 { builds.remove(0); }
    builds.push(serde_json::json!({"correlation":correlation,"goal":goal.chars().take(120).collect::<String>(),
        "bounds":{"min":{"x":min[0],"y":min[1],"z":min[2]},"max":{"x":max[0],"y":max[1],"z":max[2]}},
        "floor_y":min[1] - 1,"materials":mats}));
}

pub(crate) fn attach_recent_builds(memory_context: Option<Value>, builds: &[Value]) -> Option<Value> {
    if builds.is_empty() { return memory_context; }
    let projected: Vec<Value> = builds.iter().map(|b| serde_json::json!({
        "goal": b["goal"], "bounds": b["bounds"], "floor_y": b["floor_y"], "materials": b["materials"]
    })).collect();
    let mut root = match memory_context {
        Some(Value::Object(map)) => map,
        _ => serde_json::Map::new(),
    };
    let world = root.entry("world").or_insert_with(|| serde_json::json!({}));
    if !world.is_object() { *world = serde_json::json!({}); }
    let list = world["builds"].as_array().cloned().unwrap_or_default();
    let mut merged: Vec<Value> = list.into_iter().filter(|e| !projected.iter().any(|p| p["bounds"] == e["bounds"])).collect();
    merged.extend(projected);
    if merged.len() > 8 { let drain = merged.len() - 8; merged.drain(..drain); }
    world["builds"] = Value::Array(merged);
    Some(Value::Object(root))
}
