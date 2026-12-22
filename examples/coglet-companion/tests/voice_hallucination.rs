//! Loopback-only acceptance tests against the real daemon and mission admission.
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-coglet-companion");
const ARTIFACT: &str = "Please see the complete disclaimer at https://sites.google.com";

struct Fixture {
    child: Child,
    url: String,
    client: reqwest::blocking::Client,
    uploads: Arc<AtomicUsize>,
    plans: Arc<AtomicUsize>,
    transcript: Arc<Mutex<String>>,
    _root: tempfile::TempDir,
    _runtime: tokio::runtime::Runtime,
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Fixture {
    fn start() -> Self {
        Self::start_with_ws(None)
    }
    fn start_with_ws(ws_url: Option<&str>) -> Self {
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let uploads = Arc::new(AtomicUsize::new(0));
        let plans = Arc::new(AtomicUsize::new(0));
        let transcript = Arc::new(Mutex::new(ARTIFACT.to_owned()));
        let model = runtime
            .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
            .unwrap();
        let model_url = format!("http://{}/v1/chat/completions", model.local_addr().unwrap());
        let (count, calls, text) = (uploads.clone(), plans.clone(), transcript.clone());
        runtime.spawn(async move {
            let app = axum::Router::new()
                .route(
                    "/v1/audio/transcriptions",
                    axum::routing::post(move |_: axum::body::Bytes| {
                        let count = count.clone();
                        let text = text.clone();
                        async move {
                            count.fetch_add(1, Ordering::SeqCst);
                            axum::Json(json!({"text":text.lock().unwrap().clone()}))
                        }
                    }),
                )
                .route(
                    "/v1/chat/completions",
                    axum::routing::post(move || {
                        let calls = calls.clone();
                        async move {
                            calls.fetch_add(1, Ordering::SeqCst);
                            // Hold the Actor's plan in flight throughout the rejection assertions.
                            std::future::pending::<axum::Json<Value>>().await
                        }
                    }),
                );
            axum::serve(model, app).await.unwrap();
        });
        let adapter = runtime
            .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
            .unwrap();
        let fabric_url = format!("ws://{}", adapter.local_addr().unwrap());
        runtime.spawn(async move {
            let (tcp, _) = adapter.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            while let Some(Ok(frame)) = ws.next().await {
                let Ok(text) = frame.to_text() else { continue };
                let v: Value = serde_json::from_str(text).unwrap();
                let result = if v["method"] == "hello" {
                    json!({"session":"s1","bodies":[{"body":"h_pip"}]})
                } else {
                    json!({"status":"done","evidence":{}})
                };
                ws.send(tokio_tungstenite::tungstenite::Message::Text(
                    json!({"jsonrpc":"2.0","id":v["id"],"result":result}).to_string().into()
                )).await.unwrap();
                if v["method"] == "hello" {
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc":"2.0","method":"mc.state","params":{"body":"h_pip","data":{
                            "hp":20,"owner":{"player":"p1","online":true},"capabilities":{"ops":["mc.goto"]}
                        }}
                    }).to_string().into())).await.unwrap();
                }
            }
        });
        let root = tempfile::tempdir().unwrap();
        let state = root.path().join("state");
        let token = root.path().join("token");
        std::fs::write(&token, "fixture-token").unwrap();
        assert!(
            Command::new(BIN)
                .args(["--init", "--approve-bootstrap"])
                .arg(&state)
                .status()
                .unwrap()
                .success()
        );
        let mut command = Command::new(BIN);
        for name in [
            "OPENAI_API_KEY",
            "OPENAI_BASE_URL",
            "OPENAI_MODEL",
            "LLM_MODEL",
            "OPENROUTER_API_KEY",
            "VOICE_STT_WS_URL",
            "RCON_PORT",
            "RCON_PASSWORD",
            "MC_HOST",
        ] {
            command.env_remove(name);
        }
        let mut child = {
            if let Some(url) = ws_url {
                command.env("VOICE_STT_WS_URL", url);
            }
            command
                .args(["--daemon"])
                .arg(&state)
                .arg("127.0.0.1:0")
                .env("CRAFTMAX_FABRIC_URL", fabric_url)
                .env("ADAPTER_TOKEN_FILE", token)
                .env("CRAFTMAX_MODEL_URL", model_url)
                .env("CRAFTMAX_MODEL", "offline-fixture")
                .env("CRAFTMAX_MODEL_KEY", "fixture-key")
                .stdout(Stdio::piped())
                .stderr(Stdio::inherit())
                .spawn()
                .unwrap()
        };
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut line = String::new();
            BufReader::new(stdout).read_line(&mut line).unwrap();
            let _ = tx.send(line);
        });
        let ready: Value =
            serde_json::from_str(&rx.recv_timeout(Duration::from_secs(120)).unwrap()).unwrap();
        let fixture = Self {
            child,
            url: format!("http://{}", ready["listen"].as_str().unwrap()),
            client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .unwrap(),
            uploads,
            plans,
            transcript,
            _root: root,
            _runtime: runtime,
        };
        fixture.until(|| fixture.get("/api/overview")["status"]["connected"] == true);
        assert!(
            fixture
                .client
                .post(format!("{}/api/helper", fixture.url))
                .json(&json!({"body":"h_pip"}))
                .send()
                .unwrap()
                .status()
                .is_success()
        );
        fixture.until(|| fixture.get("/api/overview")["state"]["data"]["owner"]["online"] == true);
        fixture
    }
    fn get(&self, path: &str) -> Value {
        self.client
            .get(format!("{}{path}", self.url))
            .send()
            .unwrap()
            .json()
            .unwrap()
    }
    fn until(&self, mut predicate: impl FnMut() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(15);
        while !predicate() {
            assert!(Instant::now() < deadline, "fixture readiness deadline");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    fn pcm(&self, sample: i16, turn: usize) -> Vec<Value> {
        // Alternating signs catch signed-sample and mean-vs-RMS mistakes.
        let bytes: Vec<u8> = (0..2400)
            .flat_map(|i| (if i % 2 == 0 { sample } else { -sample }).to_le_bytes())
            .collect();
        let body = format!(
            "{}\n{}\n",
            json!({"type":"pcm","audio":STANDARD.encode(bytes)}),
            json!({"type":"commit"})
        );
        let response = self
            .client
            .post(format!("{}/api/voice/pcm", self.url))
            .header("content-type", "application/x-ndjson")
            .header("x-craftmax-voice-turn", format!("{turn:032x}"))
            .body(body)
            .send()
            .unwrap();
        assert!(
            response.status().is_success(),
            "PCM status {}: {}",
            response.status(),
            response.text().unwrap()
        );
        response
            .text()
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}

#[test]
fn silent_and_low_rms_pcm_skip_whisper_but_threshold_audio_reaches_it() {
    let f = Fixture::start();
    for (i, amplitude) in [0, 116, 179].into_iter().enumerate() {
        let frames = f.pcm(amplitude, i + 1);
        assert_eq!(
            frames.last().unwrap(),
            &json!({"type":"error","ok":false,"accepted":false,"error":"No speech detected"})
        );
        assert_eq!(f.uploads.load(Ordering::SeqCst), 0);
    }
    // Exactly 180 is not silence, and the returned artifact must still be rejected.
    let frames = f.pcm(180, 4);
    assert_eq!(f.uploads.load(Ordering::SeqCst), 1);
    assert_eq!(
        frames.last().unwrap()["error"],
        "Ignored non-speech transcription artifact"
    );
    assert_eq!(frames.last().unwrap()["accepted"], false);
}

#[test]
fn whisper_artifacts_return_422_without_steering_or_cancelling_active_mission() {
    let f = Fixture::start();
    let mission = "11111111111111111111111111111111";
    let response: Value = f
        .client
        .post(format!("{}/api/chat", f.url))
        .json(&json!({"correlation_id":mission,"text":"Build a small house"}))
        .send()
        .unwrap()
        .json()
        .unwrap();
    assert_eq!(response["ok"], true, "{response}");
    f.until(|| {
        f.plans.load(Ordering::SeqCst) > 0 && f.get("/api/overview")["status"]["busy"] == true
    });
    let before_trace = f.get("/api/trace");
    let before_chat = f.get("/api/overview")["chat"].clone();
    for (i, text) in [
        ARTIFACT,
        "HTTP://example.org",
        "HTTPS://example.org",
        "PLEASE SEE THE COMPLETE DISCLAIMER",
        "Thank You For Watching",
        "Thanks for watching!",
        "Subscribe to our channel",
        "Subtitles by someone",
        "Translated by someone",
        "AMARA.ORG",
    ]
    .into_iter()
    .enumerate()
    {
        *f.transcript.lock().unwrap() = text.into();
        // Direct WAV is intentionally not energy-gated: even this silent WAV reaches the provider.
        let mut wav = b"RIFF".to_vec();
        wav.extend_from_slice(&4836u32.to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        wav.extend_from_slice(&24000u32.to_le_bytes());
        wav.extend_from_slice(&48000u32.to_le_bytes());
        wav.extend_from_slice(b"\x02\0\x10\0data");
        wav.extend_from_slice(&4800u32.to_le_bytes());
        wav.resize(4844, 0);
        let response = f
            .client
            .post(format!("{}/api/voice/stt", f.url))
            .header("content-type", "audio/wav")
            .header("x-craftmax-voice-turn", format!("{:032x}", i + 10))
            .body(wav)
            .send()
            .unwrap();
        assert_eq!(response.status().as_u16(), 422, "{text}");
        let body: Value = response.json().unwrap();
        assert_eq!(body["error"], "Ignored non-speech transcription artifact");
        assert_eq!(body["accepted"], false);
        assert_eq!(
            f.get("/api/trace"),
            before_trace,
            "artifact dispatched a mission event"
        );
        let overview = f.get("/api/overview");
        assert_eq!(overview["chat"], before_chat);
        assert_eq!(overview["status"]["busy"], true);
        assert_eq!(f.plans.load(Ordering::SeqCst), 1);
    }
    assert_eq!(f.uploads.load(Ordering::SeqCst), 10);
}

#[test]
fn realtime_ws_hallucination_on_low_rms_pcm_is_rejected_without_commit_or_plan() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let commits = Arc::new(AtomicUsize::new(0));
    let commits_srv = commits.clone();
    let ws_listener = rt
        .block_on(tokio::net::TcpListener::bind("127.0.0.1:0"))
        .unwrap();
    let ws_url = format!("ws://{}", ws_listener.local_addr().unwrap());
    rt.spawn(async move {
        while let Ok((tcp, _)) = ws_listener.accept().await {
            let commits_conn = commits_srv.clone();
            tokio::spawn(async move {
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                while let Some(Ok(frame)) = ws.next().await {
                    let Ok(text) = frame.to_text() else { continue };
                    let v: Value = serde_json::from_str(text).unwrap();
                    if v["type"] == "session.update" {
                        let _ = ws.send(tokio_tungstenite::tungstenite::Message::Text(
                            json!({"type":"session.updated"}).to_string().into(),
                        )).await;
                    } else if v["type"] == "input_audio_buffer.append" {
                        let _ = ws.send(tokio_tungstenite::tungstenite::Message::Text(
                            json!({"type":"conversation.item.input_audio_transcription.delta","item_id":"i1","delta":"Algeria"}).to_string().into(),
                        )).await;
                    } else if v["type"] == "input_audio_buffer.commit" {
                        commits_conn.fetch_add(1, Ordering::SeqCst);
                        let _ = ws.send(tokio_tungstenite::tungstenite::Message::Text(
                            json!({"type":"input_audio_buffer.committed","item_id":"i1"}).to_string().into(),
                        )).await;
                        let _ = ws.send(tokio_tungstenite::tungstenite::Message::Text(
                            json!({"type":"conversation.item.input_audio_transcription.completed","item_id":"i1","transcript":"Algeria"}).to_string().into(),
                        )).await;
                    }
                }
            });
        }
    });
    let f = Fixture::start_with_ws(Some(&ws_url));
    let frames = f.pcm(100, 99);
    assert_eq!(
        frames.last().unwrap(),
        &json!({"type":"error","ok":false,"accepted":false,"error":"No speech detected"})
    );
    assert_eq!(commits.load(Ordering::SeqCst), 0);
    assert_eq!(f.uploads.load(Ordering::SeqCst), 0);
    assert_eq!(f.plans.load(Ordering::SeqCst), 0);
}
