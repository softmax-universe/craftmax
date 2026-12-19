//! Black-box: three distinct parameterized episodes crystallize into a habit and a
//! fourth, unseen instance executes through `HabitRun` with zero planner calls.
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
    fn start(root: &std::path::Path) -> Self {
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
        cmd.args(["--daemon"])
            .arg(root)
            .arg("127.0.0.1:0")
            .env_remove("CRAFTMAX_FABRIC_URL")
            .env_remove("ADAPTER_TOKEN_FILE")
            .env_remove("CRAFTMAX_MODEL_URL")
            .env_remove("CRAFTMAX_MODEL")
            .env_remove("CRAFTMAX_MODEL_KEY")
            .env_remove("OPENAI_BASE_URL")
            .env_remove("OPENAI_API_KEY")
            .env_remove("OPENROUTER_API_KEY")
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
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
                .timeout(Duration::from_secs(90))
                .build()
                .unwrap(),
        }
    }
    fn habit(&self, v: Value) -> Value {
        let r: Value = self
            .client
            .post(format!("{}/api/habit", self.url))
            .json(&v)
            .send()
            .unwrap()
            .json()
            .unwrap();
        assert_eq!(r["ok"], true, "{r}");
        r["result"].clone()
    }
    fn get(&self, path: &str) -> Value {
        self.client
            .get(format!("{}{path}", self.url))
            .send()
            .unwrap()
            .json()
            .unwrap()
    }
}

fn predicates() -> Value {
    json!([{"pointer":"/ready","equals":{"source":"literal","value":true}}])
}
fn episode(i: usize, site: &str) -> Value {
    json!({
        "id": format!("episode-{i}"), "fast_abstained": true,
        "request": {"kind":"inspect","params":{"site":site}},
        "initial_state": {"ready":true,"at":"home","sampled":"none"},
        "actions": [
            {"invocation":{"primitive":"mc.query","args":{"target":site}},
             "expected":{"predicate":"Equals","pointer":"/at","value":site},
             "after":{"ready":true,"at":site,"sampled":"none"}},
            {"invocation":{"primitive":"mc.state","args":{"target":site,"count":2}},
             "expected":{"predicate":"Equals","pointer":"/sampled","value":site},
             "after":{"ready":true,"at":site,"sampled":site}}
        ]
    })
}

#[test]
fn three_distinct_episodes_crystallize_and_execute_without_llm_calls() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"));

    // Before crystallization the request abstains: one slow-planner (LLM) call.
    let home = json!({"ready":true,"at":"home","sampled":"none"});
    let request = json!({"kind":"inspect","params":{"site":"west"}});
    let cold = d.habit(json!({"op":"decide","request":request,"state":home}));
    assert_eq!(cold["decision"], "slow_planner", "{cold}");
    assert_eq!(cold["llm_calls_avoided"], 0);

    // Episodes 1-2 only collect; the third distinct one crystallizes.
    for (i, site) in ["north", "south"].iter().enumerate() {
        let r = d.habit(json!({"op":"record","skill_name":"inspection-habit",
            "state_predicates":predicates(),"episode":episode(i, site)}));
        assert_eq!(r["crystallized"], false, "{r}");
    }
    let r = d.habit(json!({"op":"record","skill_name":"inspection-habit",
        "state_predicates":predicates(),"episode":episode(2, "east")}));
    assert_eq!(r["crystallized"], true, "{r}");

    // A new parameter instance executes stepwise through HabitRun.
    let first = d.habit(json!({"op":"decide","request":request,"state":home}));
    assert_eq!(first["decision"], "act", "{first}");
    assert_eq!(first["habit_hit"], true);
    assert_eq!(first["action"]["primitive"], "mc.query");
    assert_eq!(first["action"]["args"]["target"], "west");
    let run_id = first["run_id"].as_str().unwrap();

    let second = d.habit(json!({"op":"observe","run_id":run_id,
        "observed":{"ready":true,"at":"west","sampled":"none"}}));
    assert_eq!(second["decision"], "act", "{second}");
    assert_eq!(second["habit_hit"], false);
    assert_eq!(second["action"]["primitive"], "mc.state");
    assert_eq!(second["action"]["args"]["target"], "west");
    assert_eq!(second["action"]["args"]["count"], 2);

    let done = d.habit(json!({"op":"observe","run_id":run_id,
        "observed":{"ready":true,"at":"west","sampled":"west"}}));
    assert_eq!(done["decision"], "fulfilled", "{done}");

    // A different instance still hits without any further LLM call.
    let again = d.habit(json!({"op":"decide",
        "request":{"kind":"inspect","params":{"site":"nether"}},"state":home}));
    assert_eq!(again["decision"], "act", "{again}");
    assert_eq!(again["action"]["args"]["target"], "nether");

    for body in [d.get("/api/overview"), d.get("/api/trace")] {
        let h = &body["habits"];
        assert_eq!(h["habit_hit"], 2, "{h}");
        assert_eq!(h["steps_executed"], 3, "{h}");
        assert_eq!(h["llm_calls_avoided"], 3, "{h}");
        assert_eq!(h["slow_planner_calls"], 1, "{h}");
    }
    let trace = d.get("/api/trace");
    let habit_entries = trace["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["kind"] == "habit")
        .count();
    assert_eq!(habit_entries, 8);
}

#[test]
fn unsafe_primitive_never_crystallizes() {
    let tmp = tempfile::tempdir().unwrap();
    let d = Daemon::start(&tmp.path().join("state"));
    let mut last = Value::Null;
    for (i, site) in ["a", "b", "c"].iter().enumerate() {
        let mut ep = episode(i, site);
        ep["actions"][0]["invocation"]["primitive"] = json!("mc.stop");
        last = d.habit(json!({"op":"record","skill_name":"stop-habit",
            "state_predicates":predicates(),"episode":ep}));
    }
    assert_eq!(last["crystallized"], false, "{last}");
    assert_eq!(d.get("/api/overview")["habits"]["crystallized"], json!([]));
}
