//! Offline real-WebSocket transport proof, not physical Minecraft acceptance.
use super::*;
use std::sync::{Arc, atomic::AtomicBool};
use tempfile::tempdir;
use tokio::net::TcpListener;

struct StandIn {
    calls: mpsc::Receiver<Value>,
    receipts: mpsc::Sender<Value>,
    task: tokio::task::JoinHandle<()>,
}

impl StandIn {
    async fn start() -> (String, Self) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let (calls_tx, calls) = mpsc::channel(128);
        let (receipts, mut receipts_rx) = mpsc::channel::<Value>(128);
        let task = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            let mut ping = tokio::time::interval(Duration::from_millis(10));
            loop {
                tokio::select! {
                    _ = ping.tick() => {
                        if ws.send(Message::Ping(Default::default())).await.is_err() { break; }
                    }
                    Some(receipt) = receipts_rx.recv() => {
                        ws.send(Message::Text(receipt.to_string().into())).await.unwrap();
                    }
                    frame = ws.next() => match frame {
                        Some(Ok(Message::Text(text))) => {
                            let call: Value = serde_json::from_str(&text).unwrap();
                            if call["method"] == "hello" {
                                ws.send(Message::Text(json!({"jsonrpc":"2.0","id":"hello",
                                    "result":{"version":"0.1","session":"s1","bodies":[]}}).to_string().into())).await.unwrap();
                            } else {
                                calls_tx.send(call).await.unwrap();
                            }
                        }
                        Some(Ok(Message::Ping(bytes))) => { ws.send(Message::Pong(bytes)).await.unwrap(); }
                        Some(Ok(Message::Pong(_))) => {}
                        _ => break,
                    }
                }
            }
        });
        (
            url,
            Self {
                calls,
                receipts,
                task,
            },
        )
    }
    async fn next(&mut self) -> Value {
        tokio::time::timeout(Duration::from_secs(2), self.calls.recv())
            .await
            .expect("RPC must reach the same session")
            .unwrap()
    }
    async fn answer(&self, call: &Value) {
        self.receipts
            .send(json!({"jsonrpc":"2.0","id":call["id"],
            "result":{"status":"done","code":"answered","evidence":{"changed":[
                {"pos":{"x":1,"y":2,"z":3},"from":"minecraft:air","to":"minecraft:stone"}
            ]}}}))
            .await
            .unwrap();
    }
    async fn round_trip(&mut self, fabric: &Fabric, method: &str) {
        let f = fabric.clone();
        let method = method.to_owned();
        let expected = method.clone();
        let task = tokio::spawn(async move {
            f.call_until(
                method,
                json!({"body":"h1","args":{}}),
                tokio::time::Instant::now() + Duration::from_secs(1),
            )
            .await
        });
        let call = self.next().await;
        assert_eq!(
            call["method"], expected,
            "expired mutations must never replay"
        );
        self.answer(&call).await;
        assert_eq!(task.await.unwrap().unwrap()["result"]["code"], "answered");
    }
}
impl Drop for StandIn {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[tokio::test]
async fn departure_publishes_undo_for_selected_and_unselected_helpers() {
    let (url, mut server) = StandIn::start().await;
    let dir = tempdir().unwrap();
    let telemetry = crate::telemetry::Telemetry::open(dir.path()).unwrap();
    let (events, mut live) = broadcast::channel(32);
    let fabric = Fabric::connect(
        &url,
        "fixture".into(),
        events,
        telemetry.clone(),
        Arc::new(AtomicBool::new(false)),
    )
    .await
    .unwrap();
    {
        let mut t = telemetry.lock().unwrap();
        t.bodies = json!([
            {"body":"h1","data":{"capabilities":{"creative":true}}},
            {"body":"h2","data":{"capabilities":{"creative":true}}}
        ]);
        t.wire(&json!({"method":"mc.state","params":{"body":"h1","data":{
            "owner":{"player":"owner","online":true,"stop_epoch":"0"}}}}));
        t.select("h1").unwrap();
        let capture = crate::creative_undo::Capture::new(
            crate::creative_undo::scope(&t, &json!("h1")),
            json!({"job":"job","task":"task","part":"part"}),
            &json!([{ "pos":{"x":1,"y":2,"z":3},"block":"minecraft:air"}]),
        );
        t.undo.record(
            capture,
            &json!({"result":{"evidence":{"changed":[
                {"pos":{"x":1,"y":2,"z":3},"from":"minecraft:air","to":"minecraft:stone"}
            ]}}}),
        );
        t.undo.set_terminal(&json!("task"), true);
        assert_eq!(t.undo_view()["cells"], 1);
    }
    for body in ["h2", "h1"] {
        server
            .receipts
            .send(json!({"jsonrpc":"2.0","method":"body.departed",
            "params":{"body":body,"seq":1,"at":"2026-12-30T00:00:00Z","data":{"server":"other"}}}))
            .await
            .unwrap();
        let update = tokio::time::timeout(Duration::from_secs(2), live.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(update["type"], "creative.undo");
        if body == "h2" {
            assert_eq!(update["data"]["creative_undo"]["cells"], 1);
        } else {
            assert!(update["data"]["creative_undo"].is_null());
        }
        let event = tokio::time::timeout(Duration::from_secs(2), live.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(event["type"], "fabric.event");
        assert_eq!(event["data"]["method"], "body.departed");
    }
    assert!(telemetry.lock().unwrap().connected);
    server.round_trip(&fabric, "mc.query").await;
}

#[tokio::test]
async fn expired_and_cancelled_calls_recover_capacity_with_late_receipts() {
    let (url, mut server) = StandIn::start().await;
    let dir = tempdir().unwrap();
    let telemetry = crate::telemetry::Telemetry::open(dir.path()).unwrap();
    let (events, _) = broadcast::channel(32);
    let fabric = Fabric::connect(
        &url,
        "fixture".into(),
        events,
        telemetry.clone(),
        Arc::new(AtomicBool::new(false)),
    )
    .await
    .unwrap();
    // Keep a higher-level uncertain parcel fence; transport retirement must not
    // turn this into a completion or release its custody/binding.
    {
        let mut t = telemetry.lock().unwrap();
        let owner = json!({"player":"owner","online":true,"stop_epoch":"s","presence_epoch":"p","delegation_epoch":"d"});
        t.bodies = json!([{"body":"h1","data":{"capabilities":{"creative":true}}}]);
        t.state = json!({"body":"h1","data":{"owner":owner,"scan":[{"pos":{"x":1,"y":2,"z":3},"block":"minecraft:air"}]}});
        t.product = json!({"active":{"correlation":"held","flight":{"id":"flight"}},"uncertain_regions":[{"body":"h1","pending":true}]});
        t.binding = json!({"turn":"held","body":"h1","session":"s1","owner":owner});
    }
    let fence = telemetry.lock().unwrap().product.clone();
    let binding = telemetry.lock().unwrap().binding.clone();
    let mut seen = std::collections::BTreeSet::new();
    let mut late = Vec::new();
    // More than the late tail's capacity also exercises eviction without
    // consuming admission, fabricating receipts or dispatching retries.
    for batch in 0..9 {
        let deadline = tokio::time::Instant::now() + Duration::from_millis(300);
        let mut tasks = Vec::new();
        for i in 0..32 {
            let f = fabric.clone();
            tasks.push(tokio::spawn(async move {
                f.call_until(
                    "mc.place".into(),
                    json!({"body":"h1","_product_action":"flight","args":{"batch":batch,"i":i}}),
                    deadline,
                )
                .await
            }));
        }
        for _ in 0..32 {
            let call = server.next().await;
            assert_eq!(call["method"], "mc.place");
            assert!(seen.insert(call["id"].to_string()), "duplicate mutation ID");
            late.push(call);
        }
        for task in tasks {
            let error = task.await.unwrap().unwrap_err();
            assert!(
                error.contains("deadline")
                    && error.contains("effects uncertain")
                    && error.contains("not retried"),
                "{error}"
            );
        }
    }
    assert_eq!(seen.len(), 288);
    assert_eq!(telemetry.lock().unwrap().product, fence);
    assert_eq!(telemetry.lock().unwrap().binding, binding);
    // No mutation response has arrived; control frames alone keep this socket alive.
    server.round_trip(&fabric, "mc.query").await;
    server.round_trip(&fabric, "mc.stop").await;

    // Expired explicit Stops also relinquish their transport slots, including
    // the reserved half above ordinary admission's ceiling.
    let mut stops = Vec::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    for _ in 0..64 {
        let f = fabric.clone();
        stops.push(tokio::spawn(async move {
            f.call_until("mc.stop".into(), json!({"body":"h1"}), deadline)
                .await
        }));
        // Pace enqueueing so this tests pending slots, not the 32-entry queue.
        let call = server.next().await;
        assert_eq!(call["method"], "mc.stop");
    }
    for task in stops {
        assert!(
            task.await
                .unwrap()
                .unwrap_err()
                .contains("effects uncertain")
        );
    }
    server.round_trip(&fabric, "mc.query").await;
    server.round_trip(&fabric, "mc.stop").await;

    // Cancel callers after dispatch, long before their absolute deadlines.
    let mut cancelled = Vec::new();
    for _ in 0..32 {
        let f = fabric.clone();
        cancelled.push(tokio::spawn(async move {
            f.call_until(
                "mc.dig".into(),
                json!({"body":"h1","args":{}}),
                tokio::time::Instant::now() + Duration::from_secs(60),
            )
            .await
        }));
    }
    for _ in 0..32 {
        let call = server.next().await;
        assert_eq!(call["method"], "mc.dig");
        late.push(call);
    }
    for task in cancelled {
        task.abort();
        assert!(task.await.unwrap_err().is_cancelled());
    }
    server.round_trip(&fabric, "mc.query").await;
    server.round_trip(&fabric, "mc.stop").await;
    {
        let t = telemetry.lock().unwrap();
        let scope = crate::creative_undo::scope(&t, &json!("h1"));
        assert_eq!(
            t.undo.summary(&scope)["cells"],
            0,
            "expiry is not a receipt"
        );
    }
    for call in &late {
        server.answer(call).await;
    }
    // Duplicate late receipts are ignored after the first real receipt.
    server.answer(late.last().unwrap()).await;
    // A read response is ordered after all the late receipts on this socket.
    server.round_trip(&fabric, "mc.query").await;
    let traces = telemetry.lock().unwrap().traces().unwrap();
    let entries = traces["entries"].as_array().unwrap();
    assert_eq!(
        entries
            .iter()
            .filter(|e| e["phase"] == "dispatch-attempt"
                && matches!(e["op"].as_str(), Some("mc.place" | "mc.dig")))
            .count(),
        320
    );
    assert_eq!(
        entries
            .iter()
            .filter(|e| e["phase"] == "result"
                && matches!(e["op"].as_str(), Some("mc.place" | "mc.dig")))
            .count(),
        MAX_LATE_RECEIPTS - 64
    );
    let recent_id = late.last().unwrap()["id"].clone();
    assert_eq!(
        entries
            .iter()
            .filter(|e| e["id"] == recent_id && e["phase"] == "result")
            .count(),
        1
    );
    assert_eq!(telemetry.lock().unwrap().product, fence);
    assert_eq!(telemetry.lock().unwrap().binding, binding);
    {
        let t = telemetry.lock().unwrap();
        let scope = crate::creative_undo::scope(&t, &json!("h1"));
        assert_eq!(
            t.undo.plan(&scope, "held", "held", None)[0]["prior_block"],
            "minecraft:air"
        );
        assert_eq!(t.undo.summary(&scope)["parts"][0]["terminal"], false);
    }
    assert!(
        server.calls.try_recv().is_err(),
        "no replay after late receipts"
    );
}

#[tokio::test]
async fn explicit_stop_has_reserved_admission_while_ordinary_calls_are_live() {
    let (url, mut server) = StandIn::start().await;
    let dir = tempdir().unwrap();
    let telemetry = crate::telemetry::Telemetry::open(dir.path()).unwrap();
    let (events, _) = broadcast::channel(32);
    let fabric = Fabric::connect(
        &url,
        "fixture".into(),
        events,
        telemetry,
        Arc::new(AtomicBool::new(false)),
    )
    .await
    .unwrap();
    let mut held = Vec::new();
    for _ in 0..32 {
        let f = fabric.clone();
        held.push(tokio::spawn(async move {
            f.call("mc.query".into(), json!({})).await
        }));
    }
    for _ in 0..32 {
        server.next().await;
    }
    assert!(
        fabric
            .call("mc.query".into(), json!({}))
            .await
            .unwrap_err()
            .contains("pending limit")
    );
    server.round_trip(&fabric, "mc.stop").await;
    for task in held {
        task.abort();
    }
}
