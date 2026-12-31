use super::*;
use crate::telemetry::Telemetry;
use futures_util::{SinkExt, StreamExt};

fn rej(code: &str) -> Value {
    json!({"status": "rejected", "code": code, "note": "block rule refused", "evidence": {}})
}

fn run_creative_place_case(pos: Value, args: Value, responses: Vec<Value>) -> (Value, Vec<Value>) {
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
    run_creative_op_responder_with_budget("mc.place", pos, args, respond, budget, movement_delay)
}

pub(super) fn run_creative_op_responder_with_budget(
    op: &'static str,
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
) -> (Value, Vec<Value>) {
    run_op_with_hook(
        op,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        |_, _, _| {},
        false,
    )
}

pub(super) fn run_op_with_hook(
    op: &'static str,
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    hook: impl FnMut(&Value, &Shared, &AtomicBool) + Send + 'static,
    actor: bool,
) -> (Value, Vec<Value>) {
    run_op_with_hook_creative(
        op,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        hook,
        actor,
        true,
    )
}

pub(super) fn run_op_with_hook_creative(
    op: &'static str,
    pos: Value,
    args: Value,
    mut respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    mut hook: impl FnMut(&Value, &Shared, &AtomicBool) + Send + 'static,
    actor: bool,
    creative: bool,
) -> (Value, Vec<Value>) {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async move {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let tmp = tempfile::tempdir().unwrap();
        let telemetry = Telemetry::open(tmp.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let server_telemetry = telemetry.clone();
        let server_paused = paused.clone();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc": "2.0", "id": "hello",
                "result": {"session": "sess_1", "bodies": [{"body": "h_1", "data": {"capabilities": {"creative": creative}}}]}
            }).to_string().into())).await.unwrap();
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                let req: Value = serde_json::from_str(&txt).unwrap();
                let id = req["id"].clone();
                let moving = req["method"] == "mc.goto";
                let result = respond(&req);
                hook(&req, &server_telemetry, &server_paused);
                tx_calls.send(req).unwrap();
                if result == json!({"test_disconnect": true}) {
                    ws.close(None).await.unwrap();
                    break;
                }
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
        if !actor { tokio::time::pause(); }
        let clock_guard = tokio::spawn(async { loop { tokio::task::yield_now().await; } });
        let outcome = if actor {
            match super::super::program::dispatch_checked_step(op, &args, 0, 0, 1, 0,
                &["already_air", "filtered"], &BTreeSet::new(), &json!({"id": "act_1"}), &telemetry, &paused, &fabric).await {
                Ok((inner, cells)) => json!({"result": inner, "confirmed_cells": cells}),
                Err(outcome) => outcome,
            }
        } else {
            let mut progress = ConfirmedProgress::default();
            let mut outcome = call_with_approach_budget(&fabric, op, &json!("h_1"), &args, &json!("act_1"), &telemetry, &paused, budget, &BTreeSet::new(), &mut progress).await.unwrap_or_else(|error| json!({"error": error}));
            outcome["confirmed_cells"] = json!(progress.completed);
            outcome
        };
        let mut calls = Vec::new();
        while let Ok(c) = rx_calls.try_recv() { calls.push(c); }
        clock_guard.abort();
        if !actor { tokio::time::resume(); }
        drop(fabric);
        server.abort();
        (outcome, calls)
    })
}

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
fn cottage_window_is_reached_from_the_adjacent_interior_cell() {
    // #1137: the west-facing window (392, 79, 11) of a low enclosed cottage.
    // Overhead stances sit in the roof, the two-block stances sit inside the
    // opposite wall or in the open, and the interior column beneath is
    // occluded by the sill. Only the floor cell beside the window has a
    // clear ray, so it must be tried before the recovery allowance is spent.
    let args = json!({"x": 392, "y": 79, "z": 11, "block": "minecraft:glass_pane"});
    let mut feet = (388, 77, 8);
    let start = json!({"x": feet.0, "y": feet.1, "z": feet.2});
    let (out, calls) = run_creative_place_responder(start, args.clone(), move |req| {
        if req["method"] == "mc.goto" {
            let t = &req["params"]["args"];
            let destination = (
                t["x"].as_i64().unwrap(),
                t["y"].as_i64().unwrap(),
                t["z"].as_i64().unwrap(),
            );
            // Only the interior floor row x<=391 below the roof is open;
            // every other flight burns its whole allowance.
            if !matches!(destination, (387..=391, 77..=78, 8..=12)) {
                return json!({"status": "timed_out", "code": "deadline"});
            }
            feet = destination;
            return json!({"status": "done", "code": "arrived",
                "evidence": {"pos": {"x": feet.0, "y": feet.1, "z": feet.2}}});
        }
        if feet == (391, 77, 11) || feet == (391, 78, 11) {
            json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
        } else {
            rej("out_of_reach")
        }
    });
    assert_eq!(out["result"]["code"], "placed", "{calls:?}");
    let last = calls.last().unwrap();
    assert_eq!(last["method"], "mc.place");
    assert_eq!(last["params"]["args"], args);
}

#[test]
fn creative_sandbox_place_tries_side_fallbacks_when_overhead_still_out_of_reach() {
    let args = json!({"x": 343, "y": 78, "z": 8, "block": "minecraft:spruce_leaves"});
    let arrived = json!({"status": "done", "code": "arrived"});
    let mut replies = vec![rej("out_of_reach")];
    for _ in 0..7 {
        replies.extend([arrived.clone(), rej("out_of_reach")]);
    }
    replies.extend([arrived, json!({"status": "done", "code": "placed"})]);
    let (out, calls) = run_creative_place_case(Value::Null, args.clone(), replies);
    assert_eq!(out["result"]["code"], "placed");
    assert_eq!(calls.len(), 17);
    for (pair, (x, y, z)) in calls[1..].chunks_exact(2).zip([
        (343, 79, 8),
        (344, 79, 8),
        (342, 79, 8),
        (343, 79, 9),
        (343, 79, 7),
        (343, 76, 8),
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
            match pair[0]["params"]["args"]["y"].as_i64() {
                Some(79 | 76) => 1,
                // The overhead stance keeps the full flight; later lateral
                // fallbacks are bounded so one blocked side cannot starve the rest (#1143).
                Some(80) => 15,
                _ => 3,
            }
        );
        assert_eq!(pair[1]["method"], "mc.place");
        assert_eq!(pair[1]["params"]["args"], args);
    }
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
    assert_eq!(calls.len(), 17);
    assert_eq!(
        calls[15]["params"]["args"],
        json!({"x": 346, "y": 78, "z": 8, "r": 1})
    );
    assert_eq!(calls[16]["params"]["args"], args);
    assert!(calls.iter().all(|c| c["params"]["body"] == "h_1"));
}

#[test]
fn layered_foliage_retries_below_an_occluding_upper_tier() {
    let args = json!({"x": 343, "y": 78, "z": 8, "block": "minecraft:spruce_leaves"});
    let arrived = json!({"status": "done", "code": "arrived"});
    let mut replies = vec![rej("out_of_reach")];
    // Refuse six interior stances, overhead, then four target-height
    // sides before allowing the first lower side below the upper tier.
    for _ in 0..11 {
        replies.extend([arrived.clone(), rej("out_of_reach")]);
    }
    replies.extend([arrived, json!({"status": "done", "code": "placed"})]);
    let (out, calls) = run_creative_place_case(Value::Null, args.clone(), replies);
    assert_eq!(out["result"]["code"], "placed");
    assert_eq!(calls.len(), 25);
    assert_eq!(
        calls[23]["params"]["args"],
        json!({"x": 345, "y": 77, "z": 8, "r": 1})
    );
    assert_eq!(calls[24]["params"]["args"], args);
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
            deadline.clone(),
            deadline,
        ],
    );
    assert_eq!(
        calls.len(),
        8,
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
    for _ in 0..6 {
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
    assert_eq!(calls.len(), 19);
    assert_eq!(
        calls[17]["params"]["args"],
        json!({"x": 5, "y": 79, "z": 0, "r": 1})
    );
    assert_eq!(calls[18]["params"]["args"], args);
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

#[test]
fn approach_target_respects_ceiling_and_world_border() {
    assert_eq!(
        approach_target("mc.place", &json!({"x": 10, "y": 318, "z": 5})),
        Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target("mc.place", &json!({"x": -30_000_000, "y": 319, "z": 5})),
        Some(json!({"x": -29_999_998, "y": 319, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.blueprint",
            &json!({"x": 10, "y": 318, "z": 5, "size": {"x": 3, "y": 1, "z": 3}})
        ),
        Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.fill_area",
            &json!({"x": 341, "y": 78, "z": 5, "x2": 347, "y2": 80, "z2": 11})
        ),
        Some(json!({"x": 344, "y": 82, "z": 8, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.fill_area",
            &json!({"x": 15, "y": 318, "z": 5, "x2": 10, "y2": 319, "z2": 9})
        ),
        Some(json!({"x": 8, "y": 319, "z": 7, "r": 1}))
    );
    assert!(!is_zero_change_reach_refusal(&json!({
        "result": {
            "status": "failed",
            "code": "interrupted",
            "note": "out_of_reach",
            "evidence": {"changed": [], "completed": 0, "skipped": [{"code": "occupied", "pos": {"x": 341, "y": 78, "z": 5}}]}
        }
    })));
    assert!(is_zero_change_reach_refusal(&json!({
        "result": {
            "status": "failed",
            "code": "interrupted",
            "note": "out_of_reach",
            "evidence": {"changed": [], "completed": 0, "skipped": []}
        }
    })));
    let single_block_reach = json!({
        "result": {
            "status": "failed",
            "code": "interrupted",
            "note": "out_of_reach",
            "evidence": {"pos": {"x": -65, "y": 103, "z": 17}}
        }
    });
    assert!(is_recoverable_reach_refusal(
        "mc.place",
        &single_block_reach
    ));
    assert!(is_recoverable_reach_refusal("mc.dig", &single_block_reach));
    assert!(!is_recoverable_reach_refusal(
        "mc.fill_area",
        &single_block_reach
    ));
}

fn run_op_responder(
    op: &'static str,
    creative: bool,
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
) -> (Value, Vec<Value>) {
    run_op_with_hook_creative(
        op,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        |_, _, _| {},
        false,
        creative,
    )
}
#[path = "tests/dig.rs"]
mod dig_tests;
#[path = "tests/side_timeout.rs"]
mod side_timeout;
