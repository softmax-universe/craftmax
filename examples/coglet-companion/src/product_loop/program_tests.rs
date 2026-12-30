//! Unit tests for native actor program runners (`build_plan`, `clear_area`, `fill_area`).
use super::*;
use crate::telemetry::Telemetry;
use futures_util::{SinkExt, StreamExt};

#[test]
fn spatial_and_movement_ops_use_full_60s_deadline() {
    for op in [
        "mc.fill_area",
        "mc.clear_area",
        "mc.blueprint",
        "mc.collect",
        "mc.goto",
        "mc.place",
        "mc.dig",
    ] {
        assert_eq!(deadline_s(op), 60, "expected 60s deadline for {op}");
    }
    for op in ["mc.query", "mc.stop", "mc.follow"] {
        assert_eq!(deadline_s(op), 10, "expected 10s deadline for {op}");
    }
}

#[test]
fn clear_area_parcels_sweep_top_down_within_96_cells() {
    let parcels = slice_clear_area_parcels(&json!({
        "x": 0, "y": 63, "z": 0, "x2": 15, "y2": 66, "z2": 15, "floor_y": 64
    }))
    .unwrap();
    // Only y=66 then y=65 are above floor_y=64; 16x16 = 256 cells -> 3 parcels per layer (16x6, 16x6, 16x4).
    assert_eq!(parcels.len(), 6);
    assert_eq!(parcels[0].1["y"], 66);
    assert_eq!(parcels[3].1["y"], 65);
    for (op, args) in &parcels {
        assert_eq!(op, "mc.clear_area");
        let dx = (args["x2"].as_i64().unwrap() - args["x"].as_i64().unwrap()).abs() + 1;
        let dy = (args["y2"].as_i64().unwrap() - args["y"].as_i64().unwrap()).abs() + 1;
        let dz = (args["z2"].as_i64().unwrap() - args["z"].as_i64().unwrap()).abs() + 1;
        assert!(dx * dy * dz <= 96);
    }
    assert!(
        slice_clear_area_parcels(
            &json!({"x": 0, "y": 64, "z": 0, "x2": 5, "y2": 64, "z2": 5, "floor_y": 64})
        )
        .unwrap()
        .is_empty()
    );
}

#[test]
fn build_plan_executes_all_steps_via_fabric_with_60s_deadline() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc": "2.0", "id": "hello",
                "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
            }).to_string().into())).await.unwrap();
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                let req: Value = serde_json::from_str(&txt).unwrap();
                let id = req["id"].clone();
                let mut evidence = json!({"completed": 4, "changed": [{"pos":{"x":1,"y":77,"z":1},"from":"minecraft:air","to":"minecraft:oak_log"}]});
                if req["method"] == "mc.dig" {
                    evidence = json!({"changed": [{"pos":{"x":2,"y":77,"z":1},"from":"minecraft:oak_log","to":"minecraft:air"}]});
                    match req["params"]["args"]["x"].as_i64().unwrap() {
                        3 => evidence["completed"] = json!(2),
                        4 => evidence["completed"] = json!(0),
                        _ => {}
                    }
                }
                tx_calls.send(req).unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": id,
                    "result": {"status": "done", "code": "ok", "evidence": evidence}
                }).to_string().into())).await.unwrap();
            }
        });
        let tmp = tempfile::tempdir().unwrap();
        let telemetry = Telemetry::open(tmp.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let (events_tx, _) = tokio::sync::broadcast::channel(16);
        let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
        {
            let mut t = telemetry.lock().unwrap();
            t.connected = true;
            t.session = json!("sess_1");
            t.bodies = json!([{"body": "h_1"}]);
            t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
            t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
            t.product = json!({"active": {"correlation": "corr_1", "intent": "Build bench", "flight": {"id": "act_1", "superseded": false}}});
        }
        let action = json!({"id": "act_1"});
        let program = json!({"program": "build_plan", "params": {"steps": [
            {"op": "mc.place", "args": {"x": 1, "y": 77, "z": 1, "block": "minecraft:oak_log"}},
            {"op": "mc.fill_area", "args": {"x": 0, "y": 78, "z": 1, "x2": 2, "y2": 78, "z2": 1, "block": "minecraft:oak_planks"}},
            {"op": "mc.dig", "args": {"x": 2, "y": 77, "z": 1}},
            {"op": "mc.dig", "args": {"x": 3, "y": 77, "z": 1}},
            {"op": "mc.dig", "args": {"x": 4, "y": 77, "z": 1}}
        ]}});
        let outcome = run("build_plan", &action, &program, &telemetry, &paused, Some(&fabric), None).await;
        assert_eq!(outcome["source"], "actor");
        assert_eq!(outcome["result"]["status"], "done");
        assert_eq!(outcome["result"]["evidence"]["completed_steps"], 5);
        assert_eq!(outcome["result"]["evidence"]["completed_cells"], 11);
        let ev = &outcome["result"]["evidence"];
        assert_eq!(ev["removed_cells"], 3);
        assert_eq!(ev["removals"][0], json!({"step":2,"op":"mc.dig",
            "args":{"x":2,"y":77,"z":1},"removed_cells":1}));
        assert_eq!(ev["removals"][2]["removed_cells"], 0);
        assert!(outcome.to_string().len() < 1024);
        let changed = outcome["result"]["evidence"]["changed"].as_array().unwrap();
        assert_eq!(changed.len(), 2, "digging must never count as construction");
        assert_eq!(changed[0]["to"], "minecraft:oak_log");
        let c1 = rx_calls.recv().await.unwrap();
        let c2 = rx_calls.recv().await.unwrap();
        assert_eq!(c1["method"], "mc.place");
        assert_eq!(c1["params"]["deadline_s"], 60);
        assert_eq!(c2["method"], "mc.fill_area");
        assert_eq!(c2["params"]["deadline_s"], 60);

        // Unsupported actor program returns structured actor rejection instead of transport uncertain.
        let rejected = run("unknown_program", &action, &json!({"program":"unknown_program","params":{}}), &telemetry, &paused, Some(&fabric), None).await;
        assert_eq!(rejected["source"], "actor");
        assert_eq!(rejected["result"]["status"], "rejected");
        assert_eq!(rejected["result"]["code"], "unsupported_program");

        drop(fabric);
        server.abort();
    });
}

#[test]
fn build_plan_stops_on_step_failure_and_reports_partial_progress() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc": "2.0", "id": "hello",
                "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
            }).to_string().into())).await.unwrap();
            let mut n = 0usize;
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                let req: Value = serde_json::from_str(&txt).unwrap();
                let id = req["id"].clone();
                tx_calls.send(req).unwrap();
                n += 1;
                let result = if n == 1 {
                    json!({"status": "done", "code": "placed", "evidence": {"completed": 12, "changed": (0..12).map(|i| json!({"pos":{"x":1234567+i,"y":77,"z":-1234567},"to":"minecraft:polished_blackstone_bricks"})).collect::<Vec<_>>()}})
                } else {
                    json!({"status": "timed_out", "code": "deadline", "evidence": {"completed": 0}})
                };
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
            let mut t = telemetry.lock().unwrap();
            t.connected = true;
            t.session = json!("sess_1");
            t.bodies = json!([{"body": "h_1"}]);
            t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
            t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
            t.product = json!({"active": {"correlation": "corr_1", "intent": "Build bench", "flight": {"id": "act_1", "superseded": false}}});
        }
        let action = json!({"id": "act_1"});
        let program = json!({"program": "build_plan", "params": {"steps": [
            {"op": "mc.place", "args": {"x": 1, "y": 77, "z": 1, "block": "minecraft:oak_log"}},
            {"op": "mc.fill_area", "args": {"x": 0, "y": 78, "z": 1, "x2": 2, "y2": 78, "z2": 1, "block": "minecraft:oak_planks"}},
            {"op": "mc.place", "args": {"x": 0, "y": 79, "z": 1, "block": "minecraft:oak_planks"}}
        ]}});
        let outcome = run("build_plan", &action, &program, &telemetry, &paused, Some(&fabric), None).await;
        assert_eq!(outcome["source"], "actor");
        assert_eq!(outcome["result"]["status"], "timed_out");
        assert_eq!(outcome["result"]["code"], "deadline");
        assert_eq!(outcome["result"]["evidence"]["completed_steps"], 1);
        assert_eq!(outcome["result"]["evidence"]["completed_plan_steps"], 1);
        assert_eq!(outcome["result"]["evidence"]["failed_step"], 1);
        assert_eq!(outcome["result"]["evidence"]["total_steps"], 3);
        assert_eq!(outcome["result"]["evidence"]["completed_cells"], 12);
        assert_eq!(outcome["result"]["evidence"]["changed"][0]["to"], "minecraft:polished_blackstone_bricks");
        assert!(outcome.to_string().len() < 1024, "final failure must remain bounded after merging prior successful changes");
        assert!(rx_calls.recv().await.is_some());
        assert!(rx_calls.recv().await.is_some());
        assert!(rx_calls.try_recv().is_err(), "step 3 must not dispatch after step 2 fails");
        drop(fabric);
        server.abort();
    });
}

#[test]
fn incomplete_done_code_and_failure_evidence_stay_bounded() {
    let benign = json!({"result": {"status": "done", "evidence": {"skipped": [{"code": "already_air"}, {"code": "filtered"}]}}});
    assert_eq!(
        incomplete_done_code(
            "mc.fill_area",
            &benign,
            &benign["result"],
            &["already_air", "filtered"],
            &BTreeSet::new()
        ),
        None
    );
    let claimed =
        json!({"result": {"status": "done", "evidence": {"skipped": [{"code": "not_in_claim"}]}}});
    assert_eq!(
        incomplete_done_code(
            "mc.fill_area",
            &claimed,
            &claimed["result"],
            &["already_air", "filtered"],
            &BTreeSet::new()
        )
        .as_deref(),
        Some("not_in_claim")
    );
    let trunc = json!({"truncated": true, "result": {"status": "done"}});
    assert_eq!(
        incomplete_done_code(
            "mc.fill_area",
            &trunc,
            &trunc["result"],
            &["already_air", "filtered"],
            &BTreeSet::new()
        )
        .as_deref(),
        Some("truncated")
    );

    let huge = json!({
        "status": "timed_out",
        "code": "deadline",
        "note": "n".repeat(10_000),
        "evidence": {
            "completed": 12,
            "changed": (0..96).map(|i| json!({"pos": {"x": i, "y": 70, "z": 0}, "to": "minecraft:stone"})).collect::<Vec<_>>()
        }
    });
    let outcome = actor_outcome(
        "timed_out",
        Some("deadline"),
        step_failure_evidence(1, 3, 1, "mc.fill_area", 12, &huge, vec![]),
    );
    assert!(outcome.to_string().len() < 1024);
    for note in ["😀".repeat(200), "\u{0001}".repeat(200)] {
        let inner = json!({"status": "timed_out", "code": "deadline", "note": note});
        let outcome = actor_outcome(
            "timed_out",
            Some("deadline"),
            step_failure_evidence(1, 3, 1, "mc.fill_area", 12, &inner, vec![]),
        );
        assert!(outcome.to_string().len() < 1024);
        assert_eq!(outcome["result"]["evidence"]["completed_cells"], 12);
        assert_eq!(outcome["result"]["status"], "timed_out");
    }
}

#[test]
fn slice_fill_area_parcels_hollow_large_box_is_disjoint_bottom_up_and_bounded() {
    let params = json!({"x": -3, "y": 90, "z": 20, "x2": 11, "y2": 94, "z2": 30, "block": "minecraft:oak_planks", "hollow": true});
    let parcels = slice_fill_area_parcels(&params).unwrap();
    let mut counts = std::collections::BTreeMap::<(i64, i64, i64), usize>::new();
    let mut prev_min_y = i64::MIN;
    for (op, p) in &parcels {
        assert_eq!(op, "mc.fill_area");
        assert!(p.get("hollow").is_none());
        let (x0, x1) = (p["x"].as_i64().unwrap(), p["x2"].as_i64().unwrap());
        let (y0, y1) = (p["y"].as_i64().unwrap(), p["y2"].as_i64().unwrap());
        let (z0, z1) = (p["z"].as_i64().unwrap(), p["z2"].as_i64().unwrap());
        assert!(y0 >= prev_min_y, "must stay bottom-up: {y0} < {prev_min_y}");
        prev_min_y = y0;
        assert!((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= 96);
        for x in x0..=x1 {
            for y in y0..=y1 {
                for z in z0..=z1 {
                    *counts.entry((x, y, z)).or_default() += 1;
                }
            }
        }
    }
    for x in -3..=11 {
        for y in 90..=94 {
            for z in 20..=30 {
                let on_shell = x == -3 || x == 11 || y == 90 || y == 94 || z == 20 || z == 30;
                assert_eq!(
                    counts.get(&(x, y, z)).copied().unwrap_or(0),
                    usize::from(on_shell),
                    "({x},{y},{z})"
                );
            }
        }
    }
    // Degenerate 2-thick hollow box (span == 2 on every axis >96 only if larger, test 2x2x30).
    let thin = slice_fill_area_parcels(&json!({"x": 0, "y": 64, "z": 0, "x2": 1, "y2": 66, "z2": 29, "block": "minecraft:stone", "hollow": true})).unwrap();
    let mut thin_seen = std::collections::BTreeSet::new();
    for (_, p) in &thin {
        for x in p["x"].as_i64().unwrap()..=p["x2"].as_i64().unwrap() {
            for y in p["y"].as_i64().unwrap()..=p["y2"].as_i64().unwrap() {
                for z in p["z"].as_i64().unwrap()..=p["z2"].as_i64().unwrap() {
                    assert!(thin_seen.insert((x, y, z)));
                }
            }
        }
    }
    assert_eq!(thin_seen.len(), 2 * 3 * 30);
}

#[test]
fn build_plan_expands_clear_area_and_oversized_fill_area_parcels() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                "jsonrpc": "2.0", "id": "hello",
                "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
            }).to_string().into())).await.unwrap();
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                let req: Value = serde_json::from_str(&txt).unwrap();
                let id = req["id"].clone();
                tx_calls.send(req).unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": id,
                    "result": {"status": "done", "code": "ok", "evidence": {"completed": 1}}
                }).to_string().into())).await.unwrap();
            }
        });
        let tmp = tempfile::tempdir().unwrap();
        let telemetry = Telemetry::open(tmp.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let (events_tx, _) = tokio::sync::broadcast::channel(16);
        let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
        {
            let mut t = telemetry.lock().unwrap();
            t.connected = true;
            t.session = json!("sess_1");
            t.bodies = json!([{"body": "h_1"}]);
            t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
            t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
            t.product = json!({"active": {"correlation": "corr_1", "intent": "Build", "flight": {"id": "act_1", "superseded": false}}});
        }
        let program = json!({"program": "build_plan", "params": {"steps": [
            {"op": "mc.clear_area", "args": {"x": 0, "y": 64, "z": 0, "x2": 14, "y2": 65, "z2": 10, "floor_y": 64}},
            {"op": "mc.fill_area", "args": {"x": 0, "y": 65, "z": 0, "x2": 14, "y2": 65, "z2": 10, "block": "minecraft:stone_bricks"}}
        ]}});
        let outcome = run("build_plan", &json!({"id": "act_1"}), &program, &telemetry, &paused, Some(&fabric), None).await;
        assert_eq!(outcome["result"]["status"], "done");
        let mut ops = Vec::new();
        while let Ok(c) = rx_calls.try_recv() { ops.push(c["method"].as_str().unwrap().to_string()); }
        assert_eq!(ops.len(), 4, "2 clear parcels + 2 fill parcels for 15x11");
        assert_eq!(ops[0], "mc.clear_area");
        assert_eq!(ops[1], "mc.clear_area");
        assert_eq!(ops[2], "mc.fill_area");
        assert_eq!(ops[3], "mc.fill_area");
        drop(fabric);
        server.abort();
    });
}

#[test]
fn fenced_superseded_dispatch_returns_cancelled_without_wire_send() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(
                json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                })
                .to_string()
                .into(),
            ))
            .await
            .unwrap();
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) =
                ws.next().await
            {
                let req: Value = serde_json::from_str(&txt).unwrap();
                tx_calls.send(req).unwrap();
            }
        });
        let tmp = tempfile::tempdir().unwrap();
        let telemetry = Telemetry::open(tmp.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let (events_tx, _) = tokio::sync::broadcast::channel(16);
        let fabric =
            Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone())
                .await
                .unwrap();
        {
            let mut t = telemetry.lock().unwrap();
            t.connected = true;
            t.session = json!("sess_1");
            t.bodies = json!([{"body": "h_1"}]);
            t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
            t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
            t.product = json!({"active": {"correlation": "corr_1", "intent": "Follow me.", "flight": {"id": "act_1", "superseded": true}}});
        }
        let err = fabric
            .call(
                "mc.place".into(),
                json!({"body": "h_1", "args": {"x": 0, "y": 70, "z": 0, "block": "minecraft:stone"}, "_product_action": "act_1"}),
            )
            .await
            .unwrap_err();
        assert!(super::super::is_superseded_dispatch(&err));
        assert!(
            rx_calls.try_recv().is_err(),
            "superseded dispatch must fence before sending a websocket frame"
        );
        drop(fabric);
        server.abort();
    });
}

#[test]
fn clear_area_2000_cell_cap_reduces_50x50_layer_to_two_parcels() {
    let parcels = slice_clear_area_parcels_with_cap(
        &json!({"x": 0, "y": 86, "z": 0, "x2": 49, "y2": 87, "z2": 49, "floor_y": 86}),
        2000,
    )
    .unwrap();
    assert_eq!(parcels.len(), 2);
    for (_, args) in &parcels {
        let dx = (args["x2"].as_i64().unwrap() - args["x"].as_i64().unwrap()).abs() + 1;
        let dz = (args["z2"].as_i64().unwrap() - args["z"].as_i64().unwrap()).abs() + 1;
        assert!(dx * dz <= 2000, "parcel cells={} > 2000", dx * dz);
    }
    let (fill_x, fill_z) = best_parcel_dims(50, 50, MAX_PARCEL_CELLS);
    assert!(fill_x * fill_z <= MAX_PARCEL_CELLS);
}

#[test]
fn multi_layer_clear_area_completes_localized_8x8_column_stacks_before_moving() {
    let parcels = slice_clear_area_parcels_with_cap(
        &json!({"x": 0, "y": 80, "z": 0, "x2": 15, "y2": 95, "z2": 15, "floor_y": 79}),
        2000,
    )
    .unwrap();
    // Four wide 8x8 columns, each spanning the full y=80..95 range.
    assert_eq!(parcels.len(), 4);
    for (p, (x, z)) in parcels.iter().zip([(0, 0), (0, 8), (8, 8), (8, 0)]) {
        assert_eq!(p.1["x"], x);
        assert_eq!(p.1["x2"], x + 7);
        assert_eq!(p.1["z"], z);
        assert_eq!(p.1["z2"], z + 7);
        assert_eq!(p.1["y"], 80);
        assert_eq!(p.1["y2"], 95);
    }
}

#[test]
fn clear_area_tall_columns_split_top_down_and_respect_caps() {
    for (cap, width, height) in [(96, 1, 6), (2000, 1, 32), (625, 5, 25)] {
        let parcels = slice_clear_area_parcels_with_cap(
            &json!({"x": 0, "y": 80, "z": 0, "x2": width - 1, "y2": 149, "z2": width - 1, "floor_y": 79}),
            cap,
        ).unwrap();
        let mut top = 149;
        for (op, p) in parcels {
            assert_eq!(op, "mc.clear_area");
            let bottom = p["y"].as_i64().unwrap();
            assert_eq!(p["y2"], top);
            assert_eq!(bottom, (top - height + 1).max(80));
            assert!(width * width * (top - bottom + 1) <= cap);
            assert!(top - bottom < height);
            top = bottom - 1;
        }
        assert_eq!(top, 79, "all layers covered exactly once");
    }
    let tree = slice_clear_area_parcels_with_cap(
        &json!({"x": 0, "y": 80, "z": 0, "x2": 4, "y2": 104, "z2": 4, "floor_y": 79}),
        625,
    )
    .unwrap();
    assert_eq!(tree.len(), 1, "canopy and trunk must share one RPC");
    assert_eq!(tree[0].1["y"], 80);
    assert_eq!(tree[0].1["y2"], 104);
}

#[test]
fn dispatch_checked_step_retries_after_rate_limited_without_aborting() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    rt.block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let _ = ws.next().await.unwrap().unwrap();
            ws.send(tokio_tungstenite::tungstenite::Message::Text(
                json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                })
                .to_string()
                .into(),
            ))
            .await
            .unwrap();
            let mut calls = 0usize;
            while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) =
                ws.next().await
            {
                calls += 1;
                let req: Value = serde_json::from_str(&txt).unwrap();
                let id = req["id"].clone();
                let result = if calls == 1 {
                    json!({"status": "rejected", "code": "rate_limited", "evidence": {"retry_after_ms": 10}})
                } else {
                    json!({"status": "done", "code": "area_cleared", "evidence": {
                        "completed": 3,
                        "changed": ([(0, 0), (0, 1), (1, 0)].map(|(cell_x, cell_z)| json!({
                            "pos": {"x": cell_x, "y": 86, "z": cell_z},
                            "from": "minecraft:stone", "to": "minecraft:air"
                        }))),
                        "skipped": [{"pos": {"x": 1, "y": 86, "z": 1}, "code": "already_air"}]
                    }})
                };
                ws.send(tokio_tungstenite::tungstenite::Message::Text(
                    json!({"jsonrpc": "2.0", "id": id, "result": result})
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            }
        });
        let tmp = tempfile::tempdir().unwrap();
        let telemetry = Telemetry::open(tmp.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let (events_tx, _) = tokio::sync::broadcast::channel(16);
        let fabric =
            Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone())
                .await
                .unwrap();
        {
            let mut t = telemetry.lock().unwrap();
            t.connected = true;
            t.session = json!("sess_1");
            t.bodies = json!([{"body": "h_1"}]);
            t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
            t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
            t.product = json!({"active": {"correlation": "corr_1", "intent": "Clear.", "flight": {"id": "act_1", "superseded": false}}});
        }
        let (inner, cells) = dispatch_checked_step(
            "mc.clear_area",
            &json!({"x": 0, "y": 86, "z": 0, "x2": 1, "y2": 86, "z2": 1, "floor_y": 85}),
            0,
            0,
            1,
            0,
            &["already_air", "filtered"],
            &BTreeSet::new(),
            &json!({"id": "act_1"}),
            &telemetry,
            &paused,
            &fabric,
        )
        .await
        .expect("rate_limited should backoff and succeed");
        assert_eq!(inner["code"], "area_cleared");
        assert_eq!(cells, 3);
        drop(fabric);
        server.abort();
    });
}

#[test]
fn done_fill_ignores_self_overlap_occupied_but_not_external_or_protected() {
    let prior: BTreeSet<Cell> = [(1, 80, 0)].into();
    let receipt = json!({});
    let inner = |code: &str, x: i64| json!({"evidence": {"skipped": [{"pos": {"x": x, "y": 80, "z": 0}, "code": code}]}});
    let benign = ["already_air", "filtered"];
    for op in ["mc.fill_area", "mc.blueprint"] {
        assert_eq!(
            incomplete_done_code(op, &receipt, &inner("occupied", 1), &benign, &prior),
            None
        );
        assert_eq!(
            incomplete_done_code(op, &receipt, &inner("occupied", 9), &benign, &prior).as_deref(),
            Some("occupied")
        );
        assert_eq!(
            incomplete_done_code(op, &receipt, &inner("protected", 1), &benign, &prior).as_deref(),
            Some("protected")
        );
        assert_eq!(
            incomplete_done_code(op, &receipt, &inner("not_in_claim", 1), &benign, &prior)
                .as_deref(),
            Some("not_in_claim")
        );
    }
    // Other ops never get the overlap exemption.
    assert_eq!(
        incomplete_done_code(
            "mc.clear_area",
            &receipt,
            &inner("occupied", 1),
            &benign,
            &prior
        )
        .as_deref(),
        Some("occupied")
    );
}

#[test]
fn place_self_overlap_is_benign_only_inside_prior_cells() {
    let prior: BTreeSet<Cell> = [(1, 80, 0)].into();
    let inside = json!({"x": 1, "y": 80, "z": 0});
    let outside = json!({"x": 2, "y": 80, "z": 0});
    let rejected = json!({"code": "occupied"});
    let failed = json!({"code": "occupied"});
    let interrupted = json!({"code": "interrupted", "note": "occupied"});
    for (status, inner) in [
        ("rejected", &rejected),
        ("failed", &failed),
        ("failed", &interrupted),
    ] {
        assert!(is_self_overlap_place(
            "mc.place",
            &inside,
            Some(status),
            inner,
            &prior
        ));
        assert!(!is_self_overlap_place(
            "mc.place",
            &outside,
            Some(status),
            inner,
            &prior
        ));
        assert!(!is_self_overlap_place(
            "mc.fill_area",
            &inside,
            Some(status),
            inner,
            &prior
        ));
    }
    assert!(!is_self_overlap_place(
        "mc.place",
        &inside,
        Some("rejected"),
        &json!({"code": "protected"}),
        &prior
    ));
    assert!(!is_self_overlap_place(
        "mc.place",
        &inside,
        Some("rejected"),
        &json!({"code": "interrupted", "note": "occupied"}),
        &prior
    ));
}

fn change(i: i64, to: &str) -> Value {
    json!({"pos": {"x": i, "y": 70, "z": 0}, "to": to})
}

#[test]
fn changed_keeps_one_entry_per_distinct_material_before_filling() {
    let mut entries: Vec<Value> = (0..20).map(|i| change(i, "minecraft:stone")).collect();
    entries.push(change(20, "minecraft:oak_planks"));
    entries.push(change(21, "minecraft:glass"));
    let inner = json!({"evidence": {"changed": entries}});
    let mut changed = Vec::new();
    merge_changed(&mut changed, &inner);
    assert_eq!(changed.len(), 12);
    let tos: BTreeSet<_> = changed
        .iter()
        .map(|c| c["to"].as_str().unwrap().to_string())
        .collect();
    assert!(tos.contains("minecraft:oak_planks") && tos.contains("minecraft:glass"));
    // A later step's new material displaces an earlier duplicate, never a unique one.
    merge_changed(
        &mut changed,
        &json!({"evidence": {"changed": [change(99, "minecraft:dirt")]}}),
    );
    assert_eq!(changed.len(), 12);
    assert!(changed.iter().any(|c| c["to"] == "minecraft:dirt"));
    assert!(changed.iter().any(|c| c["to"] == "minecraft:glass"));
}

#[test]
fn bound_actor_outcome_evicts_duplicates_and_note_before_unique_materials() {
    let mut changed: Vec<Value> = (0..8).map(|i| change(i, "minecraft:stone")).collect();
    changed.push(change(9, "minecraft:glass"));
    changed.push(change(10, &format!("minecraft:{}", "m".repeat(120))));
    let mut outcome = json!({"source": "actor", "result": {"status": "failed", "evidence": {
        "last_note": "n".repeat(200), "changed": changed, "pad": "p".repeat(560)}}});
    bound_actor_outcome(&mut outcome);
    assert!(outcome.to_string().len() < 1024);
    let kept = outcome["result"]["evidence"]["changed"].as_array().unwrap();
    for to in ["minecraft:stone", "minecraft:glass"] {
        assert_eq!(kept.iter().filter(|c| c["to"] == to).count(), 1, "{to}");
    }
}

#[test]
fn oversized_removal_evidence_is_evicted_as_a_unit() {
    let parcel = json!({"step":0,"op":"mc.clear_area","args":{"x":0,"x2":95,
        "y":81,"y2":81,"z":0,"z2":0,"floor_y":80},"removed_cells":1});
    let outcome = actor_outcome(
        "timed_out",
        Some("deadline"),
        json!({
            "completed_plan_steps":1,"removed_cells":12,"removals":vec![parcel; 12]
        }),
    );
    assert!(outcome.to_string().len() < 1024);
    assert_eq!(outcome["result"]["evidence"]["completed_plan_steps"], 1);
    assert_eq!(
        outcome["result"]["evidence"].get("removals"),
        Some(&Value::Null)
    );
}

#[test]
fn step_failure_evidence_preserves_non_benign_skipped_cells_and_bounds_under_1024() {
    let mut prior = BTreeSet::new();
    prior.insert((-1, 93, 15));
    let inner = json!({
        "status": "done",
        "code": "area_filled",
        "evidence": {
            "completed": 12,
            "changed": (0..10).map(|i| change(i, "minecraft:oak_planks")).collect::<Vec<_>>(),
            "skipped": [
                {"pos": {"x": -3, "y": 93, "z": 15}, "code": "already_placed"},
                {"pos": {"x": -1, "y": 93, "z": 15}, "code": "occupied"},
                {"pos": {"x": -7, "y": 93, "z": 17}, "code": "occupied", "extra": "ignored"},
                {"pos": {"x": -6, "y": 93, "z": 17}, "code": "occupied"},
                {"pos": {"x": -5, "y": 93, "z": 17}, "code": "occupied"},
                {"pos": {"x": -4, "y": 93, "z": 17}, "code": "occupied"},
                {"pos": {"x": -2, "y": 93, "z": 17}, "code": "occupied"}
            ]
        }
    });
    let benign = ["already_air", "already_placed", "filtered"];
    let skipped = non_benign_skipped("mc.fill_area", &inner, &benign, &prior);
    assert_eq!(skipped.len(), 5);
    assert_eq!(
        skipped[0],
        json!({"pos": {"x": -7, "y": 93, "z": 17}, "code": "occupied"})
    );
    let mut outcome = actor_outcome(
        "needs_help",
        Some("occupied"),
        step_failure_evidence(1, 3, 1, "mc.fill_area", 35, &inner, skipped),
    );
    assert!(outcome.to_string().len() < 1024);
    assert_eq!(outcome["result"]["evidence"]["skipped_count"], 5);
    let kept_skipped = outcome["result"]["evidence"]["skipped"].as_array().unwrap();
    assert_eq!(kept_skipped.len(), 4);
    assert_eq!(kept_skipped[0]["pos"], json!({"x": -7, "y": 93, "z": 17}));
    assert!(kept_skipped[0].get("extra").is_none());

    // Even when padded near the limit, bound_actor_outcome trims skipped tail as last resort
    // while preserving skipped_count and staying strictly < 1024 bytes.
    outcome["result"]["evidence"]["pad"] = json!("p".repeat(650));
    bound_actor_outcome(&mut outcome);
    assert!(outcome.to_string().len() < 1024);
    assert_eq!(outcome["result"]["evidence"]["skipped_count"], 5);
}

#[test]
fn slice_clear_area_parcels_from_starts_nearest_helper_for_north_and_south_tunnels() {
    let tunnel = json!({
        "x": -29, "x2": -26,
        "y": 80, "y2": 83,
        "z": -41, "z2": -26,
        "floor_y": 79
    });
    // Helper standing at the south entrance (z=-25) digging north (-z) must dig z=-33..-26 first.
    let north = slice_clear_area_parcels_with_cap_from(&tunnel, 128, Some((-28.0, 80.0, -25.0)))
        .expect("north tunnel parcels");
    assert_eq!(north.len(), 2);
    assert_eq!(north[0].1["z2"], -26);
    assert_eq!(north[0].1["z"], -33);
    assert_eq!(north[1].1["z2"], -34);
    assert_eq!(north[1].1["z"], -41);

    // Helper standing at the north entrance (z=-42) digging south (+z) must dig z=-41..-34 first.
    let south = slice_clear_area_parcels_with_cap_from(&tunnel, 128, Some((-28.0, 80.0, -42.0)))
        .expect("south tunnel parcels");
    assert_eq!(south.len(), 2);
    assert_eq!(south[0].1["z"], -41);
    assert_eq!(south[0].1["z2"], -34);
    assert_eq!(south[1].1["z"], -33);
    assert_eq!(south[1].1["z2"], -26);
}
