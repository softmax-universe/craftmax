//! Pre-dispatch validation and bounded, actionable planner feedback.
use super::*;

fn skill_contract(id: &str) -> String {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
    catalog["skills"].as_array().into_iter().flatten().find(|s| s["id"] == id)
        .and_then(|s| s["description"].as_str()).map(|s| clip_chars(s, 600))
        .unwrap_or_else(|| "an installed skill ID from the catalog".into())
}

/// Ops that can remove or replace blocks, so an earlier `occupied` refusal may no longer hold.
fn clears_cells(op: &str) -> bool {
    matches!(op, "mc.dig" | "mc.clear_area" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program")
}

pub(super) fn decision(job: &Job, raw: &str, learned: &[learned::Recipe])
    -> Result<(Decision, Vec<(&'static str, Value)>), String> {
    let decision: Decision = serde_json::from_str(raw).map_err(|e| format!("Decision: {}", clip_chars(&e.to_string(), 300)))?;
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
    let call = calls(job, &decision, learned)?;
    Ok((decision, call))
}

/// Validate a decision's step(s) into `(op, args)` pairs for this job.
fn calls(
    job: &Job,
    decision: &Decision,
    learned: &[learned::Recipe],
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
    // Placements the adapter already refused as `occupied`. Replaying the identical cell cannot
    // succeed, so the planner must report the obstruction or choose another target instead.
    // Any later world-changing work may have cleared the cell, so it forgets the refusals.
    let mut occupied: Vec<Value> = Vec::new();
    for raw in &job.receipts {
        let Ok(receipt) = serde_json::from_str::<Value>(raw) else { continue; };
        let (op, result) = (receipt["op"].as_str().unwrap_or(""), &receipt["outcome"]["result"]);
        if receipt["superseded"] == true { continue; }
        if op == "mc.place" && result["status"] == "rejected" && result["code"] == "occupied" {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                occupied.push(args);
            }
        } else if clears_cells(op) && result["status"] != "rejected" { occupied.clear(); }
    }
    let calls: Vec<_> = expanded
        .into_iter()
        .map(|step| {
            if let Some(script) = learned.iter().find(|r| r.id == step.skill && r.is_script()) {
                return Ok(("learned.script", script.call(&step.args_json)?));
            }
            let mut call = skill(step).map_err(|error| {
                let reason = if step.args_json.len() > super::max_args_bytes(&step.skill) { "args_json exceeds byte limit".into() }
                    else if let Err(error) = serde_json::from_str::<Value>(&step.args_json) { format!("args_json is not JSON: {error}") }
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
            if clears_cells(call.0) { occupied.clear(); }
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
