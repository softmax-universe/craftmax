//! Pre-dispatch validation and bounded, actionable planner feedback.
use super::*;
use std::borrow::Cow;

pub(crate) fn max_args_bytes(skill: &str) -> usize {
    if skill == "build_plan" { 8192 } else if skill == "skill_run" { 4352 } else { MAX_ARGS_BYTES }
}

fn skill_contract(id: &str) -> String {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
    catalog["skills"].as_array().into_iter().flatten().find(|s| s["id"] == id)
        .and_then(|s| s["description"].as_str()).map(|s| clip_chars(s, 600))
        .unwrap_or_else(|| "an installed skill ID from the catalog".into())
}

/// Accepts a string, null, or the echoed `{"kind":"inline_build_brief","summary":..}` object.
pub(crate) fn deserialize_build_brief<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where D: serde::Deserializer<'de> {
    use serde::de::Error;
    match Option::<Value>::deserialize(deserializer)? {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        Some(Value::Object(m)) => match m.get("summary") {
            Some(Value::String(s)) => Ok(Some(s.clone())),
            _ => Err(D::Error::custom("Decision.build_brief: expected string or object with string summary")),
        },
        Some(_) => Err(D::Error::custom("Decision.build_brief: expected string or object with string summary")),
    }
}

/// Accepts `args_json` as an encoded JSON string (legacy) or a plain JSON object (re-serialized).
pub(crate) fn deserialize_args_json<'de, D>(deserializer: D) -> Result<String, D::Error>
where D: serde::Deserializer<'de> {
    use serde::de::Error;
    match Value::deserialize(deserializer)? {
        Value::String(s) => Ok(s),
        Value::Object(m) => Ok(Value::Object(m).to_string()),
        _ => Err(D::Error::custom("Step.args_json: expected a JSON object or a string containing an encoded JSON object")),
    }
}

/// Ops that can remove or replace blocks, so an earlier `occupied` refusal may no longer hold.
fn clears_cells(op: &str) -> bool {
    matches!(op, "mc.dig" | "mc.clear_area" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run")
}

pub(super) fn decision(job: &Job, raw: &str, builds: &[Value], has_suspended: bool)
    -> Result<(Decision, Vec<(&'static str, Value)>), String> {
    let decision: Decision = serde_json::from_str(raw).map_err(|e| {
        let value = serde_json::from_str::<Value>(raw).unwrap_or(Value::Null);
        let action = &value["action"];
        let hint = if action.get("actions").is_some() || action.get("args_json").is_some_and(|v| !v.is_string() && !v.is_object()) {
            "; put actions at the Decision root (action:null); action.args_json must be a JSON object or a JSON-encoded string"
        } else { "" };
        format!("Decision: {}{hint}", clip_chars(&e.to_string(), 300))
    })?;
    requirements::validate(job, &decision.completion_requirements)?;
    if decision.reply.as_deref().is_some_and(|s| s.len() > 1024 || s.chars().any(|c| c.is_control() && c != '\n')) {
        return Err("Decision.reply: maximum 1024 bytes, no control characters except newline".into());
    }
    if decision.thought.as_deref().is_some_and(|s| s.trim().is_empty() || s.chars().count() > 160 || s.chars().any(char::is_control)) {
        return Err("Decision.thought: nonempty, maximum 160 characters, no control characters".into());
    }
    if decision.goal_title.as_deref().is_some_and(|s| !bounded(s, 240) || s.chars().any(char::is_control)) {
        return Err("Decision.goal_title: nonempty, maximum 240 bytes, no control characters".into());
    }
    if decision.build_brief.as_deref().is_some_and(|s| !bounded(s, 2048) || s.chars().any(char::is_control)) {
        return Err("Decision.build_brief: nonempty, maximum 2048 bytes, no control characters".into());
    }
    if decision.replace_existing == Some(true) && decision.preserve_existing != Some(false) {
        return Err("replace_existing requires preserve_existing:false for an explicit whole-structure replacement directive".into());
    }
    let call = calls(job, &decision, builds, has_suspended)?;
    let rows = job.parsed_receipts();
    let need_proj = call.iter().any(|(op, _)| matches!(*op, "mc.fill_area" | "mc.clear_area" | "actor.assign_program"));
    let projections: Vec<(&Value, Cow<'_, Value>)> = if need_proj {
        rows.iter().map(|row| (row, fill_projection_ref(row))).collect()
    } else {
        Vec::new()
    };
    out_of_reach_repeat(&call, &projections)?;
    completed_fill_with(job, &call, &projections)?;
    floor_targets_with(job, &decision, &call, &projections)?;
    if query_only(&call) && job.query_rounds >= MAX_QUERY_ROUNDS {
        return Err(format!("query_loop: {MAX_QUERY_ROUNDS} consecutive rounds only inspected the world; act on the receipts already gathered (place, clear or move), or reply explaining what evidence is missing"));
    }
    if (job.preserve_existing == Some(true) && decision.replace_existing != Some(true)) || decision.preserve_existing == Some(true) {
        missing_base_clear(job, &call)?;
        uninspected_pitched_roof_overwrite(job, &call)?;
    } else if decision.replace_existing != Some(true) {
        unrequested_rebuild_clear(&rows, &call)?;
    }
    if call.is_empty() && decision.disposition.is_none()
        && decision.reply.as_deref().is_none_or(|reply| reply.trim().is_empty()) {
        return Err("empty_plan: provide an installed skill action, a nonblank reply explaining the missing evidence, or an explicit terminal disposition; thought alone is not completion".into());
    }
    Ok((decision, call))
}

/// Consecutive query-only planner rounds allowed before the planner must act or reply.
/// Identical queries are already refused (`duplicate_fresh_query`); this bounds distinct ones.
pub(crate) const MAX_QUERY_ROUNDS: u64 = 6;

/// A batch containing read-only lookups (and at most an advisory `local.plan`) without world work.
pub(crate) fn query_only(calls: &[(&'static str, Value)]) -> bool {
    calls.iter().any(|(op, _)| crate::is_readonly_lookup(op))
        && calls.iter().all(|(op, _)| crate::is_readonly_lookup(op) || *op == "local.plan")
}

/// Validate a decision's step(s) into `(op, args)` pairs for this job.
fn calls(
    job: &Job,
    decision: &Decision,
    builds: &[Value],
    has_suspended: bool,
) -> Result<Vec<(&'static str, Value)>, String> {
    let steps: Vec<&Step> = match (&decision.action, &decision.actions) {
        (Some(_), Some(batch)) if !batch.is_empty() => return Err("Decision: use action or actions, not both".into()),
        (Some(step), _) => vec![step],
        (None, Some(batch)) if batch.len() <= MAX_BATCH => batch.iter().collect(),
        (None, Some(_)) => return Err(format!("Decision.actions: at most {MAX_BATCH} steps")),
        (None, None) => vec![],
    };
    let expanded = steps;
    if expanded.len() > MAX_BATCH {
        return Err(format!("Decision.actions: expanded recipes exceed {MAX_BATCH} steps"));
    }
    let build_op = |op: &str| matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "mc.dig");
    let rows = job.parsed_receipts();
    let mut building = job.build_plan.is_some() || rows.iter()
        .any(|r| r["superseded"] != true && r["op"].as_str().is_some_and(build_op));
    let mut fresh_queries = Vec::new();
    // Reads may be separated by other reads/local lookups, but any world action
    // (including uncertain work) invalidates the cache and permits verification.
    // An unreadable row has no op, so it ends the scan like any world action.
    for receipt in rows.iter().rev() {
        let op = receipt["op"].as_str().unwrap_or("");
        if matches!(op, "mc.query" | "skill.search" | "skill.read") && receipt["outcome"]["result"]["status"] == "done" && receipt["verified"] == true && receipt["compact"] != true && receipt["prompt_summary"].is_null() {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                fresh_queries.push((op.to_owned(), args));
            }
        } else if !crate::is_readonly_lookup(op) { break; }
    }
    // A live world flight is intervening work for look-ahead planning.
    if job.flight.as_ref().is_some_and(|f| !f.survey && !crate::is_readonly_lookup(&f.op)) { fresh_queries.clear(); }
    // Placements the adapter already refused as `occupied`. Replaying the identical cell cannot
    // succeed, so the planner must report the obstruction or choose another target instead.
    // Any later world-changing work may have cleared the cell, so it forgets the refusals.
    let mut occupied: Vec<Value> = Vec::new();
    // Placements the adapter aborted as `interrupted` (#1190). The Fast Loop bans an identical
    // action after one surprise and answers a replay with an opaque `SetAside`, so the planner
    // never learns why nothing ran and the run burns its observation deadline. Refuse the exact
    // replay up front with actionable feedback instead.
    let mut interrupted: Vec<Value> = Vec::new();
    for receipt in rows.iter() {
        let (op, result) = (receipt["op"].as_str().unwrap_or(""), &receipt["outcome"]["result"]);
        if receipt["superseded"] == true { continue; }
        if op == "mc.place" && result["status"] == "rejected" && result["code"] == "occupied" {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                occupied.push(args);
            }
        } else if op == "mc.place" && result["status"] == "failed" && result["code"] == "interrupted" {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                interrupted.push(args);
            }
        } else if clears_cells(op) && result["status"] != "rejected" { occupied.clear(); interrupted.clear(); }
    }
    let mut observed = observed_shells(job, decision);
    let calls: Vec<_> = expanded
        .iter()
        .copied()
        .map(|step| {
            let mut call = geometry::validate_skill_with_context(step, builds, &observed).map_err(|error| {
                let reason = if step.args_json.len() > super::max_args_bytes(&step.skill) { "args_json exceeds byte limit".into() }
                    else if let Err(error) = serde_json::from_str::<Value>(&step.args_json) { format!("args_json is not JSON: {error}") }
                    else if step.skill == "fill_area" && serde_json::from_str::<Value>(&step.args_json).is_ok_and(|a| geometry::is_air(a.get("block"))) { geometry::AIR_FILL_HINT.into() }
                    else if step.skill.starts_with("mc.") { format!("use catalog skill '{}' without the 'mc.' prefix", step.skill.trim_start_matches("mc.")) }
                    else { format!("{error}; expected {}", skill_contract(&step.skill)) };
                format!("skill {}: {reason}", clip_chars(&step.skill, 64))
            })?;
            if call.0 == "actor.assign_program" && !actor::supports(job, &call.1) { return Err("Actor program requires unadvertised operations".into()); }
            if call.0 == "mc.follow" && building {
                return Err("follow_superseded_by_build: continue the active build; only a new owner follow request may replace it".into());
            }
            if call.0 == "mc.place" && occupied.contains(&call.1) {
                return Err("repeated_occupied_place: the adapter already rejected this exact placement as occupied; do not resend it. Query clearance and place at a different cell, or report the obstruction with action null and disposition needs_help".into());
            }
            if call.0 == "mc.place" && interrupted.contains(&call.1) {
                return Err("repeated_interrupted_place: the adapter interrupted this exact placement and the fast policy will not replay it. Query the target and reach, place at a different cell, or report the obstruction with action null and disposition needs_help".into());
            }
            if clears_cells(call.0) { occupied.clear(); interrupted.clear(); }
            building |= build_op(call.0);
            if matches!(call.0, "mc.query" | "skill.search" | "skill.read") {
                if fresh_queries.contains(&(call.0.to_owned(), call.1.clone())) {
                    return Err("duplicate_fresh_query: use the successful query receipt (already present in adapter_receipts_json) for concrete actions, or explain the missing evidence; no identical query until intervening world work".into());
                }
                fresh_queries.push((call.0.to_owned(), call.1.clone()));
            } else if call.0 != "local.plan" && !crate::is_readonly_lookup(call.0) {
                fresh_queries.clear();
                // Subsequent batch actions run after this world work. The old
                // structure bounds are no longer current; a queued query has
                // no receipt yet and cannot supply replacement bounds here.
                observed.clear();
            }
            if call.0 == "mc.follow" { call.1["seconds"] = json!(call.1["seconds"].as_u64().unwrap_or(5).min(5)); }
            if call.0 == "local.plan" {
                Ok(call)
            } else {
                job.supports(call.0).then_some(call).ok_or_else(|| format!("skill {}: operation not advertised by this body", step.skill))
            }
        })
        .collect::<Result<_, _>>()?;
    let plan_positions: Vec<usize> = calls.iter().enumerate().filter_map(|(i, (op, _))| (*op == "local.plan").then_some(i)).collect();
    if !plan_positions.is_empty() {
        let skill_name = &expanded[plan_positions[0]].skill;
        if plan_positions.len() > 1 || calls.iter().any(|(op, _)| *op != "local.plan" && !crate::is_readonly_lookup(op)) {
            return Err(format!("skill {skill_name}: planning skills may run alone or alongside read-only queries, never batched with physical or multiple planning actions"));
        }
        if calls.len() > 1 && has_suspended && decision.resume_suspended != Some(false) {
            return Err(format!("skill {skill_name}: planning skills cannot be combined with queries while resuming a suspended goal"));
        }
    }
    Ok(calls)
}

/// Complete, live structure-query bounds also contain preservation-build stairs.
/// Remembered aggregate build AABBs are anchors, not room-shell evidence.
fn observed_shells(job: &Job, decision: &Decision) -> Vec<spatial::dry_run::Box3> {
    // Whole-structure replacement retires observed walls, not containment by
    // the new plan's own shells. Match the explicit preservation override.
    if decision.replace_existing == Some(true) && decision.preserve_existing == Some(false) { return vec![]; }
    if job.preserve_existing != Some(true) && decision.preserve_existing != Some(true) { return vec![]; }
    // Use the same conservative freshness boundary as duplicate-query validation:
    // any intervening world action (including uncertain/compacted work) can change
    // a structure's connected footprint. Read-only lookups do not age observations.
    // Do not keep obsolete walls alongside a refreshed, enlarged structure.
    if job.flight.as_ref().is_some_and(|f| !f.survey && !crate::is_readonly_lookup(&f.op)) { return vec![]; }
    let rows = job.parsed_receipts();
    let fresh_start = rows.iter().rposition(|row| {
        !crate::is_readonly_lookup(row["op"].as_str().unwrap_or(""))
    }).map_or(0, |i| i + 1);
    rows[fresh_start..].iter().filter_map(|row| {
        let evidence = &row["outcome"]["result"]["evidence"];
        (row["op"] == "mc.query" && row["superseded"] != true && crate::receipts::receipt_done(row)
            && evidence["what"] == "structure" && evidence["found"] == true && evidence["truncated"] != true)
            .then(|| spatial::dry_run::bounds(&evidence["bounds"])).flatten()
            // The query leaves out floor_y and below, so its lowest layer may already be air
            // height above the floor: count one more layer as the story's floor.
            .map(|(mut lo, hi)| { lo[1] -= 1; (lo, hi) })
    }).collect()
}

/// Inclusive occupied bounds, normalized independently of endpoint order.
fn mutation_bounds(op: &str, args: &Value) -> Option<[(i64, i64); 3]> {
    if !matches!(op, "mc.fill_area" | "mc.clear_area" | "mc.dig" | "mc.blueprint") { return None; }
    let mut bounds = [(0, 0); 3];
    for (i, (axis, far)) in [("x", "x2"), ("y", "y2"), ("z", "z2")].iter().enumerate() {
        let a = args[*axis].as_i64()?;
        let b = if op == "mc.blueprint" { a + args["size"][*axis].as_i64()? - 1 }
            else { args[*far].as_i64().unwrap_or(a) };
        bounds[i] = (a.min(b), a.max(b));
    }
    // clear_area preserves floor_y and everything below it.
    if op == "mc.clear_area" { bounds[1].0 = bounds[1].0.max(args["floor_y"].as_i64()?.saturating_add(1)); }
    Some(bounds)
}

fn primitive_calls<'a>(op: &'a str, args: &'a Value, out: &mut Vec<(&'a str, &'a Value)>) {
    if op == "actor.assign_program" {
        if args["program"] == "clear_area" || args["program"] == "level_area" {
            out.push(("mc.clear_area", &args["params"]));
        }
        if let Some(steps) = args["params"]["steps"].as_array() {
            for step in steps {
                if let Some(op) = step["op"].as_str() { primitive_calls(op, &step["args"], out); }
            }
        }
    } else {
        out.push((op, args));
        if let Some(parcels) = args["parcels"].as_array() {
            for parcel in parcels { out.push((op, parcel)); }
        }
    }
}

/// Preserve only mutation geometry through receipt compaction, not verbose Actor args.
pub(crate) fn fill_projection(row: &Value) -> Value {
    fill_projection_ref(row).into_owned()
}

pub(crate) fn fill_projection_ref<'a>(row: &'a Value) -> Cow<'a, Value> {
    if let Some(saved) = row.get("fill_geometry") { return Cow::Borrowed(saved); }
    let args = row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
    let op = row["op"].as_str().unwrap_or("");
    let complete = crate::receipts::receipt_complete(row);
    let result = &row["outcome"]["result"];
    let skipped_unreachable = result["status"] == "needs_help" && result["code"] == "skipped_unreachable";
    let evidence = &result["evidence"];
    let steps = args["params"]["steps"].as_array();
    let actor = op == "actor.assign_program" && row["outcome"]["source"] == "actor";
    let prefix = evidence["completed_plan_steps"].as_u64().or(evidence["completed_steps"].as_u64());
    let mut primitives = Vec::new();
    if let Some(steps) = steps.filter(|_| actor) {
        for (i, step) in steps.iter().enumerate() {
            if !complete && !skipped_unreachable && prefix.is_some_and(|n| i as u64 > n) { break; }
            let confirmed = complete || (!skipped_unreachable && row["verified"] != false && prefix.is_some_and(|n| (i as u64) < n));
            if let Some(op) = step["op"].as_str() {
                primitives.push((i, op, &step["args"], confirmed));
            }
        }
    } else {
        let mut found = Vec::new();
        primitive_calls(op, &args, &mut found);
        primitives.extend(found.into_iter().map(|(o, a)| (0, o, a, complete)));
    }
    let mut projected = Vec::new();
    for (i, op, a, confirmed) in primitives {
        if mutation_bounds(op, a).is_none() { continue; }
        let mut geometry = serde_json::Map::new();
        for key in ["x", "y", "z", "x2", "y2", "z2", "floor_y", "size", "block", "blocks", "hollow", "shape", "mode"] {
            if let Some(v) = a.get(key) { geometry.insert(key.into(), v.clone()); }
        }
        if actor && matches!(op, "mc.clear_area" | "mc.dig") && row["outcome"]["truncated"] != true {
            // Substitute only the dispatched parcels at this original step's position.
            // When all dispatched parcels removed 0 cells, retain the un-sliced step bounds
            // with `removed_cells: 0` so compacted receipts keep both no-op and reach bounds.
            let parcels: Vec<_> = evidence["removals"].as_array().into_iter().flatten()
                .filter(|p| p["step"] == i && p["op"] == op).collect();
            if !parcels.is_empty() && parcels.iter().all(|p| mutation_bounds(op, &p["args"]).is_some()) {
                if parcels.iter().any(|p| p["removed_cells"] != 0) {
                    projected.extend(parcels.into_iter().cloned());
                } else {
                    projected.push(json!({"op":op,"args":geometry,"removed_cells":0,"confirmed":false}));
                }
                continue;
            }
            if evidence.get("removals").is_some() {
                // An evicted list cannot establish a zero count for this step.
                projected.push(json!({"op":op,"args":a,"removed_cells":null}));
                continue;
            }
        }
        projected.push(serde_json::json!({"op":op,"args":geometry,"confirmed":confirmed}));
    }
    Cow::Owned(Value::Array(projected))
}

/// True when this receipt proves the projected removal step removed no cells.
pub(crate) fn removed_nothing(row: &Value, prior_op: &str, prior: &Value) -> bool {
    let result = &row["outcome"]["result"];
    let evidence = &result["evidence"];
    let source = row["outcome"]["source"].as_str();
    let reliable = row["outcome"]["truncated"] != true;
    let zero = evidence["removed_cells"].as_u64().or(evidence["completed_cells"].as_u64())
        .or(evidence["completed"].as_u64()) == Some(0);
    reliable && match source {
        Some("actor") if prior.get("removed_cells").is_some() => prior["removed_cells"] == 0,
        // Legacy Actor totals excluded digs. Zero only proves no clear removals.
        Some("actor") => prior_op == "mc.clear_area" && zero,
        Some("adapter") if prior_op == "mc.dig" => result["status"] == "rejected"
            && (zero || matches!(result["code"].as_str(), Some("target_changed" | "occupied"
                | "already_air" | "unbreakable" | "not_in_claim" | "protected" | "inventory_full" | "out_of_reach"))),
        Some("adapter") => zero,
        _ => false,
    }
}

/// Complete fills cannot be presented as fresh progress. Compare effective cuboids and
/// inspect compiled build-plan steps in execution order. Only an overlapping mutation
/// after a completed receipt (or earlier in this batch) reopens its cells.
pub(super) fn completed_fill(job: &Job, calls: &[(&str, Value)]) -> Result<(), String> {
    let rows = job.parsed_receipts();
    let projections: Vec<(&Value, Cow<'_, Value>)> = rows.iter().map(|row| (row, fill_projection_ref(row))).collect();
    completed_fill_with(job, calls, &projections)
}

fn completed_fill_with<'a>(job: &Job, calls: &[(&str, Value)], projections: &[(&'a Value, Cow<'a, Value>)]) -> Result<(), String> {
    let mut primitives = Vec::new();
    for (op, args) in calls { primitive_calls(op, args, &mut primitives); }
    // Cache geometry and receipt predicates once per validation, not once per target fill.
    // Keep receipt and primitive order intact: the most recent overlapping removal wins.
    let (primitives, bounds): (Vec<_>, Vec<_>) = primitives.into_iter().filter_map(|(op, a)| {
        mutation_bounds(op, a).map(|b| ((op, a), Some(b)))
    }).unzip();
    if !primitives.iter().zip(&bounds).any(|((op, _), b)| *op == "mc.fill_area" && b.is_some()) {
        return Ok(());
    }
    let flight_args = job.flight.as_ref().filter(|f| !f.survey)
        .and_then(|f| serde_json::from_str::<Value>(&f.args_json).ok());
    let mut pending = Vec::new();
    if let (Some(flight), Some(a)) = (&job.flight, &flight_args) {
        primitive_calls(&flight.op, a, &mut pending);
    }
    let pending: Vec<_> = pending.into_iter().filter(|(op, _)| !matches!(*op, "mc.fill_area" | "mc.blueprint"))
        .map(|(op, a)| (op, a, mutation_bounds(op, a))).collect();
    let receipts: Vec<_> = projections.iter().map(|(row, geometry)| {
        let complete = crate::receipts::receipt_complete(row);
        let done = crate::receipts::receipt_done(row);
        let stalled = crate::receipts::receipt_stalled(row);
        let superseded = row["superseded"] == true;
        let ev = &row["outcome"]["result"]["evidence"];
        let count = ev["completed_cells"].as_u64().or(ev["completed"].as_u64());
        let zero_changed = (row["confirmed_blocks"].as_array().is_some_and(|b| b.is_empty())
            && count == Some(0))
            || (ev["changed"].as_array().is_some_and(|c| c.is_empty()) && count.is_none_or(|n| n == 0));
        let mutations: Vec<_> = geometry.as_array().into_iter().flatten().filter_map(|prior| {
            let op = prior["op"].as_str()?;
            let a = &prior["args"];
            Some((op, a, mutation_bounds(op, a),
                prior["confirmed"].as_bool().unwrap_or(complete), removed_nothing(row, op, prior)))
        }).collect();
        (mutations, done, stalled, superseded, zero_changed)
    }).collect();
    for (i, (op, args)) in primitives.iter().enumerate() {
        if *op != "mc.fill_area" { continue; }
        let Some(target) = bounds[i] else { continue; };
        let target_hollow = args["hollow"].as_bool().unwrap_or(false);
        let target_block = &args["block"];
        let flat = target.iter().any(|(lo, hi)| hi - lo < 2);
        let overlaps = |op: &str, a: &Value, bounds: Option<[(i64, i64); 3]>| {
            if matches!(op, "mc.fill_area" | "mc.blueprint") { return false; }
            bounds.is_some_and(|b| {
                let intersects = (0..3).all(|i| b[i].0 <= b[i].1 && b[i].0 <= target[i].1 && target[i].0 <= b[i].1);
                // Additive operations cannot reopen cells; disjoint bounds need no material checks.
                if !intersects { return false; }
                let inside_target_hollow = args["hollow"] == true
                    && (0..3).all(|i| target[i].0 < b[i].0 && b[i].1 < target[i].1);
                let excludes_material = op == "mc.clear_area" && a["blocks"].as_array()
                    .is_some_and(|blocks| !blocks.is_empty() && !blocks.iter().any(|b| b == &args["block"]));
                !inside_target_hollow && !excludes_material
            })
        };
        let same_fill = |a: &Value, bounds: Option<[(i64, i64); 3]>| bounds == Some(target)
            && &a["block"] == target_block
            && (flat || a["hollow"].as_bool().unwrap_or(false) == target_hollow);
        let mut reopened = false;
        for ((prior_op, a), b) in primitives[..i].iter().zip(&bounds[..i]).rev() {
            if *prior_op == "mc.fill_area" && same_fill(a, *b) {
                return Err("fill_already_complete: duplicate fill in the same plan; build the next missing part instead".into());
            }
            if overlaps(prior_op, a, *b) { reopened = true; break; }
        }
        if reopened { continue; }
        // Lookahead plans are staged behind the live flight. A removal there
        // may reopen these cells before the staged fill is dispatched.
        if pending.iter().any(|(op, a, b)| overlaps(op, a, *b)) { continue; }
        // Verbatim replays of this fill that came back `done` yet still left cells unconfirmed.
        let mut unconfirmed_runs = 0;
        for (mutations, done, stalled, superseded, zero_changed) in receipts.iter().rev() {
            let mut reopened = false;
            // A completed program confirms its primitives; inspect backwards so a
            // trailing clear reopens a fill, but clear-then-fill still confirms it.
            for (prior_op, prior_args, b, confirmed, removed_nothing) in mutations.iter().rev() {
                let matches_fill = *prior_op == "mc.fill_area" && same_fill(prior_args, *b) && !superseded;
                if matches_fill && *confirmed {
                    if *zero_changed {
                        return Err(format!("fill_already_complete: {op} {args} already ran and changed 0 blocks because those cells already matched that block (which is not new construction evidence). Inspect exact coordinates with query(voxel_projection) or target missing/opening cells instead of repeating this fill"));
                    }
                    return Err(format!("fill_already_complete: {op} {args} already completed with a verified receipt; do not replay it. Omit already-built steps and build only the remaining unbuilt parts (openings, features, furnishings, gardens, or a higher story with stairs) or finish"));
                }
                // A transient skip (e.g. `out_of_reach`) earns one verbatim retry. A second identical
                // fill that still left cells unconfirmed made no progress either: stop replaying so the
                // planner gets feedback instead of looping until the observation deadline expires.
                if matches_fill && *done && !confirmed {
                    unconfirmed_runs += 1;
                    if unconfirmed_runs >= 2 {
                        return Err(format!("fill_no_progress: {op} {args} already ran twice and still left cells unconfirmed, so replaying it again changes nothing. Do not repeat it: build the next story at a strictly higher y on fresh cells, move closer or clear only the blocking cells first, then connect adjacent floors with a continuous stair route"));
                    }
                }
                if matches_fill && *stalled {
                    return Err(format!("fill_no_progress: {op} {args} already ran and its remaining cells are occupied by other blocks or outside the claim, so replaying it changes nothing. Do not repeat it: build the next story at a strictly higher y on fresh cells (mc.clear_area only the blocking cells first if they are yours), then connect adjacent floors with a continuous stair route"));
                }
                // Failed/superseded mutations may still have changed overlapping cells.
                if !removed_nothing && overlaps(prior_op, prior_args, *b) { reopened = true; break; }
            }
            if reopened { break; }
        }
    }
    Ok(())
}

fn check_clear_floor_target(job: &Job, building_plan: bool, args: &Value) -> Result<(), String> {
    let text = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if let (Some(y), Some(y2), Some(floor)) = (args["y"].as_i64(), args["y2"].as_i64(), args["floor_y"].as_i64()) {
        let low_y = y.min(y2);
        let has_excavation_word = text
            .split(|c: char| !c.is_alphanumeric())
            .any(|w| matches!(w, "hole" | "holes" | "pit" | "pits" | "shaft" | "shafts" | "trench" | "trenches") || w.starts_with("excavat"));
        let upper_cue = ["above", "roof", "story", "storey", "second floor", "ceiling"].iter().any(|c| text.contains(c));
        if has_excavation_word && !upper_cue && args.get("blocks").is_none_or(Value::is_null) && low_y > floor.saturating_add(1) {
            return Err(format!(
                "clear_area_above_floor: clear_area only removes blocks inside [{}..={}]; floor_y ({}) is only a safety floor and does not extend digging downward. Set y={} to dig down to floor_y+1",
                low_y, y.max(y2), floor, floor.saturating_add(1)
            ));
        }
    }
    if building_plan {
        return Ok(());
    }
    let Some(gaze) = job.command_owner_snapshot.as_ref().map(|s| &s["looking_at"]) else { return Ok(()); };
    if let (Some(lx), Some(lz), Some(x), Some(x2), Some(z), Some(z2)) = (
        gaze["x"].as_i64(),
        gaze["z"].as_i64(),
        args["x"].as_i64(),
        args["x2"].as_i64(),
        args["z"].as_i64(),
        args["z2"].as_i64(),
    ) {
        if lx < x.min(x2) || lx > x.max(x2) || lz < z.min(z2) || lz > z.max(z2) {
            return Ok(());
        }
    }
    let block = gaze["block"].as_str().or(gaze["id"].as_str()).unwrap_or("");
    let vegetation = ["_log", "_wood", "_stem", "_hyphae", "_leaves", "_sapling"].iter().any(|s| block.ends_with(s))
        || ["mangrove_roots", "bamboo", "cactus", "azalea"].iter().any(|s| block.contains(s));
    if !vegetation || args.get("blocks").is_some() || ["floor", "above", "story", "storey"].iter().any(|cue| text.contains(cue)) { return Ok(()); }
    let (Some(y),Some(y2),Some(floor),Some(ly)) = (args["y"].as_i64(),args["y2"].as_i64(),args["floor_y"].as_i64(),gaze["y"].as_i64()) else { return Ok(()); };
    let min_y = y.min(y2).max(floor+1);
    if min_y > ly && min_y <= ly+4 && y.max(y2) > ly {
        return Err("clear_floor_excludes_target: floor_y excludes the pointed tree/vegetation base; lower floor_y below looking_at.y or supply an observed blocks filter".into());
    }
    Ok(())
}
fn check_clear_no_progress<'a>(receipts: &[(&'a Value, Cow<'a, Value>)], args: &Value) -> Result<(), String> {
    let Some(target) = mutation_bounds("mc.clear_area", args) else { return Ok(()); };
    let target_floor = args["floor_y"].as_i64();
    let target_blocks = args.get("blocks").filter(|v| !v.is_null());
    let err_msg = || format!(
        "clear_no_progress: clear_area over [x={}..={}, y={}..={}, z={}..={}] already ran with completed=0 (already air). Adjust y..y2 to cover the solid blocks to remove (floor_y only protects blocks <= floor_y and does not dig below min(y,y2))",
        target[0].0, target[0].1, target[1].0, target[1].1, target[2].0, target[2].1
    );
    for (row, geometry) in receipts.iter().rev() {
        if row["superseded"] == true { continue; }
        // Multi-parcel actor.assign_program(clear_area) receipts may project sliced sub-parcels
        // (or null when >12 parcels); check the top-level program params directly too.
        if row["op"] == "actor.assign_program" && crate::receipts::receipt_complete(row) && row["outcome"]["truncated"] != true {
            if let Some(pa) = row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                if pa["program"] == "clear_area" {
                    let params = &pa["params"];
                    let ev = &row["outcome"]["result"]["evidence"];
                    let zero = ev["removed_cells"].as_u64()
                        .or(ev["completed_cells"].as_u64())
                        .or(ev["completed"].as_u64()) == Some(0);
                    if zero
                        && mutation_bounds("mc.clear_area", params) == Some(target)
                        && params["floor_y"].as_i64() == target_floor
                        && params.get("blocks").filter(|v| !v.is_null()) == target_blocks
                    {
                        return Err(err_msg());
                    }
                }
            }
        }
        for prior in geometry.as_array().into_iter().flatten().rev() {
            let Some(prior_op) = prior["op"].as_str() else { continue; };
            let prior_args = &prior["args"];
            if prior_op != "mc.clear_area" {
                // Any non-clear mutation overlapping the box resets zero-progress memory.
                if let Some(b) = mutation_bounds(prior_op, prior_args) {
                    if (0..3).all(|i| b[i].0 <= target[i].1 && target[i].0 <= b[i].1) { return Ok(()); }
                }
                continue;
            }
            if mutation_bounds("mc.clear_area", prior_args) == Some(target)
                && prior_args["floor_y"].as_i64() == target_floor
                && prior_args.get("blocks").filter(|v| !v.is_null()) == target_blocks
                && crate::receipts::receipt_complete(row)
                && removed_nothing(row, prior_op, prior)
            {
                return Err(err_msg());
            }
        }
    }
    Ok(())
}

fn floor_targets_with<'a>(job: &Job, decision: &Decision, calls: &[(&str, Value)], clear_receipts: &[(&'a Value, Cow<'a, Value>)]) -> Result<(), String> {
    let empty: Vec<(&Value, Cow<'_, Value>)> = Vec::new();
    let clear_receipts = if clear_boxes(calls).is_empty() { &empty } else { clear_receipts };
    let building_plan = job.construction_required == Some(true)
        || decision.construction_required == Some(true)
        || decision.build_brief.is_some()
        || calls.iter().any(|(op, a)| {
            matches!(*op, "mc.place" | "mc.fill_area" | "mc.blueprint")
                || (*op == "actor.assign_program"
                    && a["program"] == "build_plan"
                    && a["params"]["steps"].as_array().is_some_and(|steps| {
                        steps.iter().any(|s| {
                            matches!(
                                s["op"].as_str(),
                                Some("mc.place" | "mc.fill_area" | "mc.blueprint")
                            )
                        })
                    }))
        });
    for (op, args) in calls {
        if *op == "mc.query" && args["what"] == "structure" {
            if let (Some(floor),Some(y)) = (args["floor_y"].as_i64(),args["seed"]["y"].as_i64()) {
                if floor >= y { return Err("structure_floor_above_seed: floor_y must be below seed.y".into()); }
            }
        }
        if *op == "mc.clear_area" {
            check_clear_floor_target(job, building_plan, args)?;
            check_clear_no_progress(&clear_receipts, args)?;
        }
        if *op == "actor.assign_program" {
            if args["program"] == "clear_area" {
                check_clear_floor_target(job, building_plan, &args["params"])?;
                check_clear_no_progress(&clear_receipts, &args["params"])?;
            }
            if args["program"] == "build_plan" {
                for step in args["params"]["steps"].as_array().into_iter().flatten() {
                    if step["op"] == "mc.clear_area" {
                        check_clear_floor_target(job, building_plan, &step["args"])?;
                        check_clear_no_progress(&clear_receipts, &step["args"])?;
                    }
                }
            }
        }
    }
    Ok(())
}

fn out_of_reach_repeat<'a>(calls: &[(&'static str, Value)], projections: &[(&'a Value, Cow<'a, Value>)]) -> Result<(), String> {
    let leads_with_move_or_query = calls.first().is_some_and(|(op, a)| {
        matches!(*op, "mc.goto" | "mc.come" | "mc.follow" | "mc.query")
            || (*op == "actor.assign_program"
                && a["params"]["steps"]
                    .as_array()
                    .is_some_and(|steps| steps.first().and_then(|s| s["op"].as_str()) == Some("mc.goto")))
    });
    if calls.is_empty() || leads_with_move_or_query {
        return Ok(());
    }
    let mut proposed_boxes: Vec<[(i64, i64); 3]> = Vec::new();
    for args in clear_boxes(calls) {
        if let Some(b) = mutation_bounds("mc.clear_area", &args) {
            proposed_boxes.push(b);
        }
    }
    for args in fill_boxes(calls) {
        if let Some(b) = mutation_bounds("mc.fill_area", args) {
            proposed_boxes.push(b);
        }
    }
    if proposed_boxes.is_empty() {
        return Ok(());
    }
    let Some((failed_row, geometry)) = projections.iter().rev().find(|(r, _)| {
        r["superseded"] != true
            && !matches!(r["op"].as_str(), Some("mc.query" | "kb.search" | "kb.read" | "skill.search" | "skill.read" | "local.plan"))
    }) else {
        return Ok(());
    };
    let result = &failed_row["outcome"]["result"];
    let evidence = &result["evidence"];
    let cells = evidence["completed_cells"].as_u64()
        .or_else(|| evidence["completed"].as_u64())
        .unwrap_or(0)
        .saturating_add(evidence["removed_cells"].as_u64().unwrap_or(0));
    let changed_nonempty = evidence["changed"].as_array().is_some_and(|a| !a.is_empty());
    let skipped_unreachable = result["status"] == "needs_help" && result["code"] == "skipped_unreachable";
    let reach_fail = (matches!(result["status"].as_str(), Some("failed" | "rejected")) || skipped_unreachable)
        && cells == 0
        && !changed_nonempty
        && (matches!(result["code"].as_str(), Some("out_of_reach" | "too_far" | "skipped_unreachable"))
            || (result["code"] == "interrupted" && matches!(result["note"].as_str().or(evidence["last_note"].as_str()), Some("out_of_reach" | "too_far")))
            || evidence["skipped_work"].as_array().is_some_and(|sw| sw.iter().any(|w| w["code"] == "out_of_reach")));
    if !reach_fail {
        return Ok(());
    }
    let mut failed_union: Option<[(i64, i64); 3]> = None;
    let merge = |u: &mut Option<[(i64, i64); 3]>, b: [(i64, i64); 3]| {
        *u = Some(match *u {
            Some(prev) => [
                (prev[0].0.min(b[0].0), prev[0].1.max(b[0].1)),
                (prev[1].0.min(b[1].0), prev[1].1.max(b[1].1)),
                (prev[2].0.min(b[2].0), prev[2].1.max(b[2].1)),
            ],
            None => b,
        });
    };
    for p in geometry.as_array().into_iter().flatten() {
        if let Some(b) = mutation_bounds(p["op"].as_str().unwrap_or(""), &p["args"]) {
            merge(&mut failed_union, b);
        }
    }
    for w in evidence["skipped_work"].as_array().into_iter().flatten() {
        if let Some(b) = mutation_bounds("mc.fill_area", &w["bounds"]) {
            merge(&mut failed_union, b);
        }
    }
    if failed_row["op"] == "actor.assign_program" {
        if let Some(pa) = failed_row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
            let program = pa["program"].as_str().unwrap_or("");
            if program == "clear_area" {
                if let Some(b) = mutation_bounds("mc.clear_area", &pa["params"]) {
                    merge(&mut failed_union, b);
                }
            } else if program == "build_plan" || program.starts_with("learned_") {
                if let Some(steps) = pa["params"]["steps"].as_array() {
                    let failed_step = evidence["completed_plan_steps"].as_u64()
                        .or_else(|| evidence["completed_steps"].as_u64())
                        .map(|n| n as usize);
                    let slice = match failed_step {
                        Some(idx) if !skipped_unreachable && idx < steps.len() => &steps[idx..=idx],
                        _ => steps.as_slice(),
                    };
                    for step in slice {
                        if let Some(b) = mutation_bounds(step["op"].as_str().unwrap_or(""), &step["args"]) {
                            merge(&mut failed_union, b);
                        }
                    }
                }
            }
        }
    }
    let Some(fu) = failed_union else { return Ok(()); };
    let first_within_failed = proposed_boxes.first().is_some_and(|pb| {
        (0..3).all(|i| pb[i].0 >= fu[i].0 && pb[i].1 <= fu[i].1)
    });
    if first_within_failed {
        return Err(format!(
            "out_of_reach_no_progress: the previous attempt over [x={}..={}, y={}..={}, z={}..={}] made 0 progress because cells returned out_of_reach. Do not repeat the same unreachable bounds: inspect query(voxel_projection), clear any blocking wall or stone between the helper and those bounds (with include_crafted:true), or move to an open approach with mc.goto first",
            fu[0].0, fu[0].1, fu[1].0, fu[1].1, fu[2].0, fu[2].1
        ));
    }
    Ok(())
}

/// #1242: for a declared preservation task, judge each site clear against the latest
/// structure query instead of the request wording: `found:false` means there is no cottage over the
/// queried seed to extend, and `found:true` bounds mark lower stories a wholesale clear would erase.
fn missing_base_clear(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    let rows = job.parsed_receipts();
    let Some(row) = rows
        .iter()
        .rev()
        .find(|r| {
            r["op"] == "mc.query"
                && r["superseded"] != true
                && r["outcome"]["result"]["evidence"]["what"] == "structure"
        })
    else {
        return Ok(());
    };
    let evidence = &row["outcome"]["result"]["evidence"];
    let seed = row["args_json"]
        .as_str()
        .and_then(|a| serde_json::from_str::<Value>(a).ok())
        .map(|a| a["seed"].clone())
        .unwrap_or(Value::Null);
    let n = |v: &Value| v.as_i64();
    for args in clear_boxes(calls) {
        if args.get("blocks").is_some() {
            continue;
        }
        let (Some(x), Some(x2), Some(z), Some(z2), Some(y), Some(y2)) = (
            n(&args["x"]),
            n(&args["x2"]),
            n(&args["z"]),
            n(&args["z2"]),
            n(&args["y"]),
            n(&args["y2"]),
        ) else {
            continue;
        };
        let (xs, zs) = ((x.min(x2), x.max(x2)), (z.min(z2), z.max(z2)));
        let bottom = args["floor_y"]
            .as_i64()
            .map_or(y.min(y2), |f| y.min(y2).max(f + 1));
        let top = y.max(y2);
        if evidence["found"] == false {
            if let (Some(sx), Some(sz)) = (n(&seed["x"]), n(&seed["z"])) {
                if (xs.0..=xs.1).contains(&sx) && (zs.0..=zs.1).contains(&sz) {
                    return Err("missing_base_clear: the latest structure query returned found:false at a seed inside this clear, so there is no cottage to extend and clearing only destroys terrain or earlier work. Re-query from a solid seed on the building (floor_y below it), build without clearing, or report the missing base with action null and disposition needs_help".into());
                }
            }
        } else if evidence["found"] == true {
            let (min, max) = (&evidence["bounds"]["min"], &evidence["bounds"]["max"]);
            if let (Some(a), Some(b), Some(c), Some(d), Some(lo), Some(hi)) = (
                n(&min["x"]),
                n(&max["x"]),
                n(&min["z"]),
                n(&max["z"]),
                n(&min["y"]),
                n(&max["y"]),
            ) {
                if xs.0 <= a && xs.1 >= b && zs.0 <= c && zs.1 >= d && bottom <= hi && top >= lo {
                    return Err(format!(
                        "preserve_existing_structure: this clear spans the whole observed structure footprint x {a}..{b}, z {c}..{d} through y {bottom}..{top}, which erases its lower stories. Keep the observed floors and walls; clear only a localized stair opening or build the new stories above y {hi}"
                    ));
                }
            }
        }
    }
    Ok(())
}
/// Clear/level boxes a decision would dispatch: standalone, assigned program, or build_plan step.
fn clear_boxes(calls: &[(&str, Value)]) -> Vec<Value> {
    let mut out = vec![];
    for (op, args) in calls {
        match *op {
            "mc.clear_area" => out.push(args.clone()),
            "actor.assign_program" => match args["program"].as_str() {
                Some("clear_area" | "level_area") => out.push(args["params"].clone()),
                Some("build_plan") => out.extend(
                    args["params"]["steps"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|s| s["op"] == "mc.clear_area")
                        .map(|s| s["args"].clone()),
                ),
                _ => {}
            },
            _ => {}
        }
    }
    out
}

fn fill_boxes<'a>(calls: &'a [(&'static str, Value)]) -> Vec<&'a Value> {
    let mut boxes = Vec::new();
    for (op, args) in calls {
        if *op == "mc.fill_area" {
            boxes.push(args);
        }
        if *op == "actor.assign_program" && args["program"] == "build_plan" {
            for step in args["params"]["steps"].as_array().into_iter().flatten() {
                if step["op"] == "mc.fill_area" {
                    boxes.push(&step["args"]);
                }
            }
        }
    }
    boxes
}

fn uninspected_pitched_roof_overwrite(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    let rows = job.parsed_receipts();
    let Some(row) = rows
        .iter()
        .rev()
        .find(|r| {
            r["op"] == "mc.query"
                && r["superseded"] != true
                && r["outcome"]["result"]["evidence"]["what"] == "structure"
                && r["outcome"]["result"]["evidence"]["found"] == true
        })
    else {
        return Ok(());
    };
    let evidence = &row["outcome"]["result"]["evidence"];
    let stair_count: u64 = evidence["materials"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|m| m["block"].as_str().is_some_and(|b| b.ends_with("_stairs")))
        .filter_map(|m| m["count"].as_u64())
        .sum();
    if stair_count < 4 {
        return Ok(());
    }
    let Some(roof_y) = evidence["roof_y"]
        .as_i64()
        .or_else(|| evidence["bounds"]["max"]["y"].as_i64())
    else {
        return Ok(());
    };
    let has_projection = rows.iter().any(|r| {
        r["op"] == "mc.query"
            && r["superseded"] != true
            && r["outcome"]["result"]["status"] == "done"
            && r["outcome"]["result"]["evidence"]["what"] == "voxel_projection"
    });
    if has_projection {
        return Ok(());
    }
    let n = |v: &Value| v.as_i64();
    let roof_band_lo = roof_y.saturating_sub(4);
    for args in fill_boxes(calls) {
        if args["block"].as_str().is_some_and(|b| b.ends_with("_stairs")) {
            continue;
        }
        let (Some(x), Some(x2), Some(y), Some(y2), Some(z), Some(z2)) = (
            n(&args["x"]),
            n(&args["x2"]),
            n(&args["y"]),
            n(&args["y2"]),
            n(&args["z"]),
            n(&args["z2"]),
        ) else {
            continue;
        };
        let (width, depth) = ((x2 - x).abs() + 1, (z2 - z).abs() + 1);
        let (lo_y, hi_y) = (y.min(y2), y.max(y2));
        if width >= 3 && depth >= 3 && hi_y >= roof_band_lo && lo_y <= roof_y + 1 {
            return Err(format!(
                "roof_shape_uninspected: structure reports pitched/sloped *_stairs ({stair_count} blocks) up to roof_y={roof_y} and no query(voxel_projection) has inspected the roof slope yet; do not place a {width}x{depth} flat fill_area cap across y={lo_y}..={hi_y}. Run query(voxel_projection) over the roof bounds first, then preserve the pitched slope (clear old roof materials and rebuild with pitched_roof using a matching stair block such as minecraft:red_nether_brick_stairs, minecraft:brick_stairs, or minecraft:crimson_stairs, or matching sloped tiers)"
            ));
        }
    }
    Ok(())
}

fn is_crafted_building_block(block: &str) -> bool {
    ["_concrete", "_planks", "_stairs", "_slab", "_door", "_pane", "bricks", "_terracotta", "_wool"]
        .iter()
        .any(|s| block.ends_with(s))
}

fn is_clear_or_undo_row(row: &Value) -> bool {
    if row["superseded"] == true || row["outcome"]["result"]["status"] == "rejected" {
        return false;
    }
    match row["op"].as_str() {
        Some("mc.clear_area") => true,
        Some("actor.assign_program") => row["args_json"]
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
            .is_some_and(|a| matches!(a["program"].as_str(), Some("clear_area" | "level_area" | "undo_last"))),
        _ => false,
    }
}

fn is_build_placement_row(row: &Value) -> bool {
    if row["superseded"] == true || row["outcome"]["result"]["status"] == "rejected" {
        return false;
    }
    let op_ok = match row["op"].as_str() {
        Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "skill.run") => true,
        Some("actor.assign_program") => row["args_json"]
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
            .is_some_and(|a| a["program"] == "build_plan"),
        _ => false,
    };
    if !op_ok {
        return false;
    }
    let ev = &row["outcome"]["result"]["evidence"];
    row["construction_changed"] == true
        || row["confirmed_blocks"].as_array().is_some_and(|b| !b.is_empty())
        || ev["changed"].as_array().is_some_and(|c| !c.is_empty())
        || ev["completed_cells"].as_u64().is_some_and(|n| n > 0)
        || ev["completed"].as_u64().is_some_and(|n| n > 0)
}

fn unrequested_rebuild_clear(rows: &[Value], calls: &[(&'static str, Value)]) -> Result<(), String> {
    let boxes = clear_boxes(calls);
    if boxes.is_empty() {
        return Ok(());
    }
    let tail_start = rows.iter().rposition(is_clear_or_undo_row).map_or(0, |i| i + 1);
    let tail = &rows[tail_start..];
    if !tail.iter().any(is_build_placement_row) {
        return Ok(());
    }
    let Some(proj_row) = tail.iter().rev().find(|r| {
        r["op"] == "mc.query"
            && r["superseded"] != true
            && r["outcome"]["result"]["status"] == "done"
            && r["outcome"]["result"]["evidence"]["what"] == "voxel_projection"
            && r["outcome"]["result"]["evidence"]["legend"].as_object().is_some_and(|m| {
                m.values().filter_map(Value::as_str).any(is_crafted_building_block)
            })
    }) else {
        return Ok(());
    };
    let ev = &proj_row["outcome"]["result"]["evidence"];
    let bounds_val = if ev["bounds"]["min"].is_object() {
        Cow::Borrowed(&ev["bounds"])
    } else if let Some(args) = proj_row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
        Cow::Owned(json!({"min": args["min"], "max": args["max"]}))
    } else {
        return Ok(());
    };
    let Some((obs_lo, obs_hi)) = spatial::dry_run::bounds(&bounds_val) else { return Ok(()); };
    let obs_area = (obs_hi[0] - obs_lo[0] + 1).max(1) * (obs_hi[2] - obs_lo[2] + 1).max(1);
    for args in boxes {
        if args["blocks"].as_array().is_some_and(|b| !b.is_empty()) {
            continue;
        }
        let Some([(x1, x2), (lo_y, hi_y), (z1, z2)]) = mutation_bounds("mc.clear_area", &args) else {
            continue;
        };
        let ix = (x2.min(obs_hi[0]) - x1.max(obs_lo[0]) + 1).max(0);
        let iz = (z2.min(obs_hi[2]) - z1.max(obs_lo[2]) + 1).max(0);
        if ix * iz * 2 >= obs_area && hi_y >= obs_lo[1] && lo_y <= obs_lo[1].saturating_add(2) {
            return Err("unrequested_rebuild_clear: a partially built structure already exists from earlier steps and is visible in voxel_projection; do not clear_area over already-built walls/floor without replace_existing:true and preserve_existing:false. Keep the existing walls/floor and add or repair only the missing roof, door, windows, or targeted cells".into());
        }
    }
    Ok(())
}
