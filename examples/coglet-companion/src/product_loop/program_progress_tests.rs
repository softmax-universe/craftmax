//! Receipt-backed progress and cancellation regression tests.
use super::*;
use crate::telemetry::Telemetry;
use futures_util::{SinkExt, StreamExt};

async fn fixture(
    block: bool,
) -> (
    Fabric,
    Shared,
    Arc<AtomicBool>,
    tempfile::TempDir,
    tokio::task::JoinHandle<()>,
    tokio::sync::mpsc::UnboundedReceiver<Value>,
) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (tx, rx) = tokio::sync::mpsc::unbounded_channel();
    let server = tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
        ws.next().await.unwrap().unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(
            json!({
                "jsonrpc":"2.0","id":"hello","result":{"session":"s","bodies":[{"body":"h"}]}
            })
            .to_string()
            .into(),
        ))
        .await
        .unwrap();
        while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) = ws.next().await {
            let req: Value = serde_json::from_str(&text).unwrap();
            tx.send(req.clone()).unwrap();
            if block {
                continue;
            }
            let result = if req["params"]["args"]["x"] == 1 {
                json!({"status":"rejected","code":"out_of_reach","evidence":{}})
            } else {
                json!({"status":"done","code":"placed","evidence":{"completed":1}})
            };
            ws.send(tokio_tungstenite::tungstenite::Message::Text(
                json!({
                    "jsonrpc":"2.0","id":req["id"],"result":result
                })
                .to_string()
                .into(),
            ))
            .await
            .unwrap();
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let telemetry = Telemetry::open(dir.path()).unwrap();
    let paused = Arc::new(AtomicBool::new(false));
    let (events, _) = tokio::sync::broadcast::channel(16);
    let fabric = Fabric::connect(
        &url,
        "secret".into(),
        events,
        telemetry.clone(),
        paused.clone(),
    )
    .await
    .unwrap();
    {
        let mut t = telemetry.lock().unwrap();
        t.connected = true;
        t.session = json!("s");
        t.bodies = json!([{"body":"h","data":{"capabilities":{"auto_approach_block":true}}}]);
        let owner = json!({"online":true,"player":"p","stop_epoch":1,"presence_epoch":1,"delegation_epoch":"d"});
        t.state = json!({"body":"h","data":{"owner":owner}});
        t.binding = json!({"turn":"c","body":"h","session":"s","owner":owner});
        t.product = json!({"active":{"correlation":"c","intent":"build","flight":{"id":"a","superseded":false}}});
    }
    (fabric, telemetry, paused, dir, server, rx)
}
fn program() -> Value {
    json!({"program":"build_plan","params":{"steps":(0..32).map(|x| json!({
        "op":"mc.place","args":{"x":x,"y":70,"z":0,"block":"minecraft:stone"}
    })).collect::<Vec<_>>()}})
}
#[tokio::test]
async fn build_plan_skips_unreachable_and_keeps_making_progress() {
    let (fabric, t, p, _dir, server, mut calls) = fixture(false).await;
    let (events, mut progress) = tokio::sync::broadcast::channel(64);
    let sink = steps::ProgressSink {
        events: &events,
        rcon: None,
    };
    let outcome = tokio::time::timeout(
        std::time::Duration::from_secs(3),
        run(
            "build_plan",
            &json!({"id":"a"}),
            &program(),
            &t,
            &p,
            Some(&fabric),
            Some(&sink),
        ),
    )
    .await
    .unwrap();
    assert_eq!(outcome["result"]["status"], "needs_help");
    let ev = &outcome["result"]["evidence"];
    assert_eq!(ev["completed_steps"], 31);
    assert_eq!(ev["completed_cells"], 31);
    assert_eq!(ev["skipped_steps"], 1);
    let mut counts = Vec::new();
    while let Ok(frame) = progress.try_recv() {
        assert!(frame.get("sequence").is_none());
        counts.push(frame["data"]["args"]["progress"]["done"].as_u64().unwrap());
    }
    assert_eq!(counts.first(), Some(&0));
    assert_eq!(counts.last(), Some(&31));
    assert!(counts.windows(2).all(|v| v[0] <= v[1]));
    assert!(
        counts.contains(&1),
        "live intermediate progress, not just a final summary"
    );
    assert_eq!(ev["completed_plan_steps"], 1);
    assert_eq!(ev["skipped_work"][0]["bounds"]["x"], 1);
    assert_eq!(ev["skipped_work"][0]["code"], "out_of_reach");
    for x in 0..32 {
        assert_eq!(calls.recv().await.unwrap()["params"]["args"]["x"], x);
    }
    assert!(calls.try_recv().is_err());
    assert!(outcome.to_string().len() < 1024);
    server.abort();
}
#[tokio::test]
async fn blocked_build_plan_cancels_promptly_without_dispatching_tail() {
    for supersede in [false, true] {
        let (fabric, t, p, _dir, server, mut calls) = fixture(true).await;
        let action = json!({"id":"a"});
        let plan = program();
        let task = run("build_plan", &action, &plan, &t, &p, Some(&fabric), None);
        tokio::pin!(task);
        tokio::select! {
            _ = calls.recv() => {},
            result = &mut task => panic!("returned before blocked call: {result}"),
        }
        if supersede {
            t.lock().unwrap().product["active"]["flight"]["superseded"] = json!(true);
        } else {
            p.store(true, Ordering::SeqCst);
        }
        let outcome = tokio::time::timeout(std::time::Duration::from_millis(500), task)
            .await
            .unwrap();
        assert_eq!(outcome["result"]["status"], "cancelled");
        assert_eq!(outcome["result"]["evidence"]["completed_steps"], 0);
        assert!(calls.try_recv().is_err());
        server.abort();
    }
}

// behavior: product.non-retained-plan-progress
#[tokio::test]
async fn progress_arrives_while_first_step_is_blocked_and_does_not_evict_plan_history() {
    let (fabric, t, p, _dir, server, mut calls) = fixture(true).await;
    let (events, mut live) = tokio::sync::broadcast::channel(64);
    let sink = steps::ProgressSink {
        events: &events,
        rcon: None,
    };
    let before = {
        let mut t = t.lock().unwrap();
        for i in 0..128 {
            t.retain("build-plan", json!({"planned":i}));
        }
        (
            t.snapshot()["panels"].clone(),
            t.snapshot()["sequence"].clone(),
        )
    };
    let action = json!({"id":"a"});
    let plan = program();
    let task = run(
        "build_plan",
        &action,
        &plan,
        &t,
        &p,
        Some(&fabric),
        Some(&sink),
    );
    tokio::pin!(task);
    tokio::select! {
        _ = calls.recv() => {},
        result = &mut task => panic!("returned before held receipt: {result}"),
    }
    let progress = live.try_recv().unwrap();
    assert_eq!(progress["type"], "build-plan");
    assert_eq!(progress["data"]["args"]["progress"]["done"], 0);
    assert_eq!(progress["data"]["args"]["progress"]["total"], 32);
    assert!(progress.get("sequence").is_none());
    assert!(progress["data"].get("capability").is_none());
    {
        let t = t.lock().unwrap();
        assert_eq!(
            (
                t.snapshot()["panels"].clone(),
                t.snapshot()["sequence"].clone()
            ),
            before
        );
    }
    p.store(true, Ordering::SeqCst);
    let outcome = tokio::time::timeout(Duration::from_millis(500), task)
        .await
        .unwrap();
    assert_eq!(outcome["result"]["status"], "cancelled");
    assert!(live.try_recv().is_err(), "no progress after Stop");
    server.abort();
}

#[tokio::test]
async fn zero_progress_clear_out_of_reach_stops_before_dependent_fill() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (tx, mut methods) = tokio::sync::mpsc::unbounded_channel();
    let srv = tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
        ws.next().await.unwrap().unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(
            json!({"jsonrpc":"2.0","id":"hello","result":{"session":"s","bodies":[{"body":"h"}]}})
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
        while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(text))) = ws.next().await {
            let req: Value = serde_json::from_str(&text).unwrap();
            let _ = tx.send(req["method"].as_str().unwrap_or("").to_owned());
            let result = json!({"status":"failed","code":"interrupted","note":"out_of_reach","evidence":{"changed":[],"skipped":[],"completed":0}});
            ws.send(tokio_tungstenite::tungstenite::Message::Text(
                json!({"jsonrpc":"2.0","id":req["id"],"result":result})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let t = Telemetry::open(dir.path()).unwrap();
    let p = Arc::new(AtomicBool::new(false));
    let (events, _) = tokio::sync::broadcast::channel(16);
    let fabric = Fabric::connect(&url, "secret".into(), events, t.clone(), p.clone())
        .await
        .unwrap();
    {
        let mut lock = t.lock().unwrap();
        lock.connected = true;
        lock.session = json!("s");
        lock.bodies = json!([{"body":"h","data":{"capabilities":{"auto_approach_block":true}}}]);
        let owner = json!({"online":true,"player":"p","stop_epoch":1,"presence_epoch":1,"delegation_epoch":"d"});
        lock.state = json!({"body":"h","data":{"owner":owner}});
        lock.binding = json!({"turn":"c","body":"h","session":"s","owner":owner});
        lock.product = json!({"active":{"correlation":"c","intent":"build","flight":{"id":"a","superseded":false}}});
    }
    let action = json!({"id":"a"});
    let plan = json!({"program":"build_plan","params":{"steps":[
        {"op":"mc.clear_area","args":{"x":0,"y":80,"z":53,"x2":4,"y2":84,"z2":60,"floor_y":79}},
        {"op":"mc.fill_area","args":{"x":0,"y":80,"z":53,"x2":4,"y2":80,"z2":60,"block":"minecraft:stone_bricks"}}
    ]}});
    let outcome = run("build_plan", &action, &plan, &t, &p, Some(&fabric), None).await;
    assert_eq!(outcome["result"]["status"], "failed");
    assert_eq!(outcome["result"]["evidence"]["last_op"], "mc.clear_area");
    assert_eq!(methods.recv().await.as_deref(), Some("mc.clear_area"));
    assert!(
        methods.try_recv().is_err(),
        "dependent fill_area must not run after zero-progress clear_area out_of_reach"
    );
    srv.abort();
}
