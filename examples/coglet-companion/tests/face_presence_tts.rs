//! Real-daemon contract for `/api/presence`, `/api/presence/probe` and the fallback `/api/voice/tts`.
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::Path,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-coglet-companion");
const PCM: [u8; 8] = [1, 0, 2, 0, 3, 0, 4, 0];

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
    fn start(root: &Path, env: &[(&str, &str)]) -> Self {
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
        let mut cmd = Command::new(BIN);
        cmd.args(["--daemon"]).arg(root).arg("127.0.0.1:0");
        for name in [
            "CRAFTMAX_FABRIC_URL",
            "ADAPTER_TOKEN_FILE",
            "CRAFTMAX_MODEL_URL",
            "CRAFTMAX_MODEL",
            "CRAFTMAX_MODEL_KEY",
            "OPENAI_BASE_URL",
            "OPENAI_MODEL",
            "LLM_MODEL",
            "OPENAI_API_KEY",
            "OPENROUTER_API_KEY",
            "RCON_PORT",
            "RCON_PASSWORD",
            "MC_HOST",
            "VOICE_TTS_ENDPOINT",
            "SOFTMAX_DEVICE_ID",
            "SOFTMAX_FACE_BIND",
            "SOFTMAX_FACE_KEY_PATH",
        ] {
            cmd.env_remove(name);
        }
        for (k, v) in env {
            cmd.env(k, v);
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::inherit());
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
        Self {
            child,
            url: format!("http://{}", ready["listen"].as_str().unwrap()),
            client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .unwrap(),
        }
    }
    fn post(&self, path: &str, body: &Value) -> reqwest::blocking::Response {
        self.client
            .post(format!("{}{path}", self.url))
            .json(body)
            .send()
            .unwrap()
    }
}

/// Loopback fake of the OpenAI speech endpoint; records each `Authorization` header.
fn fake_tts() -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/v1/audio/speech", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let (mut auth, mut length) = (String::new(), 0usize);
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                let lower = line.to_ascii_lowercase();
                if let Some(v) = lower.strip_prefix("content-length:") {
                    length = v.trim().parse().unwrap_or(0);
                }
                if lower.starts_with("authorization:") {
                    auth = line["authorization:".len()..].trim().to_string();
                }
            }
            let mut body = vec![0; length];
            let _ = reader.read_exact(&mut body);
            log.lock().unwrap().push(auth);
            let head = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: audio/pcm\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                PCM.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(&PCM);
        }
    });
    (url, seen)
}

#[test]
fn absent_presence_auth_validation_and_unconfigured_tts() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"), &[]);

    let presence: Value = d
        .client
        .get(format!("{}/api/presence", d.url))
        .send()
        .unwrap()
        .json()
        .unwrap();
    assert_eq!(presence["face_present"], false);

    let cross = d
        .client
        .get(format!("{}/api/presence", d.url))
        .header("sec-fetch-site", "cross-site")
        .send()
        .unwrap();
    assert_eq!(cross.status(), 403);
    let foreign = d
        .client
        .get(format!("{}/api/presence", d.url))
        .header("origin", "http://evil.example")
        .send()
        .unwrap();
    assert_eq!(foreign.status(), 403);

    assert_eq!(
        d.post("/api/presence/probe", &json!({"text": "   "}))
            .status(),
        400
    );
    assert_eq!(
        d.post("/api/presence/probe", &json!({"text": "hi", "extra": 1}))
            .status(),
        422
    );
    assert_eq!(
        d.post("/api/presence/probe", &json!({"text": "hi"}))
            .status(),
        409
    );

    assert_eq!(
        d.post("/api/voice/tts", &json!({"text": "hello"})).status(),
        503
    );
    assert_eq!(
        d.post("/api/voice/tts", &json!({"id": "missing"})).status(),
        404
    );
    assert_eq!(d.post("/api/voice/tts", &json!({})).status(), 400);
}

#[test]
fn fallback_tts_streams_pcm_from_fake_upstream() {
    let (endpoint, seen) = fake_tts();
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(
        &tmp.path().join("state"),
        &[
            ("VOICE_TTS_ENDPOINT", &endpoint),
            ("CRAFTMAX_MODEL_KEY", "model-key-fixture"),
        ],
    );
    let response = d.post("/api/voice/tts", &json!({"text": "hello"}));
    assert_eq!(response.status(), 200);
    assert_eq!(
        response.headers()["content-type"],
        "audio/pcm;rate=24000;channels=1;format=s16le"
    );
    assert_eq!(response.headers()["cache-control"], "no-store");
    assert_eq!(response.bytes().unwrap().as_ref(), PCM);
    assert_eq!(
        seen.lock().unwrap().as_slice(),
        ["Bearer model-key-fixture"]
    );
    assert_eq!(
        d.post("/api/voice/tts", &json!({"id": "nope"})).status(),
        404
    );
}

#[test]
fn custom_model_endpoint_never_leaks_model_key_to_default_tts() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(
        &tmp.path().join("state"),
        &[
            ("CRAFTMAX_MODEL_URL", "http://127.0.0.1:9/v1"),
            ("CRAFTMAX_MODEL_KEY", "model-key-fixture"),
        ],
    );
    // Only the custom-endpoint key exists, so the default OpenAI TTS target stays unconfigured.
    assert_eq!(
        d.post("/api/voice/tts", &json!({"text": "hello"})).status(),
        503
    );
}
