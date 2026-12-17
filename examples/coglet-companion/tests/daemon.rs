//! Black-box tests launch one real native daemon, not a replacement engine.
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    time::Duration,
};

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-coglet-companion");
struct Daemon {
    child: Child,
    url: String,
    client: reqwest::blocking::Client,
}
impl Drop for Daemon {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Daemon {
    fn start(root: &std::path::Path, fabric: Option<(&str, &std::path::Path)>) -> Self {
        let init = Command::new(BIN)
            .args(["--init", "--approve-bootstrap"])
            .arg(root)
            .output()
            .unwrap();
        assert!(
            init.status.success(),
            "{}",
            String::from_utf8_lossy(&init.stderr)
        );
        Self::open(root, fabric)
    }
    fn open(root: &std::path::Path, fabric: Option<(&str, &std::path::Path)>) -> Self {
        let mut cmd = Command::new(BIN);
        cmd.args(["--daemon"])
            .arg(root)
            .arg("127.0.0.1:0")
            .env_remove("CRAFTMAX_FABRIC_URL")
            .env_remove("ADAPTER_TOKEN_FILE")
            .env_remove("CRAFTMAX_MODEL_URL")
            .env_remove("CRAFTMAX_MODEL")
            .env_remove("CRAFTMAX_MODEL_KEY")
            .env_remove("OPENAI_BASE_URL")
            .env_remove("OPENAI_MODEL")
            .env_remove("LLM_MODEL")
            .env_remove("OPENAI_API_KEY")
            .env_remove("OPENROUTER_API_KEY")
            .env_remove("RCON_PORT")
            .env_remove("RCON_PASSWORD")
            .env_remove("MC_HOST")
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        if let Some((url, file)) = fabric {
            cmd.env("CRAFTMAX_FABRIC_URL", url)
                .env("ADAPTER_TOKEN_FILE", file);
        }
        let mut child = cmd.spawn().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut line = String::new();
            BufReader::new(stdout).read_line(&mut line).unwrap();
            let _ = tx.send(line);
        });
        let line = rx
            .recv_timeout(Duration::from_secs(120))
            .expect("daemon startup deadline");
        let ready: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(ready["state"], "ready");
        assert_eq!(ready["pid"], child.id());
        Self {
            child,
            url: format!("http://{}", ready["listen"].as_str().unwrap()),
            client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(90))
                .build()
                .unwrap(),
        }
    }
    fn post(&self, v: Value) -> Value {
        self.client
            .post(format!("{}/api/command", self.url))
            .json(&v)
            .send()
            .unwrap()
            .json()
            .unwrap()
    }
}
#[test]
fn resident_native_owner_streams_and_preserves_flight_state() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    let response = d
        .client
        .get(format!("{}/api/stream", d.url))
        .send()
        .unwrap();
    assert!(
        response.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/event-stream")
    );
    let mut stream = BufReader::new(response);
    let mut first = String::new();
    stream.read_line(&mut first).unwrap();
    assert!(first.contains("snapshot"));
    let pid = d.child.id();
    for i in 0..3 {
        let turn = format!("{i:032x}");
        assert_eq!(
            d.post(json!({"op":"flight","command":{"op":"admit","turn":turn}}))["ok"],
            true
        );
        let health: Value = d
            .client
            .get(format!("{}/health", d.url))
            .send()
            .unwrap()
            .json()
            .unwrap();
        assert_eq!(health["result"]["pid"], pid);
    }
    // Real guest chat commits, then telemetry carries the committed native journal.
    let reply = d.post(
        json!({"op":"chat","turn":"11111111111111111111111111111111","text":"Check my inventory"}),
    );
    assert_eq!(reply["ok"], true, "{reply}");
    let mut frame = String::new();
    for _ in 0..40 {
        let mut line = String::new();
        stream.read_line(&mut line).unwrap();
        frame.push_str(&line);
        if frame.contains("event: spend") {
            break;
        }
    }
    assert!(frame.contains("event: event"), "{frame}");
    assert!(frame.contains("event: spend"), "{frame}");
    assert_eq!(d.post(json!({"op":"steer","turn":"11111111111111111111111111111111","text":"Use the nearby chest"}))["ok"],true);
    assert_eq!(
        d.post(json!({"op":"pause","turn":"11111111111111111111111111111111"}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"chat","turn":"22222222222222222222222222222222","text":"Hello"}))["ok"],
        false
    );
    assert_eq!(
        d.post(json!({"op":"resume","turn":"22222222222222222222222222222222"}))["ok"],
        true
    );
    assert_eq!(d.post(json!({"op":"voice","turn":"22222222222222222222222222222222","text":"Check my inventory"}))["ok"],true);
    assert_eq!(
        d.post(json!({"op":"stop","turn":"22222222222222222222222222222222"}))["ok"],
        true
    );
    // Linux task children reports live children; static source assertion below
    // also excludes short-lived children that could disappear before this sample.
    #[cfg(target_os = "linux")]
    for entry in std::fs::read_dir(format!("/proc/{pid}/task")).unwrap() {
        let path = entry.unwrap().path().join("children");
        assert!(std::fs::read_to_string(path).unwrap().trim().is_empty());
    }
    for source in [
        include_str!("../src/daemon.rs"),
        include_str!("../src/daemon/ingress.rs"),
        include_str!("../src/daemon/pcm.rs"),
        include_str!("../src/rcon.rs"),
        include_str!("../src/fabric.rs"),
        include_str!("../src/guest_engine.rs"),
        include_str!("../src/product_loop.rs"),
        include_str!("../src/product_loop/approach.rs"),
        include_str!("../src/product_loop/follow.rs"),
        include_str!("../src/product_loop/level.rs"),
        include_str!("../src/product_loop/program.rs"),
        include_str!("../src/telemetry.rs"),
        include_str!("../src/telemetry/coglets.rs"),
        include_str!("../src/telemetry/intentions.rs"),
    ] {
        assert!(!source.contains("process::Command"));
    }
    let hostile = d
        .client
        .post(format!("{}/api/command", d.url))
        .header("Origin", "https://evil.invalid")
        .json(&json!({"op":"resume","turn":"11111111111111111111111111111111"}))
        .send()
        .unwrap();
    assert_eq!(hostile.status(), 403);
    assert_eq!(d.post(json!({"op":"resume","turn":"bad"}))["ok"], false);
    drop(stream);
    drop(d);
    let d = Daemon::open(&tmp.path().join("state"), None);
    let reply = d
        .post(json!({"op":"voice","turn":"33333333333333333333333333333333","text":"Hello again"}));
    assert_eq!(reply["ok"], true, "restart sequence: {reply}");
}

#[test]
fn direct_fabric_websocket_dispatch_and_no_reconnect_replay() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let listener = rt
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (seen_tx, seen_rx) = std::sync::mpsc::channel();
    let task=rt.spawn(async move {
        let (tcp,_)=listener.accept().await.unwrap();
        let mut ws=tokio_tungstenite::accept_async(tcp).await.unwrap();
        let hello:Value=serde_json::from_str(ws.next().await.unwrap().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(hello["method"],"hello"); assert_eq!(hello["params"]["token"],"test-token");
        ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({"jsonrpc":"2.0","id":"hello","result":{"version":"0.1"}}).to_string().into())).await.unwrap();
        let call:Value=serde_json::from_str(ws.next().await.unwrap().unwrap().to_text().unwrap()).unwrap();
        seen_tx.send(call.clone()).unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({"jsonrpc":"2.0","id":call["id"],"result":{"source":"adapter","result":{"status":"done"}}}).to_string().into())).await.unwrap();
        ws.close(None).await.unwrap();
        assert!(tokio::time::timeout(Duration::from_millis(300),listener.accept()).await.is_err(),"unexpected reconnect");
    });
    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = Daemon::start(&tmp.path().join("state"), Some((&url, &token)));
    let reply=d.post(json!({"op":"fabric_action","method":"mc.query","body":"h_test","args":{"what":"inventory"},"deadline_s":5}));
    assert_eq!(reply["ok"], true, "{reply}");
    let seen = seen_rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(seen["method"], "mc.query");
    assert_eq!(seen["params"]["body"], "h_test");
    assert_eq!(seen["params"]["deadline_s"], 5);
    rt.block_on(task).unwrap();
    let reply = d.post(
        json!({"op":"fabric_action","method":"mc.query","body":"h_test","args":{},"deadline_s":5}),
    );
    assert_eq!(reply["ok"], false, "{reply}");
}
#[test]
fn refuses_non_loopback_listener() {
    let result = Command::new(BIN)
        .args(["--daemon", "unused", "0.0.0.0:8080"])
        .output()
        .unwrap();
    assert!(!result.status.success());
    assert!(String::from_utf8_lossy(&result.stderr).contains("loopback"));
}

#[test]
fn stop_has_reserved_capacity_and_fences_admission_until_receipt() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let listener = rt
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (saturated_tx, saturated_rx) = std::sync::mpsc::channel();
    let (stop_tx, stop_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = tokio::sync::oneshot::channel();
    let task = rt.spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
        let _ = ws.next().await.unwrap().unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(
            json!({"jsonrpc":"2.0","id":"hello","result":{}})
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
        let mut pending = Vec::new();
        for _ in 0..32 {
            let v: Value =
                serde_json::from_str(ws.next().await.unwrap().unwrap().to_text().unwrap()).unwrap();
            assert_eq!(v["method"], "mc.query");
            pending.push(v);
        }
        saturated_tx.send(()).unwrap();
        let stop: Value =
            serde_json::from_str(ws.next().await.unwrap().unwrap().to_text().unwrap()).unwrap();
        assert_eq!(stop["method"], "mc.stop");
        stop_tx.send(()).unwrap();
        release_rx.await.unwrap();
        pending.push(stop);
        for v in pending {
            ws.send(tokio_tungstenite::tungstenite::Message::Text(
                json!({"jsonrpc":"2.0","id":v["id"],"result":{"status":"done"}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
        }
    });
    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = std::sync::Arc::new(Daemon::start(
        &tmp.path().join("state"),
        Some((&url, &token)),
    ));
    let mut calls = Vec::new();
    for _ in 0..32 {
        let d = d.clone();
        calls.push(std::thread::spawn(move || d.post(json!({"op":"fabric_action","method":"mc.query","body":"h_test","args":{},"deadline_s":60}))));
    }
    saturated_rx.recv_timeout(Duration::from_secs(15)).unwrap();
    let stop_d = d.clone();
    let stop = std::thread::spawn(move || {
        stop_d.post(json!({"op":"stop","body":"h_test","turn":"11111111111111111111111111111111"}))
    });
    stop_rx.recv_timeout(Duration::from_secs(15)).unwrap();
    assert_eq!(
        d.post(json!({"op":"chat","turn":"22222222222222222222222222222222","text":"Hello"}))["ok"],
        false
    );
    let resume_d = d.clone();
    let (resumed_tx, resumed_rx) = std::sync::mpsc::channel();
    let resume = std::thread::spawn(move || {
        let result =
            resume_d.post(json!({"op":"resume","turn":"33333333333333333333333333333333"}));
        resumed_tx.send(result).unwrap();
    });
    assert!(resumed_rx.recv_timeout(Duration::from_millis(100)).is_err());
    release_tx.send(()).unwrap();
    assert_eq!(stop.join().unwrap()["ok"], true);
    assert_eq!(
        resumed_rx.recv_timeout(Duration::from_secs(15)).unwrap()["ok"],
        true
    );
    resume.join().unwrap();
    for call in calls {
        assert_eq!(call.join().unwrap()["ok"], true);
    }
    rt.block_on(task).unwrap();
    let health: Value = d
        .client
        .get(format!("{}/health", d.url))
        .send()
        .unwrap()
        .json()
        .unwrap();
    assert_eq!(health["result"]["paused"], false);
}

#[test]
fn refuses_fabric_url_userinfo_before_network_dispatch() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("state");
    assert!(
        Command::new(BIN)
            .args(["--init", "--approve-bootstrap"])
            .arg(&root)
            .status()
            .unwrap()
            .success()
    );
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let output = Command::new(BIN)
        .arg("--daemon")
        .arg(root)
        .arg("127.0.0.1:0")
        .env(
            "CRAFTMAX_FABRIC_URL",
            "ws://127.0.0.1:1234@example.invalid:80",
        )
        .env("ADAPTER_TOKEN_FILE", token)
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("loopback"));
}

#[test]
fn stop_and_chat_recover_after_guest_latch() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    assert_eq!(
        d.post(json!({"op":"chat","turn":"11111111111111111111111111111111","text":"Check my inventory"}))["ok"],
        true
    );
    // Simulate a failed guest event latching Embedding::companion = None.
    assert_eq!(
        d.post(json!({
            "op": "guest",
            "request": {
                "op": "event",
                "guest": "fast",
                "event": {
                    "source": "hub:0000000000000000000000000000000000000000000000000000000000000000",
                    "kind": "world.observation",
                    "seq": 1,
                    "logical_time": 1,
                    "correlation_id": "00000000000000000000000000000000",
                    "payload": {}
                }
            }
        }))["ok"],
        false
    );
    assert_eq!(
        d.post(json!({"op":"stop","turn":"11111111111111111111111111111111"}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"resume","turn":"22222222222222222222222222222222"}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"chat","turn":"33333333333333333333333333333333","text":"Check my inventory"}))["ok"],
        true
    );
}

#[test]
fn state_flood_does_not_starve_stop() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let listener = rt
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (bodies_tx, bodies_rx) = std::sync::mpsc::channel();
    let task = rt.spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
        let _ = ws.next().await.unwrap().unwrap();
        ws.send(tokio_tungstenite::tungstenite::Message::Text(
            json!({
                "jsonrpc": "2.0",
                "id": "hello",
                "result": {
                    "session": "s_test",
                    "bodies": [{
                        "body": "h_test",
                        "data": {
                            "capabilities": {"creative": true, "ops": ["mc.query", "mc.stop"]},
                            "position": {"x": 0, "y": 64, "z": 0}
                        }
                    }]
                }
            })
            .to_string()
            .into(),
        ))
        .await
        .unwrap();
        bodies_tx.send(()).unwrap();
        for i in 0..100 {
            let _ = ws
                .send(tokio_tungstenite::tungstenite::Message::Text(
                    json!({
                        "jsonrpc": "2.0",
                        "method": "mc.state",
                        "params": {
                            "body": "h_test",
                            "data": {
                                "owner": {
                                    "player": "tester",
                                    "online": true,
                                    "stop_epoch": 0,
                                    "presence_epoch": 0,
                                    "delegation_epoch": 0
                                },
                                "position": {"x": i, "y": 64, "z": 0},
                                "inventory": [],
                                "near": []
                            }
                        }
                    })
                    .to_string()
                    .into(),
                ))
                .await;
        }
        while let Some(Ok(msg)) = ws.next().await {
            if let Ok(text) = msg.to_text() {
                if let Ok(v) = serde_json::from_str::<Value>(text) {
                    if let Some(id) = v.get("id") {
                        let _ = ws
                            .send(tokio_tungstenite::tungstenite::Message::Text(
                                json!({"jsonrpc":"2.0","id":id,"result":{"status":"done"}})
                                    .to_string()
                                    .into(),
                            ))
                            .await;
                        if v["method"] == "mc.stop" {
                            break;
                        }
                    }
                }
            }
        }
    });
    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = Daemon::start(&tmp.path().join("state"), Some((&url, &token)));
    bodies_rx.recv_timeout(Duration::from_secs(10)).unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    loop {
        let overview: Value = d
            .client
            .get(format!("{}/api/overview", d.url))
            .send()
            .unwrap()
            .json()
            .unwrap();
        if overview["selected_body"] == "h_test" && overview["state"]["data"]["position"]["x"] == 99
        {
            break;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "overview never selected h_test: {overview}"
        );
        std::thread::sleep(Duration::from_millis(25));
    }
    assert_eq!(
        d.post(json!({"op":"stop","body":"h_test","turn":"11111111111111111111111111111111"}))["ok"],
        true
    );
    rt.block_on(task).unwrap();
}

#[test]
fn per_body_play_profile_empty_roster_pause_and_outcome_priority_under_obs_burst() {
    use futures_util::{SinkExt, StreamExt};

    let rt = tokio::runtime::Runtime::new().unwrap();
    let listener = rt
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    let (phase_tx, mut phase_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let task = rt.spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
        let hello = ws.next().await.unwrap().unwrap();
        let v: Value = serde_json::from_str(hello.to_text().unwrap()).unwrap();
        assert_eq!(v["method"], "hello");
        ws.send(tokio_tungstenite::tungstenite::Message::Text(
            json!({"jsonrpc":"2.0","id":v["id"],"result":{"version":"0.1","session":"s_profile"}})
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
        let _ = ready_tx.send(());
        loop {
            tokio::select! {
                Some(frame) = phase_rx.recv() => {
                    if frame.is_null() {
                        break;
                    }
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(frame.to_string().into()))
                        .await
                        .unwrap();
                }
                msg = ws.next() => {
                    let Some(Ok(msg)) = msg else { break };
                    if let Ok(text) = msg.to_text() {
                        if let Ok(req) = serde_json::from_str::<Value>(text) {
                            if let Some(id) = req.get("id") {
                                let _ = ws
                                    .send(tokio_tungstenite::tungstenite::Message::Text(
                                        json!({"jsonrpc":"2.0","id":id,"result":{"status":"done"}})
                                            .to_string()
                                            .into(),
                                    ))
                                    .await;
                            }
                        }
                    }
                }
            }
        }
    });

    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = Daemon::start(&tmp.path().join("state"), Some((&url, &token)));
    ready_rx.recv_timeout(Duration::from_secs(10)).unwrap();

    // Empty Fabric roster: Pause/Resume/Stop with omitted body succeeds cleanly without bricking.
    assert_eq!(
        d.post(json!({"op":"pause","turn":"11111111111111111111111111111111"}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"resume","turn":"11111111111111111111111111111111"}))["ok"],
        true
    );

    // 1) Minor owner even with creative=true -> public-minor (never creative-sandbox).
    phase_tx
        .send(json!({
            "jsonrpc":"2.0",
            "method":"body.appeared",
            "params":{
                "body":"h_pip",
                "data":{
                    "owner":{"player":"p_kid","data_class":"minor"},
                    "capabilities":{"creative":true,"ops":["mc.dig","mc.place","mc.stop"]}
                }
            }
        }))
        .unwrap();
    // Single-body roster before first mc.state: Pause/Resume without explicit body resolves sole body.
    assert_eq!(
        d.post(json!({"op":"pause","turn":"12121212121212121212121212121212"}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"resume","turn":"12121212121212121212121212121212"}))["ok"],
        true
    );
    phase_tx
        .send(json!({
            "jsonrpc":"2.0",
            "method":"mc.state",
            "params":{"body":"h_pip","data":{"position":{"x":1,"y":77,"z":1}}}
        }))
        .unwrap();
    let wait_selected = |expected: &str| {
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        loop {
            let ov: Value = d
                .client
                .get(format!("{}/api/overview", d.url))
                .send()
                .unwrap()
                .json()
                .unwrap();
            if ov["selected_body"].as_str() == Some(expected) {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "never selected {expected}: {ov}"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    wait_selected("h_pip");
    let turn1 = "22222222222222222222222222222222";
    let r1 = d.post(json!({"op":"chat","turn":turn1,"text":"Move block"}));
    assert_eq!(r1["ok"], true, "{r1}");
    assert_eq!(
        r1["result"]["committed"]["journal"]["events"][0]["payload"]["play_profile"],
        "public-minor"
    );
    // Wait for unconfigured-model turn to settle before next turn.
    let wait_settled = |min_chat_rows: usize| {
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        loop {
            let ov: Value = d
                .client
                .get(format!("{}/api/overview", d.url))
                .send()
                .unwrap()
                .json()
                .unwrap();
            if ov["status"]["busy"] == false
                && ov["chat"]
                    .as_array()
                    .is_some_and(|c| c.len() >= min_chat_rows)
            {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "turn never settled: {ov}"
            );
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    wait_settled(3);

    // 2) Adult + creative-helper -> creative-sandbox; body.gone removes body cleanly.
    phase_tx
        .send(json!({"jsonrpc":"2.0","method":"body.gone","params":{"body":"h_pip"}}))
        .unwrap();
    phase_tx
        .send(json!({
            "jsonrpc":"2.0",
            "method":"body.appeared",
            "params":{
                "body":"h_adult",
                "data":{
                    "owner":{"player":"p_adult","data_class":"adult"},
                    "capabilities":{"creative-helper":true,"ops":["mc.dig","mc.place","mc.stop"]}
                }
            }
        }))
        .unwrap();
    // Observation flood coalesces cleanly without starving subsequent requests or outcomes.
    for i in 0..80 {
        phase_tx
            .send(json!({
                "jsonrpc":"2.0",
                "method":"mc.state",
                "params":{"body":"h_adult","data":{"position":{"x":i,"y":77,"z":1}}}
            }))
            .unwrap();
    }
    wait_selected("h_adult");
    let turn2 = "33333333333333333333333333333333";
    let r2 = d.post(json!({"op":"chat","turn":turn2,"text":"Move block creative"}));
    assert_eq!(r2["ok"], true, "{r2}");
    assert_eq!(
        r2["result"]["committed"]["journal"]["events"][0]["payload"]["play_profile"],
        "creative-sandbox"
    );
    wait_settled(6);

    let _ = phase_tx.send(Value::Null);
    rt.block_on(task).unwrap();
}
