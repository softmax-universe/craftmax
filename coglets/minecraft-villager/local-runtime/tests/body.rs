//! Real executable, Wasm packaging and fresh signed WorkRouter processes. The
//! actuator receipts below are explicitly synthetic, not evidence of Paper.
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::Duration,
};
struct Body {
    child: Child,
    input: ChildStdin,
    lines: Receiver<Value>,
    state: PathBuf,
}
impl Body {
    fn open(args: &[&str]) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_serve-body"))
            .args(args)
            .env_clear()
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .unwrap();
        let input = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (tx, lines) = mpsc::sync_channel(4);
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = Vec::new();
                let n = reader
                    .by_ref()
                    .take(32769)
                    .read_until(b'\n', &mut line)
                    .unwrap();
                if n == 0 || n > 32768 {
                    break;
                }
                let v = serde_json::from_slice(&line).unwrap();
                if tx.send(v).is_err() {
                    break;
                }
            }
        });
        Self {
            child,
            input,
            lines,
            state: PathBuf::from(args[7]),
        }
    }
    fn receive(&self) -> Value {
        self.lines
            .recv_timeout(Duration::from_secs(90))
            .expect("bounded body response")
    }
    fn send(&mut self, v: Value) -> Value {
        serde_json::to_writer(&mut self.input, &v).unwrap();
        self.input.write_all(b"\n").unwrap();
        self.input.flush().unwrap();
        self.receive()
    }
    fn shutdown(&mut self) {
        assert_eq!(self.send(json!({"op":"shutdown"}))["stopped"], true);
        // A terminal receipt must follow native teardown, not merely the guest
        // event. Keep the separate bounded, successful OS-exit proof below.
        let wal = fs::File::open(self.state.join("guest/runtime.wal")).unwrap();
        wal.try_lock()
            .expect("shutdown acknowledged before guest WAL release");
        for seat in ["origin", "executor"] {
            assert!(
                !self.state.join(format!("work/{seat}.db-wal")).exists(),
                "shutdown acknowledged before {seat} SQLite teardown"
            );
        }
        for _ in 0..200 {
            if let Some(status) = self.child.try_wait().unwrap() {
                assert!(status.success());
                return;
            }
            thread::sleep(Duration::from_millis(10));
        }
        panic!("body did not exit after shutdown");
    }
}
impl Drop for Body {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
fn receipt(a: &Value) -> Value {
    let mut v: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_owned(), a[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    v["status"] = json!("succeeded");
    v["summary"] = json!("synthetic executable test receipt");
    v
}
/// The guest Wasm built by check.py (package-local target dir) or by the workspace CI
/// (`CRAFTMAX_VILLAGER_WASM`, workspace-root target dir).
fn guest_wasm() -> std::path::PathBuf {
    std::env::var_os("CRAFTMAX_VILLAGER_WASM")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            Path::new("../target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm").to_path_buf()
        })
}
#[test]
fn five_owned_processes_release_only_native_assigned_work_and_shutdown() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path();
    let wasm = guest_wasm().canonicalize().unwrap();
    let source = base.join("source.snapshot");
    let recipe = base.join("recipe");
    let policy = base.join("policy");
    fs::write(&source, include_bytes!("../../src/lib.rs")).unwrap();
    fs::write(
        &recipe,
        b"cargo build --offline --locked --release --target wasm32-wasip1",
    )
    .unwrap();
    fs::write(&policy, b"finite local executable integration test; ABI1.0").unwrap();
    let mut bodies = vec![];
    let mut principals = std::collections::BTreeSet::new();
    for name in ["tavi", "mira", "ada", "cora", "oren"] {
        let persona = Path::new(&format!("../personas/{name}.json"))
            .canonicalize()
            .unwrap();
        let state = base.join(name);
        let body = format!("h_{name}");
        let mut child = Body::open(&[
            wasm.to_str().unwrap(),
            persona.to_str().unwrap(),
            &body,
            "demo-paper",
            source.to_str().unwrap(),
            recipe.to_str().unwrap(),
            policy.to_str().unwrap(),
            state.to_str().unwrap(),
            "recorded-offline",
        ]);
        let ready = child.receive();
        assert_eq!(ready["ready"], true);
        assert_eq!(ready["config"]["alias"], format!("coglet:{name}"));
        assert!(principals.insert(ready["config"]["coglet"].as_str().unwrap().to_owned()));
        assert!(principals.insert(ready["config"]["executor"].as_str().unwrap().to_owned()));
        let obs = |sequence| json!({"sequence":sequence,"active":true,"nearby":null,"said":null,"click":null});
        let first = child.send(json!({"op":"tick","observation":obs(0),"answer":null}));
        assert!(first.get("actions").is_none());
        let request = &first["llm_requests"][0];
        assert!(request["id"].is_string());
        let next=child.send(json!({"op":"tick","observation":obs(1),"answer":{"request":request["id"],"output":{"landmark":1,"line":null}}}));
        let assignments = next["assigned"].as_array().unwrap();
        assert!(!assignments.is_empty());
        for assigned in assignments {
            assert_eq!(assigned["body"], body);
            assert_eq!(assigned["owner"], ready["config"]["coglet"]);
            assert_eq!(assigned["executor"], ready["config"]["executor"]);
            assert_eq!(assigned["catalog"], craftmax_minecraft_surface::PIN.trim());
            let complete = child.send(json!({"op":"complete","report":receipt(assigned)}));
            assert_eq!(complete["completed"], assigned["request"]);
        }
        bodies.push(child);
    }
    assert_eq!(bodies.len(), 5);
    assert_eq!(principals.len(), 10);
    for child in &mut bodies {
        child.shutdown();
    }
}
