use super::*;

pub(super) fn out_of_reach_repeat<'a>(
    calls: &[(&'static str, Value)],
    projections: &[(&'a Value, Cow<'a, Value>)],
) -> Result<(), String> {
    let leads_with_move = calls.first().is_some_and(|(op, a)| {
        matches!(*op, "mc.goto" | "mc.come" | "mc.follow")
            || (*op == "actor.assign_program"
                && a["params"]["steps"]
                    .as_array()
                    .is_some_and(|steps| {
                        steps.first().and_then(|s| s["op"].as_str()) == Some("mc.goto")
                    }))
    });
    if calls.is_empty() || leads_with_move {
        return Ok(());
    }
    let mut proposed_boxes: Vec<[(i64, i64); 3]> = Vec::new();
    for (op, args) in calls {
        if *op == "actor.assign_program" {
            match args["program"].as_str() {
                Some("clear_area" | "level_area") => {
                    if let Some(b) = mutation_bounds("mc.clear_area", &args["params"]) {
                        proposed_boxes.push(b);
                    }
                }
                Some(p) if p == "build_plan" || p.starts_with("learned_") => {
                    for step in args["params"]["steps"].as_array().into_iter().flatten() {
                        if let Some(b) =
                            mutation_bounds(step["op"].as_str().unwrap_or(""), &step["args"])
                        {
                            proposed_boxes.push(b);
                        }
                    }
                }
                _ => {}
            }
        } else if let Some(b) = mutation_bounds(op, args) {
            proposed_boxes.push(b);
        }
    }
    if proposed_boxes.is_empty() {
        return Ok(());
    }
    let Some((failed_row, geometry)) = projections.iter().rev().find(|(r, _)| {
        r["superseded"] != true
            && !matches!(
                r["op"].as_str(),
                Some(
                    "mc.query"
                        | "kb.search"
                        | "kb.read"
                        | "skill.search"
                        | "skill.read"
                        | "local.plan"
                )
            )
    }) else {
        return Ok(());
    };
    let result = &failed_row["outcome"]["result"];
    let evidence = &result["evidence"];
    let cells = evidence["completed_cells"]
        .as_u64()
        .or_else(|| evidence["completed"].as_u64())
        .unwrap_or(0)
        .saturating_add(evidence["removed_cells"].as_u64().unwrap_or(0));
    let changed_nonempty = evidence["changed"]
        .as_array()
        .is_some_and(|a| !a.is_empty());
    let skipped_unreachable =
        result["status"] == "needs_help" && result["code"] == "skipped_unreachable";
    let reach_fail = (matches!(result["status"].as_str(), Some("failed" | "rejected"))
        || skipped_unreachable)
        && cells == 0
        && !changed_nonempty
        && (matches!(
            result["code"].as_str(),
            Some("out_of_reach" | "too_far" | "skipped_unreachable")
        ) || (result["code"] == "interrupted"
            && matches!(
                result["note"]
                    .as_str()
                    .or(evidence["last_note"].as_str()),
                Some("out_of_reach" | "too_far")
            ))
            || evidence["skipped_work"]
                .as_array()
                .is_some_and(|sw| sw.iter().any(|w| w["code"] == "out_of_reach")));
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
        if let Some(pa) = failed_row["args_json"]
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
        {
            let program = pa["program"].as_str().unwrap_or("");
            if program == "clear_area" {
                if let Some(b) = mutation_bounds("mc.clear_area", &pa["params"]) {
                    merge(&mut failed_union, b);
                }
            } else if program == "build_plan" || program.starts_with("learned_") {
                if let Some(steps) = pa["params"]["steps"].as_array() {
                    let failed_step = evidence["completed_plan_steps"]
                        .as_u64()
                        .or_else(|| evidence["completed_steps"].as_u64())
                        .map(|n| n as usize);
                    let slice = match failed_step {
                        Some(idx) if !skipped_unreachable && idx < steps.len() => &steps[idx..=idx],
                        _ => steps.as_slice(),
                    };
                    for step in slice {
                        if let Some(b) =
                            mutation_bounds(step["op"].as_str().unwrap_or(""), &step["args"])
                        {
                            merge(&mut failed_union, b);
                        }
                    }
                }
            }
        }
    }
    let Some(fu) = failed_union else {
        return Ok(());
    };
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
