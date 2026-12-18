//! Pre-dispatch validation and bounded, actionable planner feedback.
use super::*;

fn skill_contract(id: &str) -> String {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
    catalog["skills"].as_array().into_iter().flatten().find(|s| s["id"] == id)
        .and_then(|s| s["description"].as_str()).map(|s| clip_chars(s, 600))
        .unwrap_or_else(|| "an installed skill ID from the catalog".into())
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
    fountain_window(job, &call)?;
    if call.is_empty() && decision.disposition.is_none()
        && decision.reply.as_deref().is_none_or(|reply| reply.trim().is_empty()) {
        return Err("empty_plan: provide an installed skill action, a nonblank reply explaining the missing evidence, or an explicit terminal disposition; thought alone is not completion".into());
    }
    if call.is_empty() && matches!(decision.disposition, Some(Disposition::Done)) {
        let construction = if job.construction_required == Some(true) { Some(true) }
            else { decision.construction_required.or(job.construction_required) };
        if let Some(gap) = crate::status::tree_foliage_gap(job, construction) {
            return Err(format!("tree_incomplete: a Christmas tree is not complete ({gap}); build the missing layered spruce_leaves tiers (full connected tiers around the trunk, with a narrower upper silhouette) before claiming done"));
        }
    }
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
        let inside = |lo: i64, hi: i64, (min, max): (i64, i64)| lo.min(hi) >= min && lo.max(hi) <= max;
        if inside(ax, bx, x) && inside(ay, by, y) && inside(az, bz, z) { return Ok(()); }
        Err(format!("fountain_outside_audit_window: {op} spans x {}..{} y {}..{} z {}..{} but the whole fountain must stay within x {}..{} y {}..{} z {}..{} \
            (looking_at {gx},{gy},{gz}; outer window cells must stay empty for independent clearance checks); re-plan a smaller fountain anchored at looking_at",
            ax.min(bx), ax.max(bx), ay.min(by), ay.max(by), az.min(bz), az.max(bz), x.0, x.1, y.0, y.1, z.0, z.1))
    };
    for (op, args) in calls {
        if *op == "actor.assign_program" {
            for step in args["params"]["steps"].as_array().into_iter().flatten() {
                check(step["op"].as_str().unwrap_or(""), &step["args"])?;
            }
        } else { check(op, args)?; }
    }
    Ok(())
}
