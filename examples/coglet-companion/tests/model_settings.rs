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
            "CRAFTMAX_SLOW_MODEL",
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
            url: format!("http://{}/api/settings", ready["listen"].as_str().unwrap()),
            client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()
                .unwrap(),
        }
    }
    fn get(&self) -> Value {
        let response = self.client.get(&self.url).send().unwrap();
        assert_eq!(response.status(), 200);
        let text = response.text().unwrap();
        assert!(!text.contains(SECRET));
        serde_json::from_str(&text).unwrap()
    }
    fn post(&self, patch: Value, status: u16) -> Value {
        let response = self.client.post(&self.url).json(&patch).send().unwrap();
        assert_eq!(response.status(), status);
        let text = response.text().unwrap();
        assert!(!text.contains(SECRET));
        serde_json::from_str(&text).unwrap()
    }
}
#[test]
fn defaults_authorization_body_limits_and_no_provider_errors() {
    let temp = tempfile::tempdir().unwrap();
    let d = Daemon::open(&temp.path().join("deck"), &[]);
    let settings = d.get();
    assert_eq!(settings["ok"], true);
    assert_eq!(settings["active"], settings["defaults"]);
    assert_eq!(
        settings["defaults"],
        json!({"planner_model":"", "realtime_stt_model":"gpt-4o-transcribe", "wav_stt_model":"whisper-1"})
    );
    assert_eq!(
        settings["overrides"],
        json!({"planner_model":null,"realtime_stt_model":null,"wav_stt_model":null})
    );
    for key in [
        "custom_endpoint",
        "openai_configured",
        "openrouter_configured",
        "has_any_key",
        "realtime_stt_configured",
        "wav_stt_configured",
    ] {
        assert_eq!(settings["providers"][key], false, "{key}");
    }
    for (_, presets) in settings["presets"].as_object().unwrap() {
        for preset in presets.as_array().unwrap() {
            assert_eq!(preset["available"], false);
        }
    }
    for method in [reqwest::Method::GET, reqwest::Method::POST] {
        let response = d
            .client
            .request(method, &d.url)
            .header("Origin", "https://foreign.invalid")
            .body("not JSON")
            .send()
            .unwrap();
        assert_eq!(response.status(), 403);
    }
    assert_eq!(
        d.client
            .post(&d.url)
            .header("Host", "foreign.invalid")
            .body("not JSON")
            .send()
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        d.client
            .post(&d.url)
            .body(" ".repeat(8193))
            .send()
            .unwrap()
            .status(),
        413
    );
    let malformed = d.client.post(&d.url).body("{").send().unwrap();
    assert_eq!(malformed.status(), 400);
    assert_eq!(malformed.json::<Value>().unwrap()["ok"], false);
    for patch in [
        json!({"planner_model":"gpt-5.4"}),
        json!({"realtime_stt_model":"gpt-4o-transcribe"}),
        json!({"wav_stt_model":"whisper-1"}),
    ] {
        assert_eq!(d.post(patch, 400)["ok"], false);
    }
    assert_eq!(d.post(json!({}), 200), settings);
}
#[test]
fn partial_patches_reset_restart_and_private_atomic_file() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("deck");
    let env = [
        ("OPENAI_API_KEY", SECRET),
        ("CRAFTMAX_MODEL", "gpt-5.4-mini"),
    ];
    let d = Daemon::open(&root, &env);
    assert_eq!(d.get()["defaults"]["planner_model"], "gpt-5.4-mini");
    let first = d.post(json!({"planner_model":"gpt-5.4"}), 200);
    assert_eq!(first["active"]["planner_model"], "gpt-5.4");
    let second = d.post(json!({"wav_stt_model":"gpt-4o-mini-transcribe", "realtime_stt_model":"gpt-4o-mini-transcribe"}), 200);
    assert_eq!(second["active"]["planner_model"], "gpt-5.4");
    assert_eq!(second["defaults"], first["defaults"]);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(root.join("model-settings.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    assert!(
        !std::fs::read_to_string(root.join("model-settings.json"))
            .unwrap()
            .contains(SECRET)
    );
    assert!(!std::fs::read_dir(&root).unwrap().any(|entry| {
        entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")
    }));
    drop(d);
    let d = Daemon::open(&root, &env);
    assert_eq!(d.get(), second);
    let reset = d.post(
        json!({"planner_model":null,"wav_stt_model":"", "realtime_stt_model":" \t "}),
        200,
    );
    assert_eq!(reset["active"], reset["defaults"]);
    assert_eq!(
        reset["overrides"],
        json!({"planner_model":null,"wav_stt_model":null,"realtime_stt_model":null})
    );
    drop(d);
    assert_eq!(Daemon::open(&root, &env).get(), reset);
}
#[test]
fn validation_and_provider_routing() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("deck");
    let d = Daemon::open(&root, &[("OPENAI_API_KEY", SECRET)]);
    let before = d.get();
    for patch in [
        json!({"planner_model":"has spaces"}),
        json!({"planner_model":"💡"}),
        json!({"planner_model":"a".repeat(129)}),
        json!({"planner_model":" bad"}),
        json!({"planner_model":"a?key=x"}),
        json!({"planner_model":12}),
        json!([]),
        json!({"unknown":"x"}),
        json!({"wav_stt_model":"gpt-5.4"}),
        json!({"realtime_stt_model":"whisper-1"}),
        json!({"planner_model":"openai/gpt-6.2-sol"}),
        json!({"planner_model":"gpt-5.4", "wav_stt_model":"invalid"}),
    ] {
        assert_eq!(d.post(patch, 400)["ok"], false);
        assert_eq!(d.get(), before);
    }
    assert_eq!(
        d.post(json!({"planner_model":"custom.Model_v1:dev-test-1"}), 200)["active"]["planner_model"],
        "custom.Model_v1:dev-test-1"
    );
    drop(d);
    std::fs::remove_file(root.join("model-settings.json")).unwrap();
    let d = Daemon::open(&root, &[("OPENROUTER_API_KEY", SECRET)]);
    let settings = d.get();
    assert_eq!(settings["defaults"]["planner_model"], "openai/gpt-6.2-sol");
    assert_eq!(settings["providers"]["openai_configured"], false);
    let planner_presets = settings["presets"]["planner_model"].as_array().unwrap();
    let avail = |id: &str| {
        planner_presets
            .iter()
            .find(|p| p["id"] == id)
            .unwrap_or_else(|| panic!("missing preset {id}"))["available"]
            .as_bool()
            .unwrap()
    };
    assert_eq!(avail("gpt-6.3-astra"), false);
    assert_eq!(avail("gpt-5.4"), false);
    assert_eq!(avail("openai/gpt-6.3-astra"), true);
    assert_eq!(avail("openai/gpt-6.2-sol"), true);
    d.post(json!({"planner_model":"openai/gpt-6.3-astra"}), 200);
    d.post(json!({"planner_model":"anthropic/claude-sonnet-5.5"}), 200);
    d.post(json!({"planner_model":"custom.Model_v1:dev/test-1"}), 200);
    d.post(json!({"planner_model":"gpt-5.4"}), 400);
    drop(d);
    std::fs::remove_file(root.join("model-settings.json")).unwrap();
    let d = Daemon::open(
        &root,
        &[
            ("OPENROUTER_API_KEY", SECRET),
            ("CRAFTMAX_SLOW_MODEL", "openai/gpt-6.3-astra"),
        ],
    );
    assert_eq!(d.get()["defaults"]["planner_model"], "openai/gpt-6.3-astra");
    drop(d);
    let d = Daemon::open(&root, &[("OPENAI_API_KEY", SECRET)]);
    let settings = d.get();
    assert_eq!(settings["defaults"]["planner_model"], "gpt-5.4");
    let planner_presets = settings["presets"]["planner_model"].as_array().unwrap();
    assert_eq!(
        planner_presets
            .iter()
            .find(|p| p["id"] == "gpt-6.3-astra")
            .unwrap()["available"],
        true
    );
    assert_eq!(
        planner_presets
            .iter()
            .find(|p| p["id"] == "openai/gpt-6.3-astra")
            .unwrap()["available"],
        false
    );
    d.post(json!({"planner_model":"gpt-6.3-astra"}), 200);
    drop(d);
    let d = Daemon::open(
        &root,
        &[
            (
                "CRAFTMAX_MODEL_URL",
                "http://127.0.0.1:1/v1/chat/completions",
            ),
            ("OPENROUTER_API_KEY", SECRET),
        ],
    );
    let settings = d.get();
    assert_eq!(settings["providers"]["custom_endpoint"], true);
    assert_eq!(settings["providers"]["realtime_stt_configured"], false);
    d.post(json!({"planner_model":"gpt-5.4"}), 200);
    d.post(json!({"realtime_stt_model":"gpt-4o-transcribe"}), 400);
    d.post(json!({"wav_stt_model":"whisper-1"}), 400);
}
#[test]
fn corrupt_and_invalid_persistence_falls_back_and_write_failure_keeps_memory() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("deck");
    drop(Daemon::open(&root, &[]));
    for bytes in [
        "{",
        "null",
        "{\"unknown\":true}",
        "{\"realtime_stt_model\":\"bad\"}",
    ] {
        std::fs::write(root.join("model-settings.json"), bytes).unwrap();
        let d = Daemon::open(&root, &[("OPENAI_API_KEY", SECRET)]);
        let before = d.get();
        assert_eq!(before["active"], before["defaults"]);
        drop(d);
    }
    std::fs::remove_file(root.join("model-settings.json")).unwrap();
    std::fs::create_dir(root.join("model-settings.json")).unwrap();
    let d = Daemon::open(&root, &[("OPENAI_API_KEY", SECRET)]);
    let before = d.get();
    d.post(json!({"planner_model":"gpt-5.4"}), 400);
    assert_eq!(d.get(), before);
}
