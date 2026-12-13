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
    let mut expanded = Vec::new();
    for step in steps {
        if let Some(recipe) = learned.iter().find(|r| r.id == step.skill) {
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
    expanded
        .into_iter()
        .map(|step| {
            let call = skill(step).map_err(|error| {
                let reason = if step.args_json.len() > MAX_ARGS_BYTES { "args_json exceeds byte limit".into() }
                    else if let Err(error) = serde_json::from_str::<Value>(&step.args_json) { format!("args_json is not JSON: {error}") }
                    else { format!("invalid arguments ({error:?}); expected {}", skill_contract(&step.skill)) };
                format!("skill {}: {reason}", clip_chars(&step.skill, 64))
            })?;
            if call.0 == "local.plan" {
                // Local planners consume one round and cannot share a physical batch.
                if decision.action.is_none() { return Err(format!("skill {}: local planning requires a single action, not an actions batch", step.skill)); }
                Ok(call)
            } else {
                job.supports(call.0).then_some(call).ok_or_else(|| format!("skill {}: operation not advertised by this body", step.skill))
            }
        })
        .collect()
}
