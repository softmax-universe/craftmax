use super::*;

fn footprint(step: &Queued) -> Option<([i64; 2], [i64; 2], Value)> {
    if !matches!(step.op.as_str(), "mc.fill_area" | "mc.clear_area") {
        return None;
    }
    let args: Value = serde_json::from_str(&step.args_json).ok()?;
    if args["hollow"] == true {
        return None;
    }
    let (x, x2, z, z2) = (
        args["x"].as_i64()?,
        args["x2"].as_i64()?,
        args["z"].as_i64()?,
        args["z2"].as_i64()?,
    );
    Some(([x.min(x2), z.min(z2)], [x.max(x2), z.max(z2)], args))
}

fn parcel_prefix(first: &Queued, queue: &mut Vec<Queued>) -> Vec<Value> {
    let Some((min, max, _)) = footprint(first) else {
        return vec![];
    };
    let mut bounds = vec![(min, max)];
    let mut parcels = Vec::new();
    for next in queue.iter().take(7).take_while(|next| next.op == first.op) {
        let Some((min, max, args)) = footprint(next) else {
            break;
        };
        if bounds
            .iter()
            .any(|(a, b)| (0..2).all(|axis| a[axis] <= max[axis] && min[axis] <= b[axis]))
        {
            break;
        }
        bounds.push((min, max));
        parcels.push(args);
    }
    drop(queue.drain(..parcels.len()));
    parcels
}

// Only the opt-in host can receive a group of independently validated area calls.
// Move, query, hollow and overlapping calls retain their sequential receipt barriers.
pub(super) fn dispatch_next<H: Host>(
    ctx: &mut Context<'_, H>,
    job: &mut Job,
    guard: &fast_policy::Guard,
) -> Result<bool, HostError> {
    job.guard_blocked = false;
    while !job.queue.is_empty() {
        let mut next = job.queue.remove(0);
        // Lookahead was validated before the live receipt arrived. Recheck at
        // the execution boundary: a clear-then-fill program may have completed
        // the very fill that a staged plan was allowed to propose.
        let primitive: Value = serde_json::from_str(&next.args_json).map_err(|_| bad())?;
        if let Err(message) = validation::completed_fill(job, &[(next.op.as_str(), primitive)]) {
            job.queue.clear();
            crate::push_validation_error(
                &mut job.validation_errors,
                json!({"source":"validation","message":message}),
            );
            return Ok(false);
        }
        if matches!(
            next.op.as_str(),
            "mc.place" | "mc.fill_area" | "mc.blueprint"
        ) || (next.op == "actor.assign_program"
            && serde_json::from_str::<Value>(&next.args_json).is_ok_and(|args| {
                args["program"] == "build_plan"
                    && args["params"]["steps"].as_array().is_some_and(|steps| {
                        steps.iter().any(|s| {
                            matches!(
                                s["op"].as_str(),
                                Some("mc.place" | "mc.fill_area" | "mc.blueprint")
                            )
                        })
                    })
            }))
        {
            job.construction_required = Some(true);
        }
        // Even a single validated blueprint is a Body program. The host Actor
        // owns continuous execution/approach; no planner strip loop is involved.
        if next.op == "mc.blueprint" {
            let primitive: Value = serde_json::from_str(&next.args_json).map_err(|_| bad())?;
            next.args_json = json!({"program":"build_plan","params":{"steps":[{"op":next.op,"args":primitive}]}}).to_string();
            next.op = "actor.assign_program".into();
        }
        // Follow receipts finish one bounded time slice, not the standing goal.
        // Identical follow slices may dispatch again within the turn budget.
        if matches!(next.op.as_str(), "mc.goto" | "mc.stop")
            && job
                .last_done
                .as_ref()
                .is_some_and(|(op, args)| op == &next.op && args == &next.args_json)
        {
            continue;
        }
        let Some(prediction) = guard.predict(&next.op, &next.args_json)? else {
            job.guard_blocked = true;
            job.queue.clear();
            crate::push_validation_error(
                &mut job.validation_errors,
                json!({"source":"fast_policy","code":"SetAside","op":next.op,
                "reason":format!("Fast policy withheld {} under an explicit restriction or learned receipt guard; choose an allowed program, provide missing evidence, or ask the owner to revise policy.", next.op)}),
            );
            return Ok(false);
        };
        let mut predictions = vec![prediction];
        let mut args = json!({"op":next.op,"args_json":next.args_json});
        if job.parcel_workers {
            let parcels = parcel_prefix(&next, &mut job.queue);
            if !parcels.is_empty() {
                for parcel in &parcels {
                    if let Err(message) =
                        validation::completed_fill(job, &[(next.op.as_str(), parcel.clone())])
                    {
                        job.queue.clear();
                        crate::push_validation_error(
                            &mut job.validation_errors,
                            json!({"source":"validation","message":message}),
                        );
                        return Ok(false);
                    }
                    let Some(prediction) = guard.predict(&next.op, &parcel.to_string())? else {
                        job.guard_blocked = true;
                        job.queue.clear();
                        crate::push_validation_error(
                            &mut job.validation_errors,
                            json!({"source":"fast_policy","code":"SetAside","op":next.op,
                "reason":format!("Fast policy withheld {} under an explicit restriction or learned receipt guard; choose an allowed program, provide missing evidence, or ask the owner to revise policy.", next.op)}),
                        );
                        return Ok(false);
                    };
                    predictions.push(prediction);
                }
                args["parcels"] = json!(parcels);
                // Retain the complete dispatched geometry in receipt history as well
                // as on the coordinator wire. Prediction pins stay per parcel.
                let mut historical: Value =
                    serde_json::from_str(&next.args_json).map_err(|_| bad())?;
                historical["parcels"] = args["parcels"].clone();
                next.args_json = historical.to_string();
            }
        }
        // Piggyback status-bar progress on the real action, not a separate report.
        args["progress"] = output::mission_progress(job, "acting");
        let cap = if next.op == "factory.request" {
            "factory.request"
        } else if next.op == "actor.assign_program" {
            "actor.assign_program"
        } else {
            "minecraft.act"
        };
        let id = emit(ctx, cap, args, &job.correlation)?;
        job.flight = Some(Flight {
            origin_request: job.active_request.clone(),
            id,
            op: next.op,
            args_json: next.args_json,
            superseded: false,
            from_suspended: false,
            from_goal_uid: 0,
            predictions,
            survey: false,
        });
        return Ok(true);
    }
    Ok(false)
}
