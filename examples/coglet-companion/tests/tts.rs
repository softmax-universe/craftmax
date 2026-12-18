//! Real-daemon settings contract; each child has an isolated environment and deck.
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Child, Command, Stdio},
    time::Duration,
};
const BIN: &str = env!("CARGO_BIN_EXE_craftmax-coglet-companion");
const SECRET: &str = "settings-test-secret-never-return-this";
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
    fn open(root: &Path, env: &[(&str, &str)]) -> Self {
        if !root.exists() {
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
        }
        let mut command = Command::new(BIN);
        command.arg("--daemon").arg(root).arg("127.0.0.1:0");
        for name in [
            "VOICE_TTS_ENDPOINT",
            "VOICE_TTS_MODEL",
            "VOICE_TTS_VOICE",
            "VOICE_TTS_SPEED",
            "CRAFTMAX_MODEL",
            "LLM_MODEL",
            "OPENAI_MODEL",
            "CRAFTMAX_MODEL_KEY",
            "CRAFTMAX_MODEL_URL",
            "OPENAI_BASE_URL",
            "OPENAI_API_KEY",
            "OPENROUTER_API_KEY",
            "VOICE_STT_WS_URL",
            "VOICE_STT_REALTIME_MODEL",
            "CRAFTMAX_FABRIC_URL",
            "ADAPTER_TOKEN_FILE",
            "RCON_PORT",
            "RCON_PASSWORD",
            "MC_HOST",
        ] {
            command.env_remove(name);
        }
        command
            .envs(env.iter().copied())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        let mut child = command.spawn().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut line = String::new();
            BufReader::new(stdout).read_line(&mut line).unwrap();
            let _ = tx.send(line);
        });
        let ready: Value = serde_json::from_str(
            &rx.recv_timeout(Duration::from_secs(120))
                .expect("startup deadline"),
        )
        .unwrap();
        assert_eq!(ready["state"], "ready");
        Self {
            child,
            url: format!("http://{}/api/voice/tts", ready["listen"].as_str().unwrap()),
            client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .unwrap(),
        }
    }
}

#[test]
fn validation_lookup_and_provider_isolation() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("deck");
    let d = Daemon::open(
        &root,
        &[
            (
                "CRAFTMAX_MODEL_URL",
                "http://127.0.0.1:1/v1/chat/completions",
            ),
            ("CRAFTMAX_MODEL_KEY", SECRET),
        ],
    );
    let post = |v: Value| d.client.post(&d.url).json(&v).send().unwrap();
    for v in [
        json!({}),
        json!({"text":" "}),
        json!({"text":"a","id":"x"}),
        json!({"text":"a","format":"wav"}),
        json!({"text":"a","extra":true}),
        json!({"id":""}),
        json!({"id":"x".repeat(129)}),
        json!({"text":"é".repeat(2049)}),
    ] {
        assert_eq!(post(v).status(), 400);
    }
    assert_eq!(
        d.client.post(&d.url).body("{}").send().unwrap().status(),
        415
    );
    assert_eq!(
        d.client
            .post(&d.url)
            .header("Origin", "https://foreign.invalid")
            .body("broken")
            .send()
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        d.client
            .post(&d.url)
            .header("Host", "foreign.invalid")
            .body("broken")
            .send()
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        d.client
            .post(&d.url)
            .body(" ".repeat(32769))
            .send()
            .unwrap()
            .status(),
        413
    );
    assert_eq!(
        d.client
            .post(&d.url)
            .header("content-type", "application/json")
            .body("{")
            .send()
            .unwrap()
            .status(),
        400
    );
    assert_eq!(post(json!({"id":"missing"})).status(), 404);
    let db = rusqlite::Connection::open(root.join("inspection.sqlite")).unwrap();
    for (id, role, text) in [
        ("owner", "owner", "private"),
        ("speech", "cogent", "hello"),
        ("empty", "cogent", " "),
    ] {
        db.execute(
            "INSERT INTO chat(id,role,text) VALUES (?1,?2,?3)",
            [id, role, text],
        )
        .unwrap();
    }
    assert_eq!(post(json!({"id":"owner"})).status(), 404);
    assert_eq!(post(json!({"id":"empty"})).status(), 400);
    // A custom planner key is never sent to the default OpenAI speech endpoint.
    for v in [json!({"text":"hello"}), json!({"id":"speech"})] {
        let r = post(v);
        assert_eq!(r.status(), 503);
        assert!(!r.text().unwrap().contains(SECRET));
    }
}

#[test]
fn strict_provider_urls() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("deck");
    for url in [
        "http://localhost/speech",
        "http://192.0.2.1/speech",
        "https://user:pass@example.test/speech",
        "https://example.test/?key=x",
        "https://example.test/#fragment",
        "file:///speech",
    ] {
        let d = Daemon::open(
            &root,
            &[("VOICE_TTS_ENDPOINT", url), ("CRAFTMAX_MODEL_KEY", SECRET)],
        );
        assert_eq!(
            d.client
                .post(&d.url)
                .json(&json!({"text":"hello"}))
                .send()
                .unwrap()
                .status(),
            503,
            "{url}"
        );
    }
}

#[test]
fn streams_before_eof_aligned_and_aborts_truncation_and_overflow() {
    use axum::{
        body::{Body, Bytes},
        response::IntoResponse,
    };
    use std::io::Read;
    use std::sync::{Arc, Mutex};
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let listener = runtime
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let endpoint = format!("http://{}/speech", listener.local_addr().unwrap());
    let (tx, rx) = std::sync::mpsc::channel();
    let tx = Arc::new(Mutex::new(tx));
    runtime.spawn(async move {
        let app = axum::Router::new().route(
            "/speech",
            axum::routing::post(
                move |headers: axum::http::HeaderMap, axum::Json(request): axum::Json<Value>| {
                    let tx = tx.clone();
                    async move {
                        assert_eq!(headers["authorization"], format!("Bearer {SECRET}"));
                        assert_eq!(request["model"], "fixture-tts");
                        assert_eq!(request["voice"], "fixture-voice");
                        assert_eq!(request["response_format"], "pcm");
                        assert_eq!(request["speed"], 2.0);
                        let mode = request["input"].as_str().unwrap().to_string();
                        if mode == "status" {
                            return axum::http::StatusCode::TOO_MANY_REQUESTS.into_response();
                        }
                        if mode == "empty" {
                            return Body::empty().into_response();
                        }
                        if mode == "short" {
                            return Body::from(vec![1u8]).into_response();
                        }
                        if mode == "stall" {
                            std::future::pending::<()>().await;
                        }
                        let (sender, receiver) =
                            tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(8);
                        sender.send(Ok(Bytes::from_static(&[1]))).await.unwrap();
                        sender.send(Ok(Bytes::from_static(&[2, 3]))).await.unwrap();
                        tx.lock().unwrap().send(sender).unwrap();
                        Body::from_stream(tokio_stream::wrappers::ReceiverStream::new(receiver))
                            .into_response()
                    }
                },
            ),
        );
        axum::serve(listener, app).await.unwrap();
    });
    let temp = tempfile::tempdir().unwrap();
    let d = Daemon::open(
        &temp.path().join("deck"),
        &[
            ("VOICE_TTS_ENDPOINT", &endpoint),
            ("CRAFTMAX_MODEL_KEY", SECRET),
            ("VOICE_TTS_MODEL", "fixture-tts"),
            ("VOICE_TTS_VOICE", "fixture-voice"),
            ("VOICE_TTS_SPEED", "9"),
        ],
    );
    for mode in ["status", "empty", "short", "stall"] {
        let start = std::time::Instant::now();
        assert_eq!(
            d.client
                .post(&d.url)
                .json(&json!({"text":mode}))
                .send()
                .unwrap()
                .status(),
            502
        );
        assert!(start.elapsed() < Duration::from_secs(12));
    }
    for mode in ["good", "odd", "error", "overflow"] {
        let mut response = d
            .client
            .post(&d.url)
            .json(&json!({"text":mode}))
            .send()
            .unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(
            response.headers()["content-type"],
            "audio/pcm;rate=24000;channels=1;format=s16le"
        );
        assert_eq!(response.headers()["cache-control"], "no-store");
        let sender = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        let mut first = [0; 2];
        response.read_exact(&mut first).unwrap();
        assert_eq!(first, [1, 2]);
        match mode {
            "good" => runtime
                .block_on(sender.send(Ok(Bytes::from_static(&[4, 5, 6]))))
                .unwrap(),
            "overflow" => runtime
                .block_on(sender.send(Ok(Bytes::from(vec![0; 2_000_000]))))
                .unwrap(),
            "error" => runtime
                .block_on(sender.send(Err(std::io::Error::other("private provider detail"))))
                .unwrap(),
            _ => (),
        }
        drop(sender);
        let mut rest = Vec::new();
        let result = response.read_to_end(&mut rest);
        if mode == "good" {
            result.unwrap();
            assert_eq!(rest, [3, 4, 5, 6]);
        } else {
            assert!(result.is_err(), "{mode} must abort, not clean EOF");
        }
    }
}
