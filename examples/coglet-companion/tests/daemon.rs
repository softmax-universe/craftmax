//! Black-box tests launch one real native daemon, not a replacement engine.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn minecraft_hub_registration_presence_turn_and_reconnect() {
    use coglet_hub::{
        app_presence::socket::{DomainSocket, read, write},
        operator::socket::StateLock,
    };
    use std::os::unix::fs::PermissionsExt;
    let root = tempfile::Builder::new()
        .prefix("hub-")
        .tempdir_in("/tmp")
        .unwrap();
    std::fs::set_permissions(root.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let lock = StateLock::acquire(root.path()).unwrap();
    let socket_path = root.path().join("domains.sock");
    let socket = DomainSocket::bind(root.path(), &lock).await.unwrap();
    let state_root = tempfile::tempdir().unwrap();
    let state = state_root.path().join("companion");
    let d = tokio::task::spawn_blocking(move || {
        let init = Command::new(BIN)
            .args(["--init", "--approve-bootstrap"])
            .arg(&state)
            .output()
            .unwrap();
        assert!(
            init.status.success(),
            "{}",
            String::from_utf8_lossy(&init.stderr)
        );
        Daemon::open_hub(&state, None, Some(&socket_path))
    })
    .await
    .unwrap();
    async fn accept(socket: &DomainSocket) -> tokio::net::UnixStream {
        let mut stream = tokio::time::timeout(Duration::from_secs(20), socket.accept())
            .await
            .unwrap()
            .unwrap();
        let register = read(&mut stream).await.unwrap();
        assert_eq!(register["kind"], "register");
        assert_eq!(register["domain"], "minecraft");
        assert_eq!(register["subscribe_presence"], true);
        assert_eq!(register["catalog"], json!([]));
        assert!(
            register["device"]
                .as_str()
                .unwrap()
                .parse::<iroh::EndpointId>()
                .is_ok()
        );
        for app in [
            "com.mojang.minecraft",
            "pomme-client",
            "java:minecraft-client",
        ] {
            assert!(
                register["match_rules"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|r| r["app_bundle_id"] == app)
            );
        }
        write(
            &mut stream,
            &json!({"kind":"registered","domain":"minecraft"}),
        )
        .await
        .unwrap();
        stream
    }
    let mut stream = accept(&socket).await;
    write(&mut stream, &json!({"kind":"presence","face_present":true,"active_app":"minecraft","present":[],"limit":2,"revision":1})).await.unwrap();
    let url = d.url.clone();
    tokio::task::spawn_blocking(move || {
        let client = reqwest::blocking::Client::new();
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        loop {
            let p: Value = client
                .get(format!("{url}/api/presence"))
                .send()
                .unwrap()
                .json()
                .unwrap();
            if p.to_string().contains("minecraft")
                && p.to_string().contains("\"face_present\":true")
            {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "Hub presence not projected: {p}"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
    })
    .await
    .unwrap();
    let d = tokio::task::spawn_blocking(move || {
        assert_eq!(
            d.post(json!({"op":"pause","turn":"11111111111111111111111111111111"}))["ok"],
            true
        );
        d
    })
    .await
    .unwrap();
    write(&mut stream, &json!({"id":"request-1","kind":"conversation_turn","turn_id":"hub-paused-turn","text":"Hello Pip","source":"voice"})).await.unwrap();
    let frame = tokio::time::timeout(Duration::from_secs(10), read(&mut stream))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(frame["id"], "request-1");
    assert_eq!(frame["kind"], "error");
    assert_eq!(frame["code"], "ConversationError");
    drop(stream);
    drop(socket);
    let socket = DomainSocket::bind(root.path(), &lock).await.unwrap();
    drop(accept(&socket).await);
    tokio::task::spawn_blocking(move || drop(d)).await.unwrap();
}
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
        Self::open_hub(root, fabric, None)
    }
    fn open_hub(
        root: &std::path::Path,
        fabric: Option<(&str, &std::path::Path)>,
        hub: Option<&std::path::Path>,
    ) -> Self {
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
            .env_remove("COGLET_HUB_DOMAINS_SOCK")
            .env_remove("SOFTMAX_DEVICE_ID")
            .env_remove("SOFTMAX_FACE_BIND")
            .env_remove("SOFTMAX_FACE_KEY_PATH")
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        if let Some((url, file)) = fabric {
            cmd.env("CRAFTMAX_FABRIC_URL", url)
                .env("ADAPTER_TOKEN_FILE", file);
        }
        if let Some(socket) = hub {
            cmd.env("COGLET_HUB_DOMAINS_SOCK", socket);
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
fn concierge_speech_uses_pinned_egress_before_http_and_stream_delivery() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    let response = d
        .client
        .get(format!("{}/api/stream", d.url))
        .send()
        .unwrap();
    let mut stream = BufReader::new(response);
    let mut first = String::new();
    stream.read_line(&mut first).unwrap();
    assert!(first.contains("snapshot"));
    for (index, (text, expected)) in [
        ("/op attacker", None),
        ("  /kill @a", None),
        // Concierge's prose validator is stricter than the shared Face sink:
        // it refuses slash-bearing decisions before they become speech.
        ("hello\n/op attacker", None),
        ("/msg David hello", None),
        ("hello", Some("hello")),
    ]
    .into_iter()
    .enumerate()
    {
        let turn = format!("{:032x}", index + 1);
        let target = format!("h_pip:{index}");
        let start = d.post(json!({"op":"flight","command":{
            "op":"concierge","turn":turn,"target":target,"context":{"intent":"hello"}}}));
        assert_eq!(start["ok"], true, "{start}");
        let request = &start["result"]["requests"][0]["id"];
        let reply = d.post(json!({"op":"flight","command":{
            "op":"concierge_reply","turn":turn,"target":target,"request":request,
            "decision":{"face_reply":{"kind":"answer","text":text}}}}));
        assert_eq!(reply["ok"], true, "{reply}");
        let speech: Vec<_> = reply["result"]["actions"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|a| a["capability"] == "face.say")
            .collect();
        match expected {
            None => assert!(speech.is_empty(), "{reply}"),
            Some(safe) => {
                assert_eq!(speech.len(), 1, "{reply}");
                assert_eq!(speech[0]["args"]["text"], safe);
            }
        }
        // The same sanitized result, not the router's raw effect list, is
        // published to every subscriber (including the daemon-only UI).
        loop {
            let mut line = String::new();
            assert!(stream.read_line(&mut line).unwrap() > 0);
            if let Some(data) = line.strip_prefix("data: ") {
                let frame: Value = serde_json::from_str(data).unwrap();
                if frame["type"] == "event" && frame["data"] == reply["result"] {
                    break;
                }
            }
        }
        d.post(json!({"op":"flight","command":{
            "op":"concierge_close","turn":turn,"target":target}}));
    }
}
#[test]
fn capture_start_fences_voice_without_pausing_product_or_sibling_turn() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    let turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let other = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let first = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":turn,"target":"h_pip:1","busy":true,
        "context":{"intent":"hello"}}}));
    assert_eq!(first["ok"], true, "{first}");
    let request = first["result"]["requests"][0]["id"].as_str().unwrap();
    let sibling = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":other,"target":"h_dot:1",
        "context":{"intent":"hello"}}}));
    assert_eq!(sibling["ok"], true, "{sibling}");
    assert_eq!(
        d.post(json!({"op":"voice_capture","turn":"invalid"}))["ok"],
        false
    );
    let captured = d.post(json!({"op":"voice_capture","turn":turn}));
    assert_eq!(captured["ok"], true, "{captured}");
    assert_eq!(captured["result"]["voice"].as_array().unwrap().len(), 1);
    let health: Value = d
        .client
        .get(format!("{}/health", d.url))
        .send()
        .unwrap()
        .json()
        .unwrap();
    assert_eq!(
        health["result"]["paused"], false,
        "capture must not pause the body"
    );
    assert_eq!(
        d.post(json!({"op":"flight","command":{
        "op":"concierge_reply","turn":turn,"target":"h_pip:1","request":request,
        "decision":{"face_reply":{"kind":"answer","text":"late"}}}}))["ok"],
        false
    );
    let repeated = d.post(json!({"op":"voice_capture","turn":turn}));
    assert_eq!(repeated["result"]["voice"], json!([]));
    let request = sibling["result"]["requests"][0]["id"].as_str().unwrap();
    let answer = d.post(json!({"op":"flight","command":{
        "op":"concierge_reply","turn":other,"target":"h_dot:1","request":request,
        "decision":{"face_reply":{"kind":"answer","text":"hello"}}}}));
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(answer["result"]["actions"].as_array().unwrap().len(), 1);
}
#[test]
fn resident_hedge_uses_host_deadline_without_caller_timer() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    let response = d
        .client
        .get(format!("{}/api/stream", d.url))
        .send()
        .unwrap();
    let mut stream = BufReader::new(response);
    let mut first = String::new();
    stream.read_line(&mut first).unwrap();
    assert!(first.contains("snapshot"));
    let started = std::time::Instant::now();
    let reply = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "context":{"intent":"hello"}}}));
    assert_eq!(reply["ok"], true, "{reply}");
    let original = reply["result"]["requests"][0]["id"].as_str().unwrap();
    let mut requests = Vec::new();
    // HTTP's bounded read timeout prevents a missing timer from hanging forever.
    loop {
        let mut line = String::new();
        assert!(stream.read_line(&mut line).unwrap() > 0);
        if let Some(data) = line.strip_prefix("data: ") {
            if let Ok(frame) = serde_json::from_str::<Value>(data) {
                for r in frame["data"]["requests"].as_array().into_iter().flatten() {
                    requests.push(r["id"].as_str().unwrap().to_owned());
                }
            }
        }
        if requests.len() >= 2 {
            break;
        }
        assert!(started.elapsed() < Duration::from_secs(15));
    }
    assert_eq!(requests.len(), 2);
    assert_eq!(requests[0], original);
    assert_ne!(requests[1], original);
    assert!(started.elapsed() >= Duration::from_millis(1400));
    assert!(started.elapsed() < Duration::from_secs(15));
    assert_eq!(
        d.post(json!({"op":"flight","command":{
        "op":"concierge_barge_in","turn":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}))["ok"],
        true
    );
    assert_eq!(
        d.post(json!({"op":"flight","command":{
        "op":"concierge_reply","turn":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "request":requests[1],"decision":{"face_reply":{"kind":"answer","text":"late"}}}}))["ok"],
        false
    );
}
#[test]
fn physical_stop_fences_matching_concierge_reply() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), None);
    let turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let first = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":turn,"context":{"intent":"hello"}}}));
    assert_eq!(first["ok"], true, "{first}");
    let request = &first["result"]["requests"][0]["id"];
    // Native product cancellation may have no active product turn. Regardless
    // of its result, matching concierge generation must be fenced first.
    d.post(json!({"op":"stop","turn":turn}));
    let late = d.post(json!({"op":"flight","command":{
        "op":"concierge_reply","turn":turn,"request":request,
        "decision":{"face_reply":{"kind":"answer","text":"late"}}}}));
    assert_eq!(late["ok"], false, "{late}");
    assert_eq!(late["error"], "concierge absent");
}
#[test]
fn restart_does_not_replay_or_accept_a_pre_restart_concierge_reply() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("state");
    let d = Daemon::start(&root, None);
    let old_turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let first = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":old_turn,"context":{"intent":"hello"}}}));
    assert_eq!(first["ok"], true, "{first}");
    let old_request = first["result"]["requests"][0]["id"].clone();
    // Terminate the actual process with its hedge still pending, then reopen
    // the retained native WAL. Process-local Flight state must not authorize
    // stale replies or silently replay the interrupted inference request.
    drop(d);
    let d = Daemon::open(&root, None);
    let late = d.post(json!({"op":"flight","command":{
        "op":"concierge_reply","turn":old_turn,"request":old_request,
        "decision":{"face_reply":{"kind":"answer","text":"stale"}}}}));
    assert_eq!(late["ok"], false, "{late}");
    assert_eq!(late["error"], "concierge absent");
    let fresh = d.post(json!({"op":"flight","command":{
        "op":"concierge","turn":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "context":{"intent":"fresh hello"}}}));
    assert_eq!(fresh["ok"], true, "{fresh}");
    assert_eq!(fresh["result"]["requests"].as_array().unwrap().len(), 1);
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
        include_str!("../src/daemon/face.rs"),
        include_str!("../src/daemon/pcm.rs"),
        include_str!("../src/daemon/settings.rs"),
        include_str!("../src/rcon.rs"),
        include_str!("../src/fabric.rs"),
        include_str!("../src/guest_engine.rs"),
        include_str!("../src/product_loop.rs"),
        include_str!("../src/product_loop/approach.rs"),
        include_str!("../src/product_loop/follow.rs"),
        include_str!("../src/product_loop/level.rs"),
        include_str!("../src/product_loop/orbit.rs"),
        include_str!("../src/product_loop/program.rs"),
        include_str!("../src/product_loop/survey.rs"),
        include_str!("../src/telemetry.rs"),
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
    // User row + terminal unavailable reply; no synthetic admission placeholder.
    wait_settled(2);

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
    wait_settled(4);

    let _ = phase_tx.send(Value::Null);
    rt.block_on(task).unwrap();
}
