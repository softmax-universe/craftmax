//! Unit tests for the creative-sandbox approach retry.
use super::*;
use crate::telemetry::Telemetry;
use futures_util::{SinkExt, StreamExt};

#[path = "approach/tests/dig.rs"]
mod dig_tests;
#[path = "approach/tests/upper_story_scenario.rs"]
mod upper_story_scenario;
#[path = "approach/tests/upper_story.rs"]
mod upper_story_tests;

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
    run_creative_place_controlled(pos, args, respond, budget, movement_delay, false)
}

fn run_creative_place_controlled(
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    stop_during_backoff: bool,
) -> (Value, Vec<Value>) {
    run_creative_op_controlled(
        "mc.place",
        pos,
        args,
        respond,
        budget,
        movement_delay,
        stop_during_backoff,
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
    run_creative_op_controlled(op, pos, args, respond, budget, movement_delay, false)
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
    run_op_controlled(
        op,
        creative,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        false,
        BTreeSet::new(),
    )
}

fn run_creative_op_controlled(
    op: &'static str,
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    stop_during_backoff: bool,
) -> (Value, Vec<Value>) {
    run_op_controlled(
        op,
        true,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        stop_during_backoff,
        BTreeSet::new(),
    )
}

fn run_op_responder_with_prior(
    op: &'static str,
    creative: bool,
    pos: Value,
    args: Value,
    respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    prior: BTreeSet<Cell>,
) -> (Value, Vec<Value>) {
    run_op_controlled(
        op,
        creative,
        pos,
        args,
        respond,
        budget,
        movement_delay,
        false,
        prior,
    )
}

fn run_op_controlled(
    op: &'static str,
    creative: bool,
    pos: Value,
    args: Value,
    mut respond: impl FnMut(&Value) -> Value + Send + 'static,
    budget: std::time::Duration,
    movement_delay: std::time::Duration,
    stop_during_backoff: bool,
    prior: BTreeSet<Cell>,
) -> (Value, Vec<Value>) {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async move {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let rate_clock = Arc::new(AtomicBool::new(false));
        let server_clock = rate_clock.clone();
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
                if result["status"] == "rejected" && result["code"] == "rate_limited" {
                    server_clock.store(true, std::sync::atomic::Ordering::SeqCst);
                }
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
        let resume_clock = rate_clock.clone();
        let stop = paused.clone();
        let clock_guard = tokio::spawn(async move {
            loop {
                if resume_clock.load(std::sync::atomic::Ordering::SeqCst) {
                    tokio::time::resume();
                    if stop_during_backoff {
                        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                        stop.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                    break;
                }
                tokio::task::yield_now().await;
            }
        });
        let mut confirmed = ConfirmedProgress::default();
        let outcome = call_with_approach_budget(&fabric, op, &json!("h_1"), &args, &json!("act_1"), &telemetry, &paused, budget, &prior, &mut confirmed).await.unwrap_or_else(|error| json!({"error": error}));
        let mut calls = Vec::new();
        while let Ok(c) = rx_calls.try_recv() { calls.push(c); }
        clock_guard.abort();
        if !rate_clock.load(std::sync::atomic::Ordering::SeqCst) {
            tokio::time::resume();
        }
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
fn rate_limited_approach_waits_and_retries_same_stance() {
    let mut attempts = 0;
    let mut last_attempt = None;
    let (out, calls) = run_creative_place_responder(
        Value::Null,
        json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"}),
        move |req| {
            if req["method"] == "mc.goto" {
                attempts += 1;
                let now = std::time::Instant::now();
                if let Some(last) = last_attempt {
                    assert!(now.duration_since(last) >= std::time::Duration::from_secs(1));
                }
                last_attempt = Some(now);
                if attempts <= 2 {
                    return rej("rate_limited");
                }
                return json!({"status": "done", "code": "arrived"});
            }
            if attempts == 0 {
                rej("out_of_reach")
            } else {
                json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
            }
        },
    );
    assert_eq!(out["result"]["code"], "placed");
    assert_eq!(calls.len(), 5);
    assert_eq!(calls[1]["params"]["args"], calls[2]["params"]["args"]);
    assert_eq!(calls[2]["params"]["args"], calls[3]["params"]["args"]);
}

#[test]
fn stop_during_rate_limit_backoff_prevents_retry() {
    let (out, calls) = run_creative_place_controlled(
        Value::Null,
        json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"}),
        |req| {
            if req["method"] == "mc.goto" {
                rej("rate_limited")
            } else {
                rej("out_of_reach")
            }
        },
        std::time::Duration::from_secs(3),
        std::time::Duration::ZERO,
        true,
    );
    assert_eq!(out["result"]["code"], "out_of_reach");
    assert_eq!(
        calls.len(),
        2,
        "Stop must fence navigation and placement retries"
    );
}

#[test]
fn persistent_rate_limit_keeps_original_refusal_and_shared_budget() {
    let (out, calls) = run_creative_place_case_with_budget(
        Value::Null,
        json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"}),
        vec![rej("out_of_reach"), rej("rate_limited")],
        std::time::Duration::from_millis(1100),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "out_of_reach");
    assert_eq!(calls.len(), 3);
    assert_eq!(calls[1]["params"]["args"], calls[2]["params"]["args"]);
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
            if pair[0]["params"]["args"]["y"] == 79 || pair[0]["params"]["args"]["y"] == 76 {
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
        calls.len() <= 19,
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
    assert!(is_recoverable_reach_refusal("mc.fill_area", &receipt));
    assert!(!is_recoverable_reach_refusal("mc.blueprint", &receipt));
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
}

fn fill_args() -> Value {
    json!({"x": 0, "y": 80, "z": 0, "x2": 4, "y2": 70, "z2": 4, "block": "minecraft:stone"})
}

fn run_fill_case(responses: Vec<Value>, prior: BTreeSet<Cell>) -> (Value, Vec<Value>) {
    let mut idx = 0usize;
    run_op_responder_with_prior(
        "mc.fill_area",
        true,
        Value::Null,
        fill_args(),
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
        prior,
    )
}

fn change_at(x: i64) -> Value {
    json!({"pos": {"x": x, "y": 80, "z": 0}, "from": "minecraft:air", "to": "minecraft:stone"})
}

fn fill_failure(note: &str, changed: Vec<Value>, skipped: Vec<Value>) -> Value {
    let completed = changed.len();
    json!({"status": "failed", "code": "interrupted", "note": note,
           "evidence": {"changed": changed, "skipped": skipped, "completed": completed}})
}

#[test]
fn partial_area_interruption_predicate_is_strict() {
    let wrap = |v: Value| json!({"result": v});
    let ok = wrap(fill_failure("out_of_reach", vec![change_at(0)], vec![]));
    assert!(is_partial_area_reach_interruption("mc.fill_area", &ok));
    assert!(is_partial_area_reach_interruption("mc.clear_area", &ok));
    assert!(!is_partial_area_reach_interruption("mc.place", &ok));
    let zero = wrap(fill_failure("out_of_reach", vec![], vec![]));
    assert!(!is_partial_area_reach_interruption("mc.fill_area", &zero));
    let other = wrap(fill_failure("not_in_claim", vec![change_at(0)], vec![]));
    assert!(!is_partial_area_reach_interruption("mc.fill_area", &other));
    let protected = wrap(fill_failure(
        "out_of_reach",
        vec![change_at(0)],
        vec![json!({"pos": {"x": 1, "y": 80, "z": 0}, "code": "protected"})],
    ));
    assert!(!is_partial_area_reach_interruption(
        "mc.fill_area",
        &protected
    ));
    let benign = wrap(fill_failure(
        "out_of_reach",
        vec![change_at(0)],
        vec![json!({"pos": {"x": 1, "y": 80, "z": 0}, "code": "already_air"})],
    ));
    assert!(is_partial_area_reach_interruption("mc.fill_area", &benign));
    let mut truncated = ok.clone();
    truncated["truncated"] = json!(true);
    assert!(!is_partial_area_reach_interruption(
        "mc.fill_area",
        &truncated
    ));
}

#[test]
fn fill_area_retries_partial_then_zero_change_then_done_with_merged_changes() {
    let many: Vec<Value> = (0..20).map(change_at).collect();
    let done = json!({"status": "done", "code": "filled",
        "evidence": {"changed": [change_at(30)], "skipped": [], "completed": 1}});
    let (out, calls) = run_fill_case(
        vec![
            fill_failure("out_of_reach", many, vec![]),
            json!({"status": "done", "code": "arrived"}),
            json!({"status": "rejected", "code": "out_of_reach", "evidence": {}}),
            json!({"status": "done", "code": "arrived"}),
            done,
        ],
        BTreeSet::new(),
    );
    assert_eq!(out["result"]["status"], "done");
    assert_eq!(out["result"]["evidence"]["completed"], 21);
    assert_eq!(
        out["result"]["evidence"]["changed"]
            .as_array()
            .unwrap()
            .len(),
        21
    );
    let methods: Vec<_> = calls
        .iter()
        .map(|c| c["method"].as_str().unwrap())
        .collect();
    assert_eq!(
        methods,
        [
            "mc.fill_area",
            "mc.goto",
            "mc.fill_area",
            "mc.goto",
            "mc.fill_area"
        ]
    );
    // Same bounds re-issued; vertical stance uses normalized max_y, never raw y2.
    assert_eq!(calls[4]["params"]["args"], calls[0]["params"]["args"]);
    for goto in calls.iter().filter(|c| c["method"] == "mc.goto") {
        let y = goto["params"]["args"]["y"].as_i64().unwrap();
        assert!(y >= 70, "stance y {y} derived from raw y2");
    }
}

#[test]
fn self_occupied_skips_are_stripped_but_external_occupied_is_kept() {
    let mine = json!({"pos": {"x": 2, "y": 80, "z": 0}, "code": "occupied"});
    let theirs = json!({"pos": {"x": 3, "y": 80, "z": 0}, "code": "occupied"});
    // Attempt 1 hits out_of_reach with only a prior-placed overlap skip: recovered.
    let first = fill_failure("out_of_reach", vec![change_at(0)], vec![mine.clone()]);
    let done = json!({"status": "done", "code": "filled",
        "evidence": {"changed": [], "skipped": [mine.clone()], "completed": 0}});
    let prior: BTreeSet<Cell> = [(2, 80, 0)].into();
    let (out, calls) = run_fill_case(
        vec![first, json!({"status": "done", "code": "arrived"}), done],
        prior.clone(),
    );
    assert_eq!(out["result"]["status"], "done");
    assert_eq!(calls.len(), 3);
    assert!(
        out["result"]["evidence"]["skipped"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    // External occupied cell is never stripped, so the interruption is not retried.
    let first = fill_failure("out_of_reach", vec![change_at(0)], vec![theirs]);
    let (out, calls) = run_fill_case(vec![first], prior);
    assert_eq!(calls.len(), 1);
    assert_eq!(
        out["result"]["evidence"]["skipped"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn enclosed_cottage_roof_recovers_from_interior_column_below_target() {
    // #1067: in a small enclosed cottage every cardinal side stance is inside
    // a wall and every overhead stance is on the roof, so each flight arrives
    // yet the roof placement stays out_of_reach. The helper must finally try
    // the interior column below the target (feet 3 below a roof cell).
    let args = json!({"x": 388, "y": 80, "z": 8, "block": "minecraft:oak_planks"});
    let mut feet = json!({"x": 392, "y": 77, "z": 8});
    let (out, calls) = run_creative_place_responder(feet.clone(), args.clone(), move |req| {
        if req["method"] == "mc.goto" {
            feet = req["params"]["args"].clone();
            return json!({"status": "done", "code": "arrived", "evidence": {"pos": feet}});
        }
        if feet["x"] == 388 && feet["y"] == 77 && feet["z"] == 8 {
            json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
        } else {
            rej("out_of_reach")
        }
    });
    assert_eq!(out["result"]["code"], "placed", "{calls:?}");
    let last_goto = calls
        .iter()
        .rev()
        .find(|c| c["method"] == "mc.goto")
        .unwrap();
    assert_eq!(
        last_goto["params"]["args"],
        json!({"x": 388, "y": 77, "z": 8, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}

#[test]
fn enclosed_cottage_roof_fill_recovers_from_interior_before_blocked_overhead() {
    // #1125: the roof fill is refused out_of_reach; the overhead flight above
    // the sealed roof times out. Only the interior column under the roof
    // centre is traversable, and it must be tried before the overhead flight.
    let args = json!({"x": 388, "y": 81, "z": 6, "x2": 392, "y2": 81, "z2": 10, "block": "minecraft:oak_planks"});
    let mut feet = (0, 0, 0);
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 392, "y": 77, "z": 8}),
        args.clone(),
        move |req| {
            if req["method"] == "mc.goto" {
                let t = &req["params"]["args"];
                feet = (
                    t["x"].as_i64().unwrap(),
                    t["y"].as_i64().unwrap(),
                    t["z"].as_i64().unwrap(),
                );
                return if feet == (390, 78, 8) {
                    json!({"status": "done", "code": "arrived"})
                } else {
                    json!({"status": "timed_out", "code": "deadline"})
                };
            }
            if feet == (390, 78, 8) {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 25}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    assert_eq!(
        gotos[0]["params"]["args"],
        json!({"x": 390, "y": 78, "z": 8, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}
