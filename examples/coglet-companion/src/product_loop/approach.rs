//! Bounded creative-sandbox approach retry for out-of-reach and self-overlap rejections.
use super::program::{authorized_body, deadline_s, receipt_result, receipt_status};
use super::*;

/// A reach refusal that is safe to recover from by approaching and re-issuing `op`.
/// Zero-change refusals are always safe. `mc.clear_area` is idempotent over its own
/// bounds (cleared cells are skipped as `already_air`), so a receipt-backed
/// `failed/interrupted:out_of_reach` that made partial progress may be re-issued too.
/// Anything truncated, or a non-reach failure, is never replayed.
fn is_recoverable_reach_refusal(op: &str, receipt: &Value) -> bool {
    is_zero_change_reach_refusal(receipt)
        || (op == "mc.clear_area" && is_partial_clear_reach_refusal(receipt))
}

fn is_partial_clear_reach_refusal(receipt: &Value) -> bool {
    if receipt["truncated"] == true {
        return false;
    }
    let inner = receipt_result(receipt);
    let evidence = &inner["evidence"];
    let reach_code = |s: Option<&str>| matches!(s, Some("out_of_reach" | "too_far"));
    inner["status"].as_str() == Some("failed")
        && (reach_code(inner["code"].as_str())
            || (inner["code"].as_str() == Some("interrupted")
                && reach_code(inner["note"].as_str())))
        && evidence["truncated"] != true
        && evidence["changed"].is_array()
        && evidence["completed"].is_u64()
        && evidence["skipped"].as_array().is_none_or(|a| {
            a.iter()
                .all(|cell| matches!(cell["code"].as_str(), Some("already_air" | "filtered")))
        })
}

fn is_zero_change_reach_refusal(receipt: &Value) -> bool {
    if receipt["truncated"] == true {
        return false;
    }
    let inner = receipt_result(receipt);
    let status = inner["status"].as_str();
    let code = inner["code"].as_str();
    let note = inner["note"].as_str();
    let evidence = &inner["evidence"];
    if evidence["truncated"] == true {
        return false;
    }
    let reach_code = |s: Option<&str>| matches!(s, Some("out_of_reach" | "too_far"));
    let no_changes = evidence
        .get("changed")
        .is_none_or(|c| c.as_array().is_some_and(|a| a.is_empty()));
    let no_completed = evidence
        .get("completed")
        .is_none_or(|c| c.as_u64() == Some(0));
    let no_skips = evidence.get("skipped").is_none_or(|s| {
        s.as_array().is_some_and(|a| {
            a.iter()
                .all(|cell| matches!(cell["code"].as_str(), Some("already_air" | "filtered")))
        })
    });
    if status == Some("rejected") && reach_code(code) {
        return no_changes && no_completed && no_skips;
    }
    status == Some("failed")
        && (reach_code(code) || (code == Some("interrupted") && reach_code(note)))
        && evidence["changed"].as_array().is_some_and(|a| a.is_empty())
        && evidence["completed"].as_u64() == Some(0)
        && no_skips
}

fn approach_target(op: &str, args: &Value) -> Option<Value> {
    if !matches!(
        op,
        "mc.place" | "mc.dig" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint"
    ) {
        return None;
    }
    let (x, y, z) = (
        args["x"].as_i64()?,
        args["y"].as_i64()?,
        args["z"].as_i64()?,
    );
    let clamp_xz = |v: i64| v.clamp(-30_000_000, 30_000_000);
    let clamp_y = |v: i64| v.clamp(-64, 319);
    let side_x = if x > -29_999_998 {
        clamp_xz(x - 2)
    } else {
        clamp_xz(x + 2)
    };
    if matches!(op, "mc.place" | "mc.dig") {
        return Some(if y >= 318 {
            json!({"x": side_x, "y": clamp_y(y), "z": clamp_xz(z), "r": 1})
        } else {
            json!({"x": clamp_xz(x), "y": clamp_y(y + 2), "z": clamp_xz(z), "r": 1})
        });
    }
    if op == "mc.blueprint" {
        let (sx, sy, sz) = (
            args.pointer("/size/x").and_then(Value::as_i64).unwrap_or(1),
            args.pointer("/size/y").and_then(Value::as_i64).unwrap_or(1),
            args.pointer("/size/z").and_then(Value::as_i64).unwrap_or(1),
        );
        let top_y = y.saturating_add(sy).saturating_add(1);
        return Some(if top_y > 319 {
            json!({"x": side_x, "y": clamp_y(y), "z": clamp_xz(z), "r": 1})
        } else {
            json!({
                "x": clamp_xz(x + (sx - 1) / 2),
                "y": clamp_y(top_y),
                "z": clamp_xz(z + (sz - 1) / 2),
                "r": 1
            })
        });
    }
    let mid = |a: i64, b: Option<i64>| b.map_or(a, |v| (a + v).div_euclid(2));
    let x2 = args["x2"].as_i64().unwrap_or(x);
    let top_y = y.max(args["y2"].as_i64().unwrap_or(y)).saturating_add(2);
    let min_x = x.min(x2);
    let max_x = x.max(x2);
    let area_side_x = if min_x > -29_999_998 {
        clamp_xz(min_x - 2)
    } else {
        clamp_xz(max_x.saturating_add(2))
    };
    let mid_x = clamp_xz(mid(x, args["x2"].as_i64()));
    let mid_z = clamp_xz(mid(z, args["z2"].as_i64()));
    Some(if top_y > 319 {
        json!({"x": area_side_x, "y": clamp_y(y.max(args["y2"].as_i64().unwrap_or(y))), "z": mid_z, "r": 1})
    } else {
        json!({"x": mid_x, "y": clamp_y(top_y), "z": mid_z, "r": 1})
    })
}

fn is_creative_sandbox(telemetry: &Shared) -> bool {
    let Ok(t) = telemetry.lock() else {
        return false;
    };
    if t.product["active"]["play_profile"].as_str() == Some("creative-sandbox") {
        return true;
    }
    let Some(body_id) = t.binding["body"].as_str() else {
        return false;
    };
    t.bodies
        .as_array()
        .and_then(|bodies| bodies.iter().find(|b| b["body"].as_str() == Some(body_id)))
        .and_then(|body| body.pointer("/data/capabilities/creative"))
        .and_then(Value::as_bool)
        == Some(true)
}

fn extract_pos(pos: &Value) -> Option<(f64, f64, f64)> {
    Some((pos["x"].as_f64()?, pos["y"].as_f64()?, pos["z"].as_f64()?))
}

fn current_self_pos(telemetry: &Shared) -> Option<(f64, f64, f64)> {
    telemetry
        .lock()
        .ok()
        .and_then(|t| extract_pos(&t.state["data"]["pos"]))
}

fn overlaps_cell((px, py, pz): (f64, f64, f64), args: &Value) -> bool {
    let (Some(x), Some(y), Some(z)) = (args["x"].as_f64(), args["y"].as_f64(), args["z"].as_f64())
    else {
        return false;
    };
    (x - 1.0..=x + 1.5).contains(&px)
        && (y - 2.0..y + 1.0).contains(&py)
        && (z - 1.0..=z + 1.5).contains(&pz)
}

fn is_self_overlap_occupied(
    op: &str,
    args: &Value,
    receipt: &Value,
    pos: Option<(f64, f64, f64)>,
) -> bool {
    let inner = receipt_result(receipt);
    op == "mc.place"
        && inner["status"] == "rejected"
        && inner["code"] == "occupied"
        && pos.is_some_and(|p| overlaps_cell(p, args))
}

pub(super) async fn call_with_approach(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
) -> Result<Value> {
    call_with_approach_budget(
        fabric,
        op,
        body,
        args,
        action_id,
        telemetry,
        paused,
        std::time::Duration::from_secs(15),
    )
    .await
}

async fn call_with_approach_budget(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    budget: std::time::Duration,
) -> Result<Value> {
    let first = fabric
        .call(
            op.to_string(),
            json!({"body": body, "args": args, "deadline_s": deadline_s(op), "_product_action": action_id}),
        )
        .await;
    let Ok(ref receipt) = first else { return first };
    if !is_creative_sandbox(telemetry) {
        return first;
    }
    let mut self_pos = current_self_pos(telemetry);
    let reach = is_recoverable_reach_refusal(op, receipt);
    let self_overlap = is_self_overlap_occupied(op, args, receipt, self_pos);
    if !reach && !self_overlap {
        return first;
    }
    let mut candidates = Vec::new();
    if reach
        && matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
        && y < 318
    {
        // A blocked overhead or wall flight can spend the entire budget.
        // Try the room's center and adjacent cells first, one block above
        // the placement so the helper's feet stay clear of the target.
        for (dx, dz) in [(0i64, 0i64), (1, 0), (-1, 0), (0, 1), (0, -1)] {
            let target = json!({
                "x": x.saturating_add(dx).clamp(-30_000_000, 30_000_000),
                "y": (y + 1).clamp(-64, 319),
                "z": z.saturating_add(dz).clamp(-30_000_000, 30_000_000), "r": 1
            });
            if !candidates.contains(&target) {
                candidates.push(target);
            }
        }
    }
    if reach {
        let Some(target) = approach_target(op, args) else {
            return first;
        };
        if !candidates.contains(&target) {
            candidates.push(target);
        }
    }
    if matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    {
        // A canopy can occlude elevated placement rays. Reach refusals fall
        // back to target-height sides; self-overlap retains an elevated escape.
        // Preserve the lower-side fallback for completed upper tiers.
        for stance_y in [
            if reach { y } else { y.saturating_add(2) },
            y.saturating_sub(1),
        ] {
            for (dx, dz) in [(2i64, 0i64), (-2, 0), (0, 2), (0, -2)] {
                let target = json!({
                    "x": x.saturating_add(dx).clamp(-30_000_000, 30_000_000),
                    "y": stance_y.clamp(-64, 319),
                    "z": z.saturating_add(dz).clamp(-30_000_000, 30_000_000), "r": 1
                });
                if !candidates.contains(&target) {
                    candidates.push(target);
                }
            }
        }
    }
    // Interior probes must not starve the established overhead/lower-side
    // recovery (e.g. a fountain's solid bowl). A confirmed one-second navigation
    // timeout is safe to move past; missing receipts still propagate uncertainty.
    let interior_probes = if reach
        && matches!(op, "mc.place" | "mc.dig")
        && args["y"].as_i64().is_some_and(|y| y < 318)
    {
        candidates.len().min(5)
    } else {
        0
    };
    // One recovery allowance for all candidate flights AND placement retries.
    // Fresh per-candidate deadlines can otherwise keep a cottage build busy
    // through the observer's entire deadline without returning to Slow.
    let recovery_end = tokio::time::Instant::now() + budget;
    let mut latest = first;
    'candidates: for (index, approach) in candidates.into_iter().enumerate() {
        let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
        let probe = index < interior_probes;
        let flight_seconds = remaining
            .as_secs_f64()
            .ceil()
            .min(if probe { 1.0 } else { 15.0 }) as u64;
        if flight_seconds == 0 {
            break;
        }

        let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
            break;
        };
        let mut body = body;
        let moved = loop {
            let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
            let seconds = remaining.as_secs_f64().ceil().min(flight_seconds as f64) as u64;
            if seconds == 0 {
                break 'candidates;
            }
            let moved = fabric
                .call_until(
                    "mc.goto".to_string(),
                    json!({"body": body, "args": approach, "deadline_s": seconds, "_product_action": action_id}),
                    recovery_end,
                )
                .await?;
            let result = receipt_result(&moved);
            if result["status"] != "rejected" || result["code"] != "rate_limited" {
                break moved;
            }
            // Admission was definitively refused: no movement occurred. Keep
            // this stance instead of burning every candidate in the same
            // rolling-second limit window. Never retry uncertain receipts.
            let wake = tokio::time::Instant::now() + std::time::Duration::from_secs(1);
            if wake >= recovery_end {
                break 'candidates;
            }
            tokio::time::sleep_until(wake).await;
            let Some(current) = authorized_body(telemetry, paused, action_id, None) else {
                break 'candidates;
            };
            body = current;
        };
        if receipt_status(&moved) == Some("timed_out") {
            if probe {
                continue;
            }
            // A spent approach deadline is the end of this recovery attempt, not
            // a fresh 15s allowance for every cardinal fallback. Return the actual
            // work refusal so Slow can replan without consuming the observer budget.
            break;
        }
        if receipt_status(&moved) != Some("done") {
            continue;
        }
        if let Some(pos) = extract_pos(&receipt_result(&moved)["evidence"]["pos"])
            .or_else(|| current_self_pos(telemetry))
        {
            self_pos = Some(pos);
        }
        let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
        let retry_seconds = remaining.as_secs_f64().ceil().min(deadline_s(op) as f64) as u64;
        if retry_seconds == 0 {
            break;
        }
        let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
            break;
        };
        match fabric
            .call_until(
                op.to_string(),
                json!({"body": body, "args": args, "deadline_s": retry_seconds, "_product_action": action_id}),
                recovery_end,
            )
            .await
        {
            Ok(receipt)
                if is_recoverable_reach_refusal(op, &receipt)
                    || is_self_overlap_occupied(op, args, &receipt, self_pos) =>
            {
                latest = Ok(receipt);
            }
            other => return other,
        }
    }
    latest
}

#[cfg(test)]
#[path = "approach_tests.rs"]
mod tests;
