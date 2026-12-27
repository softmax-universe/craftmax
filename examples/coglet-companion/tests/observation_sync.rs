//! A receipt must never reach the product guest ahead of the arrival observation.
//!
//! The fake Fabric answers `mc.goto` by emitting a new `mc.state` immediately before the
//! `done` response, i.e. inside the 500ms observation throttle window. The next planner
//! prompt (built from the receipt reduction) must carry the arrived coordinates.
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};
use tokio_tungstenite::tungstenite::Message;

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-coglet-companion");
const TARGET_X: i64 = 4242;
// Fabric settles slightly off the waypoint, so only the observation can carry this value.
const ARRIVED_X: i64 = 5151;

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
    fn start(root: &std::path::Path, fabric: &str, token: &std::path::Path, model: &str) -> Self {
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
        let mut child = Command::new(BIN)
            .arg("--daemon")
            .arg(root)
            .arg("127.0.0.1:0")
            .env("CRAFTMAX_FABRIC_URL", fabric)
            .env("ADAPTER_TOKEN_FILE", token)
            .env("CRAFTMAX_MODEL_URL", model)
            .env("CRAFTMAX_MODEL", "fake-planner")
            .env("CRAFTMAX_MODEL_KEY", "test-key")
            .env_remove("OPENAI_BASE_URL")
            .env_remove("OPENAI_MODEL")
            .env_remove("LLM_MODEL")
            .env_remove("OPENAI_API_KEY")
            .env_remove("OPENROUTER_API_KEY")
            .env_remove("RCON_PORT")
            .env_remove("RCON_PASSWORD")
            .env_remove("MC_HOST")
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .unwrap();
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
    fn overview(&self) -> Value {
        self.client
            .get(format!("{}/api/overview", self.url))
            .send()
            .unwrap()
            .json()
            .unwrap()
    }
}

/// Minimal OpenAI-compatible endpoint: records every request body, replies from `script`.
async fn serve_model(listener: TcpListener, prompts: Arc<Mutex<Vec<String>>>, script: Vec<Value>) {
    loop {
        let Ok((mut sock, _)) = listener.accept().await else {
            return;
        };
        let mut buf = Vec::new();
        let mut chunk = [0u8; 8192];
        let body = loop {
            let n = sock.read(&mut chunk).await.unwrap_or(0);
            if n == 0 {
                break None;
            }
            buf.extend_from_slice(&chunk[..n]);
            let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") else {
                continue;
            };
            let head = String::from_utf8_lossy(&buf[..end]).to_lowercase();
            let len = head
                .lines()
                .find_map(|l| l.strip_prefix("content-length:"))
                .and_then(|v| v.trim().parse::<usize>().ok())
                .unwrap_or(0);
            if buf.len() >= end + 4 + len {
                break Some(String::from_utf8_lossy(&buf[end + 4..end + 4 + len]).into_owned());
            }
        };
        let Some(body) = body else { continue };
        let index = {
            let mut p = prompts.lock().unwrap();
            p.push(body);
            p.len() - 1
        };
        let decision = script
            .get(index)
            .cloned()
            .unwrap_or_else(|| script[script.len() - 1].clone());
        let payload = json!({
            "id": format!("chatcmpl-{index}"),
            "object": "chat.completion",
            "choices": [{"index": 0, "finish_reason": "stop",
                "message": {"role": "assistant", "content": decision.to_string()}}],
            "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
        })
        .to_string();
        let resp = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
            payload.len(),
            payload
        );
        let _ = sock.write_all(resp.as_bytes()).await;
        let _ = sock.shutdown().await;
    }
}

#[test]
fn arrival_observation_precedes_receipt_and_reaches_next_prompt() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let prompts = Arc::new(Mutex::new(Vec::<String>::new()));
    let model_listener = rt.block_on(TcpListener::bind("127.0.0.1:0")).unwrap();
    let model_url = format!(
        "http://{}/v1/chat/completions",
        model_listener.local_addr().unwrap()
    );
    let goto = json!({"skill":"goto","args_json":json!({"x":TARGET_X,"y":77,"z":1}).to_string()});
    rt.spawn(serve_model(
        model_listener,
        prompts.clone(),
        vec![
            json!({"reply":"On my way.","action":goto}),
            json!({"action":null,"reply":"Arrived.","disposition":"done","construction_required":false}),
        ],
    ));

    let fabric_listener = rt.block_on(TcpListener::bind("127.0.0.1:0")).unwrap();
    let fabric_url = format!("ws://{}", fabric_listener.local_addr().unwrap());
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    let (phase_tx, mut phase_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    let fabric = rt.spawn(async move {
        let (stream, _) = fabric_listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
        let hello = ws.next().await.unwrap().unwrap();
        let v: Value = serde_json::from_str(hello.to_text().unwrap()).unwrap();
        assert_eq!(v["method"], "hello");
        let text = |v: Value| Message::Text(v.to_string().into());
        ws.send(text(json!({"jsonrpc":"2.0","id":v["id"],
            "result":{"version":"0.1","session":"s_obs_sync"}})))
            .await
            .unwrap();
        let _ = ready_tx.send(());
        let mut seq = 1u64;
        loop {
            tokio::select! {
                Some(frame) = phase_rx.recv() => {
                    if frame.is_null() { break; }
                    ws.send(text(frame)).await.unwrap();
                }
                msg = ws.next() => {
                    let Some(Ok(msg)) = msg else { break };
                    let Ok(req) = serde_json::from_str::<Value>(msg.to_text().unwrap_or("")) else { continue };
                    let Some(id) = req.get("id") else { continue };
                    if req["method"] == "mc.goto" {
                        // Arrival state lands inside the observation throttle window,
                        // right before the action result.
                        seq += 1;
                        ws.send(text(json!({"jsonrpc":"2.0","method":"mc.state",
                            "params":{"body":"h_pip","seq":seq,
                                "data":{"owner":{"player":"p_adult","online":true,"stop_epoch":0,"presence_epoch":1,"delegation_epoch":0},"task":null,"pos":{"x":ARRIVED_X,"y":77,"z":1}}}})))
                            .await
                            .unwrap();
                    }
                    ws.send(text(json!({"jsonrpc":"2.0","id":id,"result":{"status":"done"}})))
                        .await
                        .unwrap();
                }
            }
        }
    });

    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = Daemon::start(&tmp.path().join("state"), &fabric_url, &token, &model_url);
    ready_rx.recv_timeout(Duration::from_secs(10)).unwrap();

    phase_tx
        .send(
            json!({"jsonrpc":"2.0","method":"body.appeared","params":{"body":"h_pip","data":{
            "owner":{"player":"p_adult","data_class":"adult"},
            "capabilities":{"creative-helper":true,"ops":["mc.goto","mc.stop"]}}}}),
        )
        .unwrap();
    phase_tx
        .send(
            json!({"jsonrpc":"2.0","method":"mc.state","params":{"body":"h_pip","seq":1,
            "data":{"owner":{"player":"p_adult","online":true,"stop_epoch":0,"presence_epoch":1,"delegation_epoch":0},"task":null,"pos":{"x":1,"y":77,"z":1}}}}),
        )
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while d.overview()["selected_body"].as_str() != Some("h_pip") {
        assert!(Instant::now() < deadline, "body never selected");
        std::thread::sleep(Duration::from_millis(20));
    }

    let turn = "44444444444444444444444444444444";
    let r = d.post(json!({"op":"chat","turn":turn,"text":"Fly to the waypoint"}));
    assert_eq!(r["ok"], true, "{r}");

    let deadline = Instant::now() + Duration::from_secs(30);
    while prompts.lock().unwrap().len() < 2 {
        assert!(
            Instant::now() < deadline,
            "planner never saw the post-move turn: {}",
            d.overview()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let seen = prompts.lock().unwrap().clone();
    let needle = format!("{ARRIVED_X}");
    assert!(
        !seen[0].contains(&needle),
        "first prompt predates the move: {}",
        seen[0]
    );
    assert!(
        seen[1].contains(&needle),
        "next prompt must carry the arrived coordinates: {}",
        seen[1]
    );

    let _ = phase_tx.send(Value::Null);
    rt.block_on(fabric).unwrap();
}

// behavior: companion.owner-game-chat
#[test]
fn owner_game_chat_reaches_the_planner_with_its_command_time_snapshot() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let prompts = Arc::new(Mutex::new(Vec::<String>::new()));
    let model_listener = rt.block_on(TcpListener::bind("127.0.0.1:0")).unwrap();
    let model_url = format!(
        "http://{}/v1/chat/completions",
        model_listener.local_addr().unwrap()
    );
    rt.spawn(serve_model(
        model_listener,
        prompts.clone(),
        vec![
            json!({"action":null,"reply":"Done.","disposition":"done","construction_required":false}),
        ],
    ));

    let fabric_listener = rt.block_on(TcpListener::bind("127.0.0.1:0")).unwrap();
    let fabric_url = format!("ws://{}", fabric_listener.local_addr().unwrap());
    let (phase_tx, mut phase_rx) = tokio::sync::mpsc::unbounded_channel::<Value>();
    rt.spawn(async move {
        let (stream, _) = fabric_listener.accept().await.unwrap();
        let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
        let hello = ws.next().await.unwrap().unwrap();
        let v: Value = serde_json::from_str(hello.to_text().unwrap()).unwrap();
        let text = |v: Value| Message::Text(v.to_string().into());
        ws.send(text(json!({"jsonrpc":"2.0","id":v["id"],
            "result":{"version":"0.1","session":"s_heard"}})))
            .await
            .unwrap();
        while let Some(frame) = phase_rx.recv().await {
            ws.send(text(frame)).await.unwrap();
        }
    });

    let tmp = tempfile::tempdir().unwrap();
    let token = tmp.path().join("token");
    std::fs::write(&token, "test-token").unwrap();
    let d = Daemon::start(&tmp.path().join("state"), &fabric_url, &token, &model_url);
    let send = |method: &str, params: Value| {
        phase_tx
            .send(json!({"jsonrpc":"2.0","method":method,"params":params}))
            .unwrap();
    };
    send(
        "body.appeared",
        json!({"body":"h_pip","data":{"owner":{"player":"p_adult","data_class":"adult"},
            "capabilities":{"ops":["mc.goto","mc.stop"]}}}),
    );
    send(
        "mc.state",
        json!({"body":"h_pip","seq":1,"data":{"owner":{"player":"p_adult","online":true,
            "stop_epoch":0,"presence_epoch":1,"delegation_epoch":0,
            "snapshot":{"yaw":111111}},"task":null,"pos":{"x":1,"y":77,"z":1}}}),
    );
    let deadline = Instant::now() + Duration::from_secs(10);
    while d.overview()["selected_body"].as_str() != Some("h_pip") {
        assert!(Instant::now() < deadline, "body never selected");
        std::thread::sleep(Duration::from_millis(20));
    }
    send(
        "mc.heard",
        json!({"body":"h_pip","seq":2,"at":2,"data":{"player":"p_adult","data_class":"adult",
            "text":"Pip, admire that chest","owner_snapshot":{"yaw":222222}}}),
    );
    let deadline = Instant::now() + Duration::from_secs(30);
    while prompts.lock().unwrap().is_empty() {
        assert!(
            Instant::now() < deadline,
            "planner never saw the chat: {}",
            d.overview()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    let first = prompts.lock().unwrap()[0].clone();
    assert!(first.contains("Pip, admire that chest"), "{first}");
    assert!(first.contains("222222"), "{first}");
}
