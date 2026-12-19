//! Pre-dispatch validation and bounded, actionable planner feedback.
use super::*;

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
    matches!(op, "mc.dig" | "mc.clear_area" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program")
}

pub(super) fn decision(job: &Job, raw: &str, learned: &[learned::Recipe], builds: &[Value], has_suspended: bool)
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
    let call = calls(job, &decision, learned, builds)?;
    completed_fill(job, &call)?;
    fountain_window(job, &call)?;
    floor_targets(job, &call)?;
    isolated_stairs(job, &call)?;
    missing_base_clear(job, &call)?;
    dance_waypoints(job, &call)?;
    if call.is_empty() && decision.disposition.is_none()
        && decision.reply.as_deref().is_none_or(|reply| reply.trim().is_empty()) {
        return Err("empty_plan: provide an installed skill action, a nonblank reply explaining the missing evidence, or an explicit terminal disposition; thought alone is not completion".into());
    }
    // A claim with no placement attempt is bounced by the construction nudge first (#1010).
    if !(has_suspended && decision.resume_suspended == Some(true)) && call.is_empty() && matches!(decision.disposition, Some(Disposition::Done))
        && !crate::status::needs_construction_nudge(job, decision.disposition.as_ref()) {
        let construction = if job.construction_required == Some(true) { Some(true) }
            else { decision.construction_required.or(job.construction_required) };
        // With no world-changing receipt at all, the commit path owns the verdict: it re-plans with
        // construction_missing (#1010) and settles needs_help once nudges are spent.
        let built = job.receipts.iter().filter_map(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
            .any(|row| crate::status::constructed(&row));
        if let Some(gap) = built.then(|| crate::status::tree_foliage_gap(job, construction)).flatten() {
            return Err(format!("tree_incomplete: a Christmas tree is not complete ({gap}); build the missing layered spruce_leaves tiers (full connected tiers around the trunk, with a narrower upper silhouette) before claiming done"));
        }
        if let Some(gap) = built.then(|| crate::status::stories_gap(job, construction)).flatten() {
            return Err(format!("stairs_incomplete: the upper stories are not complete ({gap}); build each upper story as its own fresh hollow_box and connect every pair of floors with a build_plan stairs flight (clear_headroom true, treads one up and one along) before claiming done"));
        }
        if let Some(gap) = crate::status::bench_gap(job, construction) {
            return Err(format!("bench_incomplete: a bench is not complete ({gap}); place the missing blocks (four corner log supports, a plank seat over the whole footprint including the row beneath the back, a plank back above it) and re-inspect before claiming done"));
        }
    }
    Ok((decision, call))
}

/// Validate a decision's step(s) into `(op, args)` pairs for this job.
fn calls(
    job: &Job,
    decision: &Decision,
    learned: &[learned::Recipe],
    builds: &[Value],
) -> Result<Vec<(&'static str, Value)>, String> {
    let steps: Vec<&Step> = match (&decision.action, &decision.actions) {
        (Some(_), Some(batch)) if !batch.is_empty() => return Err("Decision: use action or actions, not both".into()),
        (Some(step), _) => vec![step],
        (None, Some(batch)) if batch.len() <= MAX_BATCH => batch.iter().collect(),
        (None, Some(_)) => return Err(format!("Decision.actions: at most {MAX_BATCH} steps")),
        (None, None) => vec![],
    };
    let actor_recipe = if steps.len() == 1 { learned.iter().find(|r| r.id == steps[0].skill) } else { None };
    let mut expanded = Vec::new();
    for step in steps {
        if let Some(recipe) = learned.iter().find(|r| r.id == step.skill) {
            if recipe.is_script() {
                recipe.call(&step.args_json)?;
                expanded.push(step);
                continue;
            }
            if step.args_json != "{}" {
                return Err(format!("skill {}: learned recipe args_json must be {{}}", step.skill));
            }
            expanded.extend(recipe.steps.iter());
        } else {
            expanded.push(step);
        }
    }
    if expanded.len() > MAX_BATCH {
        return Err(format!("Decision.actions: expanded recipes exceed {MAX_BATCH} steps"));
    }
    let build_op = |op: &str| matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "mc.dig");
    let mut building = job.build_plan.is_some() || job.receipts.iter().any(|raw|
        serde_json::from_str::<Value>(raw).is_ok_and(|r| r["superseded"] != true && r["op"].as_str().is_some_and(build_op)));
    let mut fresh_queries = Vec::new();
    // Reads may be separated by other reads/local lookups, but any world action
    // (including uncertain work) invalidates the cache and permits verification.
    for raw in job.receipts.iter().rev() {
        let Ok(receipt) = serde_json::from_str::<Value>(raw) else { break; };
        let op = receipt["op"].as_str().unwrap_or("");
        if op == "mc.query" && receipt["outcome"]["result"]["status"] == "done" {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                fresh_queries.push(args);
            }
        } else if op != "mc.query" && !op.starts_with("kb.") { break; }
    }
    // A live world flight is intervening work for look-ahead planning.
    if job.flight.as_ref().is_some_and(|f| !f.survey && f.op != "mc.query") { fresh_queries.clear(); }
    // Placements the adapter already refused as `occupied`. Replaying the identical cell cannot
    // succeed, so the planner must report the obstruction or choose another target instead.
    // Any later world-changing work may have cleared the cell, so it forgets the refusals.
    let mut occupied: Vec<Value> = Vec::new();
    // Placements the adapter aborted as `interrupted` (#1190). The Fast Loop bans an identical
    // action after one surprise and answers a replay with an opaque `SetAside`, so the planner
    // never learns why nothing ran and the run burns its observation deadline. Refuse the exact
    // replay up front with actionable feedback instead.
    let mut interrupted: Vec<Value> = Vec::new();
    for raw in &job.receipts {
        let Ok(receipt) = serde_json::from_str::<Value>(raw) else { continue; };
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
    let calls: Vec<_> = expanded
        .into_iter()
        .map(|step| {
            if let Some(script) = learned.iter().find(|r| r.id == step.skill && r.is_script()) {
                return Ok(("learned.script", script.call(&step.args_json)?));
            }
            let mut call = geometry::skill_with_memory(step, builds).map_err(|error| {
                let reason = if step.args_json.len() > super::max_args_bytes(&step.skill) { "args_json exceeds byte limit".into() }
                    else if let Err(error) = serde_json::from_str::<Value>(&step.args_json) { format!("args_json is not JSON: {error}") }
                    else if step.skill == "fill_area" && serde_json::from_str::<Value>(&step.args_json).is_ok_and(|a| geometry::is_air(a.get("block"))) { geometry::AIR_FILL_HINT.into() }
                    else if step.skill == "build_plan" { serde_json::from_str::<Value>(&step.args_json).ok()
                        .and_then(|args| actor::diagnose_build_plan(&args, builds)).unwrap_or_else(|| format!("invalid arguments; expected {}", skill_contract(&step.skill))) }
                    else { format!("invalid arguments ({error:?}); expected {}", skill_contract(&step.skill)) };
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
            if call.0 == "mc.query" {
                if fresh_queries.contains(&call.1) {
                    return Err("duplicate_fresh_query: use the successful query receipt for concrete actions, or explain the missing evidence; no identical query until intervening world work".into());
                }
                fresh_queries.push(call.1.clone());
            } else if call.0.starts_with("mc.") { fresh_queries.clear(); }
            if call.0 == "mc.follow" { call.1["seconds"] = json!(call.1["seconds"].as_u64().unwrap_or(5).min(5)); }
            if call.0 == "local.plan" {
                // Local planners consume one round and cannot share a physical batch.
                if decision.action.is_none() { return Err(format!("skill {}: local planning requires a single action, not an actions batch", step.skill)); }
                Ok(call)
            } else {
                job.supports(call.0).then_some(call).ok_or_else(|| format!("skill {}: operation not advertised by this body", step.skill))
            }
        })
        .collect::<Result<_, _>>()?;
    // A validated installed recipe is one asynchronous Body program, not a new
    // planner round per primitive. Keep nonphysical/local recipes on their path.
    if let Some(recipe) = actor_recipe {
        if calls.iter().all(|(op, _)| op.starts_with("mc.")) {
            let steps: Vec<_> = calls.into_iter().map(|(op, args)| json!({"op":op,"args":args})).collect();
            return Ok(vec![("actor.assign_program", json!({"program":recipe.id,"params":{"steps":steps}}))]);
        }
    }
    Ok(calls)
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
    if let Some(saved) = row.get("fill_geometry") { return saved.clone(); }
    let args = row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
    let op = row["op"].as_str().unwrap_or("");
    let complete = crate::receipts::receipt_complete(row);
    let evidence = &row["outcome"]["result"]["evidence"];
    let steps = args["params"]["steps"].as_array();
    let actor = op == "actor.assign_program" && row["outcome"]["source"] == "actor";
    let prefix = evidence["completed_plan_steps"].as_u64().or(evidence["completed_steps"].as_u64());
    let mut primitives = Vec::new();
    if let Some(steps) = steps.filter(|_| actor) {
        for (i, step) in steps.iter().enumerate() {
            if !complete && prefix.is_some_and(|n| i as u64 > n) { break; }
            let confirmed = complete || (row["verified"] != false && prefix.is_some_and(|n| (i as u64) < n));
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
        if actor && matches!(op, "mc.clear_area" | "mc.dig") && row["outcome"]["truncated"] != true {
            // Substitute only the dispatched parcels at this original step's position.
            // Missing evidence leaves the requested bounds as a possible mutation.
            let parcels: Vec<_> = evidence["removals"].as_array().into_iter().flatten()
                .filter(|p| p["step"] == i && p["op"] == op).collect();
            if !parcels.is_empty() && parcels.iter().all(|p| mutation_bounds(op, &p["args"]).is_some()) {
                projected.extend(parcels.into_iter().cloned());
                continue;
            }
            if evidence.get("removals").is_some() {
                // An evicted list cannot establish a zero count for this step.
                projected.push(json!({"op":op,"args":a,"removed_cells":null}));
                continue;
            }
        }
        let mut geometry = serde_json::Map::new();
        for key in ["x", "y", "z", "x2", "y2", "z2", "floor_y", "size", "block", "blocks", "hollow", "shape", "mode"] {
            if let Some(v) = a.get(key) { geometry.insert(key.into(), v.clone()); }
        }
        projected.push(serde_json::json!({"op":op,"args":geometry,"confirmed":confirmed}));
    }
    Value::Array(projected)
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
    let mut primitives = Vec::new();
    for (op, args) in calls { primitive_calls(op, args, &mut primitives); }
    for (i, (op, args)) in primitives.iter().enumerate() {
        if *op != "mc.fill_area" { continue; }
        let Some(target) = mutation_bounds(op, args) else { continue; };
        let overlaps = |op: &str, a: &Value| mutation_bounds(op, a).is_some_and(|b| {
            let intersects = (0..3).all(|i| b[i].0 <= b[i].1 && b[i].0 <= target[i].1 && target[i].0 <= b[i].1);
            let inside_hollow = ((op == "mc.fill_area" && a["hollow"] == true)
                || (op == "mc.blueprint" && a["shape"] == "hut"))
                && (0..3).all(|i| b[i].0 < target[i].0 && target[i].1 < b[i].1);
            let inside_target_hollow = args["hollow"] == true
                && (0..3).all(|i| target[i].0 < b[i].0 && b[i].1 < target[i].1);
            let excludes_material = op == "mc.clear_area" && a["blocks"].as_array()
                .is_some_and(|blocks| !blocks.is_empty() && !blocks.iter().any(|b| b == &args["block"]));
            // Additive operations skip occupied cells; only removal can reopen a completed fill.
            let additive = matches!(op, "mc.fill_area" | "mc.blueprint");
            intersects && !inside_hollow && !inside_target_hollow && !excludes_material && !additive
        });
        let same_fill = |a: &Value| mutation_bounds("mc.fill_area", a) == Some(target)
            && a["block"] == args["block"]
            && (target.iter().any(|(lo, hi)| hi - lo < 2)
                || a["hollow"].as_bool().unwrap_or(false) == args["hollow"].as_bool().unwrap_or(false));
        let mut reopened = false;
        for (prior_op, a) in primitives[..i].iter().rev() {
            if *prior_op == "mc.fill_area" && same_fill(a) {
                return Err("fill_already_complete: duplicate fill in the same plan; build the next missing part instead".into());
            }
            if overlaps(prior_op, a) { reopened = true; break; }
        }
        if reopened { continue; }
        // Lookahead plans are staged behind the live flight. A removal there
        // may reopen these cells before the staged fill is dispatched.
        if let Some(flight) = job.flight.as_ref().filter(|f| !f.survey) {
            if let Ok(a) = serde_json::from_str::<Value>(&flight.args_json) {
                let mut pending = Vec::new();
                primitive_calls(&flight.op, &a, &mut pending);
                if pending.iter().any(|(op, a)| overlaps(op, a)) { continue; }
            }
        }
        // Verbatim replays of this fill that came back `done` yet still left cells unconfirmed.
        let mut unconfirmed_runs = 0;
        for raw in job.receipts.iter().rev() {
            let Ok(row) = serde_json::from_str::<Value>(raw) else { continue; };
            let geometry = fill_projection(&row);
            let mut reopened = false;
            // A completed program confirms its primitives; inspect backwards so a
            // trailing clear reopens a fill, but clear-then-fill still confirms it.
            for prior in geometry.as_array().into_iter().flatten().rev() {
                let Some(prior_op) = prior["op"].as_str() else { continue; };
                let prior_args = &prior["args"];
                let confirmed = prior["confirmed"].as_bool().unwrap_or_else(|| crate::receipts::receipt_complete(&row));
                if prior_op == "mc.fill_area" && same_fill(prior_args) && row["superseded"] != true && confirmed {
                    return Err(format!("fill_already_complete: {op} {args} already completed with a verified receipt; do not replay it. Build the next missing part (a fresh upper story at a higher y, and traversable stairs reaching it) or finish"));
                }
                // A transient skip (e.g. `out_of_reach`) earns one verbatim retry. A second identical
                // fill that still left cells unconfirmed made no progress either: stop replaying so the
                // planner gets feedback instead of looping until the observation deadline expires.
                if prior_op == "mc.fill_area" && same_fill(prior_args) && row["superseded"] != true
                    && crate::receipts::receipt_done(&row) && !confirmed {
                    unconfirmed_runs += 1;
                    if unconfirmed_runs >= 2 {
                        return Err(format!("fill_no_progress: {op} {args} already ran twice and still left cells unconfirmed, so replaying it again changes nothing. Do not repeat it: build the next story at a strictly higher y on fresh cells, move closer or clear only the blocking cells first, then connect adjacent floors with a continuous stair route"));
                    }
                }
                if prior_op == "mc.fill_area" && same_fill(prior_args) && row["superseded"] != true && crate::receipts::receipt_stalled(&row) {
                    return Err(format!("fill_no_progress: {op} {args} already ran and its remaining cells are occupied by other blocks or outside the claim, so replaying it changes nothing. Do not repeat it: build the next story at a strictly higher y on fresh cells (mc.clear_area only the blocking cells first if they are yours), then connect adjacent floors with a continuous stair route"));
                }
                // Failed/superseded mutations may still have changed overlapping cells.
                let removed_nothing = removed_nothing(&row, prior_op, prior);
                if !removed_nothing && overlaps(prior_op, prior_args) { reopened = true; break; }
            }
            if reopened { break; }
        }
    }
    Ok(())
}

/// The independent small-build audit refuses any solid cell on the outer face of
/// its window around the grounded gaze: x/z from gaze-4 to gaze+11, and y at
/// gaze+12. A fountain that touches that face fails verification no matter how
/// good the basin is, so reject such placements before dispatch (#983).
fn fountain_window(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    let text = format!("{} {}", job.intent, job.active_request).to_lowercase();
    let Some(gaze) = job.command_owner_snapshot.as_ref().map(|s| &s["looking_at"]) else { return Ok(()); };
    let coord = |k: &str| gaze[k].as_i64();
    let (Some(gx), Some(gy), Some(gz)) = (coord("x"), coord("y"), coord("z")) else { return Ok(()); };
    if !text.contains("fountain") { return Ok(()); }
    let (x, y, z) = ((gx - 3, gx + 10), (gy + 1, gy + 11), (gz - 3, gz + 10));
    let solid = |a: &Value| !matches!(a["block"].as_str(), Some("minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"));
    let check = |op: &str, a: &Value| -> Result<(), String> {
        if !matches!(op, "mc.place" | "mc.fill_area" | "mc.blueprint") || !solid(a) { return Ok(()); }
        let n = |k: &str| a[k].as_i64();
        let (Some(ax), Some(ay), Some(az)) = (n("x"), n("y"), n("z")) else { return Ok(()); };
        // Blueprints encode inclusive far corners as origin + size - 1,
        // unlike fills, which supply x2/y2/z2 directly. Check the volume,
        // not just the anchor, including compiled Actor build-plan steps.
        let end = |axis: &str, key: &str, start: i64| {
            if op == "mc.blueprint" { start + a["size"][axis].as_i64().unwrap_or(1) - 1 }
            else { n(key).unwrap_or(start) }
        };
        let (bx, by, bz) = (end("x", "x2", ax), end("y", "y2", ay), end("z", "z2", az));
        // #1056: a floor lifted above the first build layer, or water set on the
        // ground layer, leaves air beneath/around the basin. Water then spills
        // down and floods the ground out to the audit window's outer face, which
        // fails "build exceeds audit clearance" however good the basin is.
        let water = a["block"].as_str() == Some("minecraft:water");
        if water && ay.min(by) <= gy + 1 {
            return Err(format!("fountain_water_on_ground: {op} places water at y {} but the basin floor is the first layer above looking_at.y {gy} (y {}), so basin water must be at y {} or higher inside a sealed rim; water on the ground floods outside the audit window",
                ay.min(by), gy + 1, gy + 2));
        }
        if !water && op == "mc.fill_area" && ay == by && (bx - ax).abs() >= 2 && (bz - az).abs() >= 2 && ay != gy + 1 {
            return Err(format!("fountain_floor_not_on_ground: solid platform fill at y {ay} but the single sealed basin floor must be the first layer above looking_at.y {gy} (y {}); never lift or stack a second solid floor (rim and pedestal go above it as one-cell strips), or basin water spills to the ground and fails the audit clearance",
                gy + 1));
        }
        let inside = |lo: i64, hi: i64, (min, max): (i64, i64)| lo.min(hi) >= min && lo.max(hi) <= max;
        if inside(ax, bx, x) && inside(ay, by, y) && inside(az, bz, z) { return Ok(()); }
        Err(format!("fountain_outside_audit_window: {op} spans x {}..{} y {}..{} z {}..{} but the whole fountain must stay within x {}..{} y {}..{} z {}..{} \
            (looking_at {gx},{gy},{gz}; outer window cells must stay empty for independent clearance checks); re-plan a smaller fountain anchored at looking_at",
            ax.min(bx), ax.max(bx), ay.min(by), ay.max(by), az.min(bz), az.max(bz), x.0, x.1, y.0, y.1, z.0, z.1))
    };
    // Track actual basin geometry, not a boolean that one pedestal/strip can satisfy.
    let mut basin = fountain::Basin::new(gx, gy, gz);
    for row in job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok()) {
        let args = row["args_json"].as_str().and_then(|raw| serde_json::from_str(raw).ok()).unwrap_or(Value::Null);
        if receipts::receipt_complete(&row) {
            basin.record(row["op"].as_str().unwrap_or(""), &args);
        } else if matches!(row["op"].as_str(), Some("mc.clear_area" | "mc.dig" | "mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program")) {
            // Unknown/partial effects cannot preserve containment evidence.
            basin = fountain::Basin::new(gx, gy, gz);
        }
    }
    // #1217: spout pedestal proof sees the flattened, ordered steps of the whole plan.
    let mut ordered: Vec<(&str, &Value)> = Vec::new();
    for (op, args) in calls {
        if *op == "actor.assign_program" {
            for step in args["params"]["steps"].as_array().into_iter().flatten() {
                ordered.push((step["op"].as_str().unwrap_or(""), &step["args"]));
            }
        } else { ordered.push((op, args)); }
    }
    super::fountain::validate_spouts(job, &ordered, gy)?;
    for (op, args) in calls {
        let steps = if *op == "actor.assign_program" { args["params"]["steps"].as_array() } else { None };
        if let Some(steps) = steps {
            for step in steps {
                let op = step["op"].as_str().unwrap_or("");
                check(op, &step["args"])?;
                basin.validate(op, &step["args"])?;
                basin.record(op, &step["args"]);
            }
        } else {
            check(op, args)?;
            basin.validate(op, args)?;
            basin.record(op, args);
        }
    }
    Ok(())
}
fn check_clear_floor_target(job: &Job, args: &Value) -> Result<(), String> {
    let Some(gaze) = job.command_owner_snapshot.as_ref().map(|s| &s["looking_at"]) else { return Ok(()); };
    let block = gaze["block"].as_str().or(gaze["id"].as_str()).unwrap_or("");
    let vegetation = ["_log", "_wood", "_stem", "_hyphae", "_leaves", "_sapling"].iter().any(|s| block.ends_with(s))
        || ["mangrove_roots", "bamboo", "cactus", "azalea"].iter().any(|s| block.contains(s));
    let text = format!("{} {}",job.intent,job.active_request).to_lowercase();
    if !vegetation || args.get("blocks").is_some() || ["floor", "above", "story", "storey"].iter().any(|cue| text.contains(cue)) { return Ok(()); }
    let (Some(y),Some(y2),Some(floor),Some(ly)) = (args["y"].as_i64(),args["y2"].as_i64(),args["floor_y"].as_i64(),gaze["y"].as_i64()) else { return Ok(()); };
    let min_y = y.min(y2).max(floor+1);
    if min_y > ly && min_y <= ly+4 && y.max(y2) > ly {
        return Err("clear_floor_excludes_target: floor_y excludes the pointed tree/vegetation base; lower floor_y below looking_at.y or supply an observed blocks filter".into());
    }
    Ok(())
}
fn floor_targets(job: &Job, calls: &[(&str, Value)]) -> Result<(), String> {
    for (op, args) in calls {
        if *op == "mc.query" && args["what"] == "structure" {
            if let (Some(floor),Some(y)) = (args["floor_y"].as_i64(),args["seed"]["y"].as_i64()) {
                if floor >= y { return Err("structure_floor_above_seed: floor_y must be below seed.y".into()); }
            }
        }
        if *op == "mc.clear_area" { check_clear_floor_target(job,args)?; }
        if *op == "actor.assign_program" {
            if args["program"] == "clear_area" { check_clear_floor_target(job,&args["params"])?; }
            if args["program"] == "build_plan" {
                for step in args["params"]["steps"].as_array().into_iter().flatten() {
                    if step["op"] == "mc.clear_area" { check_clear_floor_target(job,&step["args"])?; }
                }
            }
        }
    }
    Ok(())
}

/// The independent dance rubric samples the helper against its admission origin: some
/// excursion >= 0.5, none > 4, and a finish within 1. With goto's r:1 arrival tolerance
/// that only holds for side waypoints 1.5..=3.5 blocks out and a return within 0.75 of the
/// origin (goto coordinates are integers, the origin is block-centred), so reject anything else before dispatch (#1079).
fn dance_waypoints(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    let text = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if !text.contains("dance") || ["fly", "away", "bounce", "come", "follow", "build", "jump"].iter().any(|w| text.contains(w)) {
        return Ok(());
    }
    let Some(origin) = job.start_pos.as_ref().filter(|p| ["x", "y", "z"].iter().all(|k| p[*k].is_number())) else { return Ok(()); };
    let at = |v: &Value, k: &str| v[k].as_f64().unwrap_or(f64::NAN);
    for (op, args) in calls.iter().filter(|(op, _)| *op == "mc.goto") {
        if !["x", "y", "z"].iter().all(|k| args[*k].is_number()) { continue; }
        let d = ((at(args, "x") - at(origin, "x")).powi(2) + (at(args, "y") - at(origin, "y")).powi(2) + (at(args, "z") - at(origin, "z")).powi(2)).sqrt();
        if !(d <= 0.75 || (1.5..=3.5).contains(&d)) {
            return Err(format!("dance_waypoint_off_origin: {op} ({},{},{}) is {d:.1} blocks from helper_start_position ({},{},{}); use side waypoints 2 blocks left/right of that fixed origin (1.5-3.5 blocks away, never beyond 4) and finish by returning within 0.75 blocks of it", args["x"], args["y"], args["z"], origin["x"], origin["y"], origin["z"]));
        }
    }
    Ok(())
}

/// #1242: a stories request extends an observed building. Judge each site clear against the latest
/// structure query instead of the request wording: `found:false` means there is no cottage over the
/// queried seed to extend, and `found:true` bounds mark lower stories a wholesale clear would erase.
fn missing_base_clear(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    if !crate::status::stories_request(job, job.construction_required) {
        return Ok(());
    }
    let Some(row) = job
        .receipts
        .iter()
        .rev()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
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
fn clear_boxes(calls: &[(&'static str, Value)]) -> Vec<Value> {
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
/// #1227: in a multi-story request a stairs `mc.place` right beside an existing tread at the SAME
/// height (the live trace put treads at (395,83,10) and (395,83,11)) can never be a flight step:
/// flights rise one block per block along. Refuse it before dispatch and steer to `build_plan`
/// stairs, instead of burning the episode on a build the independent verifier will refuse.
/// A lone first tread stays admissible (single-placement flights start with one).
fn isolated_stairs(job: &Job, calls: &[(&'static str, Value)]) -> Result<(), String> {
    if !crate::status::stories_request(job, job.construction_required) { return Ok(()); }
    let stair = |op: &str, a: &Value| op == "mc.place" && a["block"].as_str().is_some_and(|b| b.ends_with("_stairs"));
    let at = |a: &Value| -> Option<[i64; 3]> { Some([a["x"].as_i64()?, a["y"].as_i64()?, a["z"].as_i64()?]) };
    let mut treads: Vec<[i64; 3]> = crate::status::confirmed_treads(job).unwrap_or_default().into_iter().collect();
    for t in calls.iter().filter(|(op, a)| stair(op, a)).filter_map(|(_, a)| at(a)) {
        if let Some(n) = treads.iter().find(|n| n[1] == t[1] && (n[0] - t[0]).abs() + (n[2] - t[2]).abs() == 1) {
            return Err(format!("stairs_flat: stairs at ({},{},{}) sits level beside the stairs at ({},{},{}); flight treads rise one block per block along. Build each connection with one build_plan stairs step (clear_headroom true, rise equal to the floor-to-floor distance), not single stairs placements", t[0], t[1], t[2], n[0], n[1], n[2]));
        }
        treads.push(t);
    }
    Ok(())
}
