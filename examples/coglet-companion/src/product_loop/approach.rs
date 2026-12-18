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
    if reach
        && matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
        && y < 318
    {
        // #1052: an upper story's cell sits above a finished room. Overhead and
        // outside stances are occluded by the new shell, but the room below has
        // a clear ray up to the cell. Probe once from two cells under it, right
        // as the last resort, after every established overhead/side stance.
        let target = json!({
            "x": x.clamp(-30_000_000, 30_000_000),
            "y": y.saturating_sub(2).clamp(-64, 319),
            "z": z.clamp(-30_000_000, 30_000_000), "r": 1
        });
        if !candidates.contains(&target) {
            candidates.push(target);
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
    for (index, approach) in candidates.into_iter().enumerate() {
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
        let moved = fabric
            .call_until(
                "mc.goto".to_string(),
                json!({"body": body, "args": approach, "deadline_s": flight_seconds, "_product_action": action_id}),
                recovery_end,
            )
            .await?;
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
mod tests {
    use super::*;
    use crate::telemetry::Telemetry;
    use futures_util::{SinkExt, StreamExt};

    fn rej(code: &str) -> Value {
        json!({"status": "rejected", "code": code, "note": "block rule refused", "evidence": {}})
    }

    fn run_creative_place_case(
        pos: Value,
        args: Value,
        responses: Vec<Value>,
    ) -> (Value, Vec<Value>) {
        run_creative_place_case_with_budget(
            pos,
            args,
            responses,
            std::time::Duration::from_secs(15),
            std::time::Duration::ZERO,
        )
    }

    fn run_creative_place_case_with_budget(
        pos: Value,
        args: Value,
        responses: Vec<Value>,
        budget: std::time::Duration,
        movement_delay: std::time::Duration,
    ) -> (Value, Vec<Value>) {
        let mut idx = 0usize;
        run_creative_place_responder_with_budget(
            pos,
            args,
            move |_| {
                let result = responses
                    .get(idx)
                    .or_else(|| responses.last())
                    .cloned()
                    .unwrap();
                idx += 1;
                result
            },
            budget,
            movement_delay,
        )
    }

    fn run_creative_place_responder(
        pos: Value,
        args: Value,
        respond: impl FnMut(&Value) -> Value + Send + 'static,
    ) -> (Value, Vec<Value>) {
        run_creative_place_responder_with_budget(
            pos,
            args,
            respond,
            std::time::Duration::from_secs(15),
            std::time::Duration::ZERO,
        )
    }

    fn run_creative_place_responder_with_budget(
        pos: Value,
        args: Value,
        respond: impl FnMut(&Value) -> Value + Send + 'static,
        budget: std::time::Duration,
        movement_delay: std::time::Duration,
    ) -> (Value, Vec<Value>) {
        run_creative_op_responder_with_budget(
            "mc.place",
            pos,
            args,
            respond,
            budget,
            movement_delay,
        )
    }

    fn run_creative_op_responder_with_budget(
        op: &'static str,
        pos: Value,
        args: Value,
        respond: impl FnMut(&Value) -> Value + Send + 'static,
        budget: std::time::Duration,
        movement_delay: std::time::Duration,
    ) -> (Value, Vec<Value>) {
        run_op_responder(op, true, pos, args, respond, budget, movement_delay)
    }

    fn run_op_responder(
        op: &'static str,
        creative: bool,
        pos: Value,
        args: Value,
        mut respond: impl FnMut(&Value) -> Value + Send + 'static,
        budget: std::time::Duration,
        movement_delay: std::time::Duration,
    ) -> (Value, Vec<Value>) {
        tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async move {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1", "data": {"capabilities": {"creative": true}}}]}
                }).to_string().into())).await.unwrap();
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    let moving = req["method"] == "mc.goto";
                    let result = respond(&req);
                    tx_calls.send(req).unwrap();
                    if moving && !movement_delay.is_zero() {
                        // Advance virtual time only after the request is observed;
                        // real sockets remain on a running clock during handshake.
                        tokio::time::advance(movement_delay).await;
                    }
                    // Null models an adapter that never sends a receipt.
                    if result.is_null() { continue; }
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": id, "result": result
                    }).to_string().into())).await.unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
            {
                let owner = json!({"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"});
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1", "data": {"capabilities": {"creative": creative}}}]);
                t.state = json!({"body": "h_1", "data": {"pos": pos, "owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": owner});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Build", "flight": {"id": "act_1", "superseded": false}}});
            }
            // Keep virtual time frozen across dispatch and socket processing.
            // A runnable task prevents Tokio auto-advance while waiting for I/O.
            tokio::time::pause();
            let clock_guard = tokio::spawn(async { loop { tokio::task::yield_now().await; } });
            let outcome = call_with_approach_budget(&fabric, op, &json!("h_1"), &args, &json!("act_1"), &telemetry, &paused, budget).await.unwrap_or_else(|error| json!({"error": error}));
            let mut calls = Vec::new();
            while let Ok(c) = rx_calls.try_recv() { calls.push(c); }
            clock_guard.abort();
            tokio::time::resume();
            drop(fabric);
            server.abort();
            (outcome, calls)
        })
    }

    #[path = "dig.rs"]
    mod dig_tests;

    #[test]
    fn creative_sandbox_place_retries_once_after_goto_on_out_of_reach() {
        let args = json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"});
        let arrived = json!({"status": "done", "code": "arrived"});
        let placed = json!({"status": "done", "code": "placed", "evidence": {"completed": 1}});
        let (out, calls) = run_creative_place_case(
            Value::Null,
            args.clone(),
            vec![rej("out_of_reach"), arrived, placed],
        );
        assert_eq!(out["result"]["status"], "done");
        assert_eq!(calls.len(), 3);
        assert_eq!(
            (
                &calls[0]["method"],
                &calls[1]["method"],
                &calls[2]["method"]
            ),
            (&json!("mc.place"), &json!("mc.goto"), &json!("mc.place"))
        );
        assert_eq!(
            calls[1]["params"]["args"],
            json!({"x": 248, "y": 78, "z": 8, "r": 1})
        );
        assert_eq!(calls[1]["params"]["deadline_s"], 1);
        assert_eq!(calls[2]["params"]["args"], args);
    }

    #[test]
    fn cottage_reaches_interior_before_blocked_overhead_can_time_out() {
        // Model a straight flight from outside through the east doorway at
        // (390, 79, 8). This tests ordering, not Fabric pathfinding or raycasts.
        let args = json!({"x": 388, "y": 78, "z": 8, "block": "minecraft:red_bed"});
        let mut feet = (392, 79, 8);
        let start = json!({"x": feet.0, "y": feet.1, "z": feet.2});
        let (out, calls) = run_creative_place_responder(start, args.clone(), move |req| {
            if req["method"] == "mc.goto" {
                let t = &req["params"]["args"];
                let destination = (
                    t["x"].as_i64().unwrap(),
                    t["y"].as_i64().unwrap(),
                    t["z"].as_i64().unwrap(),
                );
                // A blocked flight can consume the entire recovery allowance.
                // Only the open row below the roof is traversable in this fixture.
                if !matches!(destination, (387..=389, 79, 8)) {
                    return json!({"status": "timed_out", "code": "deadline"});
                }
                feet = destination;
                return json!({"status": "done", "code": "arrived",
                    "evidence": {"pos": {"x": feet.0, "y": feet.1, "z": feet.2}}});
            }
            if feet == (388, 79, 8) {
                json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
            } else {
                rej("out_of_reach")
            }
        });
        assert_eq!(out["result"]["code"], "placed", "{calls:?}");
        assert_eq!(calls.len(), 3);
        assert_eq!(calls[1]["method"], "mc.goto");
        assert_eq!(
            calls[1]["params"]["args"],
            json!({"x": 388, "y": 79, "z": 8, "r": 1})
        );
        assert_eq!(calls[2]["method"], "mc.place");
        assert_eq!(calls[2]["params"]["args"], args);
    }

    #[test]
    fn creative_sandbox_place_tries_side_fallbacks_when_overhead_still_out_of_reach() {
        let args = json!({"x": 343, "y": 78, "z": 8, "block": "minecraft:spruce_leaves"});
        let arrived = json!({"status": "done", "code": "arrived"});
        let mut replies = vec![rej("out_of_reach")];
        for _ in 0..6 {
            replies.extend([arrived.clone(), rej("out_of_reach")]);
        }
        replies.extend([arrived, json!({"status": "done", "code": "placed"})]);
        let (out, calls) = run_creative_place_case(Value::Null, args.clone(), replies);
        assert_eq!(out["result"]["code"], "placed");
        assert_eq!(calls.len(), 15);
        for (pair, (x, y, z)) in calls[1..].chunks_exact(2).zip([
            (343, 79, 8),
            (344, 79, 8),
            (342, 79, 8),
            (343, 79, 9),
            (343, 79, 7),
            (343, 80, 8),
            (345, 78, 8),
        ]) {
            assert_eq!(pair[0]["method"], "mc.goto");
            assert_eq!(
                pair[0]["params"]["args"],
                json!({"x": x, "y": y, "z": z, "r": 1})
            );
            assert_eq!(
                pair[0]["params"]["deadline_s"],
                if pair[0]["params"]["args"]["y"] == 79 {
                    1
                } else {
                    15
                }
            );
            assert_eq!(pair[1]["method"], "mc.place");
            assert_eq!(pair[1]["params"]["args"], args);
        }
    }

    #[test]
    fn upper_story_place_stands_in_room_below_when_overhead_and_sides_are_occluded() {
        // #1052: L2 stories. Every overhead/side stance for an upper-floor cell is
        // occluded, so the placement is only reachable from inside the room below
        // (feet two cells under the cell). The fake Fabric models that geometry.
        let args = json!({"x": 390, "y": 81, "z": 8, "block": "minecraft:oak_planks"});
        let stance = std::sync::Arc::new(std::sync::Mutex::new(json!(null)));
        let seen = stance.clone();
        let (out, calls) = run_creative_place_responder(Value::Null, args.clone(), move |req| {
            if req["method"] == "mc.goto" {
                *seen.lock().unwrap() = req["params"]["args"].clone();
                return json!({"status": "done", "code": "arrived"});
            }
            let at = seen.lock().unwrap().clone();
            if at["y"] == 79 && at["x"] == 390 && at["z"] == 8 {
                json!({"status": "done", "code": "placed"})
            } else {
                rej("out_of_reach")
            }
        });
        assert_eq!(out["result"]["code"], "placed");
        let last_goto = calls
            .iter()
            .rev()
            .find(|c| c["method"] == "mc.goto")
            .unwrap();
        assert_eq!(
            last_goto["params"]["args"],
            json!({"x": 390, "y": 79, "z": 8, "r": 1})
        );
        assert_eq!(calls.last().unwrap()["params"]["args"], args);
    }

    #[test]
    fn christmas_tree_side_approach_retries_below_canopy() {
        // Loopback geometry fixture, not a physical Fabric acceptance claim:
        // elevated endpoints remain occluded; a lateral endpoint at ornament
        // height has an unobstructed ray. The receipt producer uses the actual
        // requested endpoint instead of scripting success on the Nth retry.
        let args = json!({"x": 344, "y": 78, "z": 8, "block": "minecraft:red_wool"});
        let mut feet = json!({"x": 340, "y": 77, "z": 8});
        let (out, calls) = run_creative_place_responder(feet.clone(), args.clone(), move |req| {
            if req["method"] == "mc.goto" {
                feet = req["params"]["args"].clone();
                return json!({"status": "done", "code": "arrived", "evidence": {"pos": feet}});
            }
            if feet["y"] == 78 && feet["x"] == 346 && feet["z"] == 8 {
                json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
            } else {
                rej("out_of_reach")
            }
        });
        assert_eq!(
            out["result"]["code"], "placed",
            "recovery must try a viewpoint below the canopy"
        );
        assert_eq!(calls.len(), 15);
        assert_eq!(
            calls[13]["params"]["args"],
            json!({"x": 346, "y": 78, "z": 8, "r": 1})
        );
        assert_eq!(calls[14]["params"]["args"], args);
        assert!(calls.iter().all(|c| c["params"]["body"] == "h_1"));
    }

    #[test]
    fn layered_foliage_retries_below_an_occluding_upper_tier() {
        let args = json!({"x": 343, "y": 78, "z": 8, "block": "minecraft:spruce_leaves"});
        let arrived = json!({"status": "done", "code": "arrived"});
        let mut replies = vec![rej("out_of_reach")];
        // Refuse five interior stances, overhead, then four target-height
        // sides before allowing the first lower side below the upper tier.
        for _ in 0..10 {
            replies.extend([arrived.clone(), rej("out_of_reach")]);
        }
        replies.extend([arrived, json!({"status": "done", "code": "placed"})]);
        let (out, calls) = run_creative_place_case(Value::Null, args.clone(), replies);
        assert_eq!(out["result"]["code"], "placed");
        assert_eq!(calls.len(), 23);
        assert_eq!(
            calls[21]["params"]["args"],
            json!({"x": 345, "y": 77, "z": 8, "r": 1})
        );
        assert_eq!(calls[22]["params"]["args"], args);
    }

    #[test]
    fn cottage_recovery_reduces_wire_deadlines_across_reach_refusals() {
        let (_, calls) = run_creative_place_case_with_budget(
            Value::Null,
            json!({"x": 390, "y": 78, "z": 8, "block": "minecraft:oak_planks"}),
            vec![
                rej("out_of_reach"),
                json!({"status": "done", "code": "arrived"}),
                rej("out_of_reach"),
                json!({"status": "done", "code": "arrived"}),
                json!({"status": "done", "code": "placed"}),
            ],
            std::time::Duration::from_millis(1900),
            std::time::Duration::from_millis(1000),
        );
        assert_eq!(calls.len(), 4);
        assert_eq!(calls[1]["params"]["deadline_s"], 1);
        assert_eq!(calls[2]["params"]["deadline_s"], 1);
        assert_eq!(calls[3]["params"]["deadline_s"], 1);
    }

    #[test]
    fn cottage_recovery_missing_receipt_surfaces_uncertainty_without_replay() {
        let (out, calls) = run_creative_place_case_with_budget(
            Value::Null,
            json!({"x": 390, "y": 78, "z": 8, "block": "minecraft:oak_planks"}),
            vec![rej("out_of_reach"), Value::Null],
            std::time::Duration::from_secs(1),
            std::time::Duration::from_secs(2),
        );
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[1]["method"], "mc.goto");
        assert_eq!(
            out["error"],
            "Fabric deadline; effects uncertain (not retried)"
        );
    }

    #[test]
    fn cottage_recovery_does_not_renew_budget_after_late_arrival() {
        // A missing/late arrival must not consume Fabric's separate 65s wait.
        // Surface uncertain effects; never replay placement or start a new stance.
        let (out, calls) = run_creative_place_case_with_budget(
            Value::Null,
            json!({"x": 390, "y": 78, "z": 8, "block": "minecraft:oak_planks"}),
            vec![
                rej("out_of_reach"),
                json!({"status": "done", "code": "arrived"}),
            ],
            std::time::Duration::from_secs(1),
            std::time::Duration::from_secs(2),
        );
        assert_eq!(
            calls.len(),
            2,
            "spent recovery budget must return to the planner"
        );
        assert_eq!(calls[1]["method"], "mc.goto");
        assert!(out["error"].as_str().unwrap().contains("effects uncertain"));
    }

    #[test]
    fn christmas_tree_approach_deadline_does_not_start_four_more_flights() {
        let deadline = json!({"status": "timed_out", "code": "deadline", "evidence": {"pos": {"x": 340.5, "y": 77, "z": 8.5}}});
        let (out, calls) = run_creative_place_case(
            Value::Null,
            json!({"x": 344, "y": 78, "z": 8, "block": "minecraft:spruce_leaves"}),
            vec![
                rej("out_of_reach"),
                deadline.clone(),
                deadline.clone(),
                deadline.clone(),
                deadline.clone(),
                deadline.clone(),
                deadline,
            ],
        );
        assert_eq!(
            calls.len(),
            7,
            "an exhausted flight must return to the planner, not renew its deadline at every fallback"
        );
        // Keep the original operation's receipt, not a goto receipt mislabeled as placement.
        assert_eq!(out["result"]["status"], "rejected");
        assert_eq!(out["result"]["code"], "out_of_reach");
    }

    #[test]
    fn fountain_pedestal_recovers_below_completed_stone_bowl() {
        let args = json!({"x": 3, "y": 80, "z": 0, "block": "minecraft:stone_bricks"});
        let arrived = json!({"status": "done", "code": "arrived"});
        let mut replies = vec![rej("out_of_reach")];
        for _ in 0..5 {
            replies.push(json!({"status": "timed_out", "code": "deadline"}));
        }
        // The owned Fabric fountain-approach test proves these elevated rays
        // are blocked by the completed bowl, while the lower side remains open.
        for _ in 0..5 {
            replies.extend([arrived.clone(), rej("out_of_reach")]);
        }
        replies.extend([arrived, json!({"status": "done", "code": "placed"})]);
        let (out, calls) = run_creative_place_case(Value::Null, args.clone(), replies);
        assert_eq!(out["result"]["code"], "placed");
        assert_eq!(calls.len(), 18);
        assert_eq!(
            calls[16]["params"]["args"],
            json!({"x": 5, "y": 79, "z": 0, "r": 1})
        );
        assert_eq!(calls[17]["params"]["args"], args);
    }

    fn partial_clear_reach_failure(changed: usize) -> Value {
        let rows: Vec<Value> = (0..changed)
            .map(|i| json!({"pos": {"x": i, "y": 80, "z": 0}, "from": "minecraft:stone", "to": "minecraft:air"}))
            .collect();
        json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
               "evidence": {"changed": rows, "skipped": [], "completed": changed}})
    }

    fn run_clear_case(responses: Vec<Value>) -> (Value, Vec<Value>) {
        let mut idx = 0usize;
        run_creative_op_responder_with_budget(
            "mc.clear_area",
            Value::Null,
            json!({"x": -61, "y": 79, "z": -3, "x2": -12, "y2": 109, "z2": 46, "floor_y": 79}),
            move |_| {
                let r = responses
                    .get(idx)
                    .or_else(|| responses.last())
                    .cloned()
                    .unwrap();
                idx += 1;
                r
            },
            std::time::Duration::from_secs(15),
            std::time::Duration::ZERO,
        )
    }

    #[test]
    fn clear_area_recovers_from_partial_progress_out_of_reach_failure() {
        // Regression (#993): a clear that cleared some cells and then drifted out of
        // reach used to be returned as `failed`, stalling the level episode.
        let done = json!({"status": "done", "code": "cleared", "evidence": {"changed": [], "skipped": [], "completed": 4}});
        let (out, calls) = run_clear_case(vec![
            partial_clear_reach_failure(3),
            json!({"status": "done", "code": "arrived"}),
            done,
        ]);
        assert_eq!(out["result"]["status"], "done");
        let methods: Vec<_> = calls
            .iter()
            .map(|c| c["method"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(methods, ["mc.clear_area", "mc.goto", "mc.clear_area"]);
        // Same bounds and floor are re-issued: nothing outside the owner's region.
        assert_eq!(calls[2]["params"]["args"], calls[0]["params"]["args"]);
    }

    #[test]
    fn clear_area_partial_failure_recovery_is_bounded_and_non_reach_never_replays() {
        let mut responses = Vec::new();
        for _ in 0..8 {
            responses.push(partial_clear_reach_failure(3));
            responses.push(json!({"status": "done", "code": "arrived"}));
        }
        responses.push(partial_clear_reach_failure(3));
        let (out, calls) = run_clear_case(responses);
        // Every retry stays out of reach: bounded candidate list, last refusal surfaces.
        assert!(
            calls.len() < 17,
            "approach retries must be bounded: {}",
            calls.len()
        );
        assert_eq!(out["result"]["status"], "failed");

        let protected = json!({"status": "failed", "code": "interrupted", "note": "not_in_claim",
            "evidence": {"changed": [{"pos": {"x": 1, "y": 80, "z": 0}}], "skipped": [], "completed": 1}});
        let (_, calls) = run_clear_case(vec![protected]);
        assert_eq!(
            calls.len(),
            1,
            "non-reach partial failures are never replayed"
        );

        let truncated = json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
            "evidence": {"changed": [], "skipped": [], "completed": 2, "truncated": true}});
        let (_, calls) = run_clear_case(vec![truncated]);
        assert_eq!(
            calls.len(),
            1,
            "truncated evidence is uncertain and never replayed"
        );
    }

    #[test]
    fn partial_reach_recovery_is_limited_to_clear_area() {
        let receipt = json!({"result": partial_clear_reach_failure(2)});
        assert!(is_recoverable_reach_refusal("mc.clear_area", &receipt));
        assert!(!is_recoverable_reach_refusal("mc.place", &receipt));
        assert!(!is_recoverable_reach_refusal("mc.fill_area", &receipt));
    }

    #[test]
    fn creative_sandbox_place_never_revisits_clamped_targets() {
        for code in ["out_of_reach", "occupied"] {
            let args = json!({"x": -30_000_000, "y": 319, "z": -30_000_000});
            let (_, calls) = run_creative_place_case(args.clone(), args, vec![rej(code)]);
            let targets: Vec<_> = calls.iter().skip(1).map(|c| &c["params"]["args"]).collect();
            assert_eq!(targets.len(), 6);
            assert!(
                targets
                    .iter()
                    .enumerate()
                    .all(|(i, t)| !targets[..i].contains(t))
            );
        }
    }

    #[test]
    fn creative_sandbox_place_steps_aside_on_self_overlap_occupied() {
        let args = json!({"x": 344, "y": 80, "z": 8, "block": "minecraft:spruce_log"});
        let arrived = json!({"status": "done", "code": "arrived", "evidence": {"pos": {"x": 346.5, "y": 82.0, "z": 8.5}}});
        let placed = json!({"status": "done", "code": "placed", "evidence": {"completed": 1}});
        for pos in [
            json!({"x": 344, "y": 80, "z": 8}),
            json!({"x": 343, "y": 78, "z": 7}),
        ] {
            let (out, calls) = run_creative_place_case(
                pos,
                args.clone(),
                vec![rej("occupied"), arrived.clone(), placed.clone()],
            );
            assert_eq!(out["result"]["status"], "done");
            assert_eq!(calls.len(), 3);
            assert_eq!(calls[1]["method"], "mc.goto");
            assert_eq!(
                calls[1]["params"]["args"],
                json!({"x": 346, "y": 82, "z": 8, "r": 1})
            );
            assert_eq!(calls[1]["params"]["deadline_s"], 15);
        }
    }

    #[test]
    fn creative_sandbox_place_does_not_retry_occupied_when_not_self_overlapping() {
        let args = json!({"x": 344, "y": 80, "z": 8, "block": "minecraft:spruce_log"});
        for pos in [
            json!({"x": 346, "y": 80, "z": 8}),
            json!({"x": 344, "y": 81, "z": 8}),
        ] {
            let (out, calls) = run_creative_place_case(pos, args.clone(), vec![rej("occupied")]);
            assert_eq!(
                (&out["result"]["status"], &out["result"]["code"]),
                (&json!("rejected"), &json!("occupied"))
            );
            assert_eq!(calls.len(), 1);
        }
        let arrived = json!({"status": "done", "code": "arrived", "evidence": {"pos": {"x": 346.5, "y": 82.0, "z": 8.5}}});
        let (out, calls) = run_creative_place_case(
            json!({"x": 344, "y": 80, "z": 8}),
            args,
            vec![rej("occupied"), arrived, rej("occupied")],
        );
        assert_eq!(out["result"]["status"], "rejected");
        assert_eq!(calls.len(), 3);
    }
}
