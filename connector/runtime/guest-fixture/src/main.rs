//! Test-only runtime host: the real `coglet-runtime` and a real Wasm guest behind
//! a Surface 0.2 `SurfaceListener`, which the Minecraft body adapter dials.

use coglet_runtime::socket::SurfaceListener;
use coglet_runtime::{DurableStore, RuntimeService, SurfaceBinding, cbor, digest};
use craftmax_minecraft_body_surface::catalog;
use serde_json::{Value, json};
use std::{
    io::{self, Write},
    path::Path,
    sync::{Arc, Mutex},
    thread::JoinHandle,
    time::{Duration, Instant},
};

const C: &str = "coglet:1111111111111111111111111111111111111111111111111111111111111111";
const S: &str = "surface:2222222222222222222222222222222222222222222222222222222222222222";
const WASM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/guest.wasm"));
/// Real monotonic bound for the whole session.
const LIMIT: Duration = Duration::from_secs(60);
type Result<T> = std::result::Result<T, String>;

fn setup() -> Result<Value> {
    // Retained public ABI fixture supplies the provenance record only. No scripted guest.
    // Retained no-effects setup from Coglet 73a54076 conformance/abi/cases.json.
    let mut s: Value = serde_json::from_str(include_str!("../abi-setup.json"))
        .map_err(|e| e.to_string())?;
    for key in ["operation", "inputs", "guest_script"] {
        s.as_object_mut().unwrap().remove(key);
    }
    s["contract_profile"] = json!("surface-0.2");
    s["manifest"]["id"] = json!(C);
    s["manifest"]["subscriptions"] = json!(["action.outcome", "mc.result"]);
    s["manifest"]["required_capabilities"] = json!(["mc.dig", "mc.place"]);
    s["manifest"]["exclusive_outputs"] = json!([]);
    s["manifest"]["budgets"] = json!({"compute_mode":coglet_engine_wamr::COMPUTE_MODE,"compute":1000000,"memory_pages":4,"wall_time_us":1000000,"max_events":1,"host_bytes":1000000});
    s["initial_actions"] = json!([]);
    s["initial_timers"] = json!([{"id":"c".repeat(32),"at":0}]);
    s["initial_effect_ids"]["timers"] = json!(["c".repeat(32)]);
    s["initial_files"]["/code/bin/step.wasm"] = json!(hex::encode(WASM));
    let raw = hex::decode(
        s["initial_files"]["/code/build/provenance.cbor"]
            .as_str()
            .unwrap(),
    )
    .unwrap();
    let mut prov: Value = coglet_types::decode_profile(&raw)?
        .deserialized()
        .map_err(|e| e.to_string())?;
    prov["rewritten_sha256"] = json!(digest(WASM));
    s["initial_files"]["/code/build/provenance.cbor"] = json!(hex::encode(cbor(&prov)?));
    Ok(s)
}

/// A running runtime: the listener serves exactly one adapter session.
struct Host {
    service: Arc<Mutex<RuntimeService>>,
    serving: JoinHandle<Result<()>>,
    deadline: Instant,
}

impl Host {
    /// `peer_uid` is kernel-checked by the listener. The adapter in turn checks
    /// this process's UID and PID before it says hello.
    fn listen(socket: &Path, wal: &Path) -> Result<Self> {
        let mut service = RuntimeService::open_with_catalog(wal, &setup()?, 128, catalog()?)?;
        service.supervised_now()?;
        service.enable_native(
            serde_json::from_value(
                json!({"trace_id":"5".repeat(32),"seed":7,"runtime_bytes":8388608,"stack_bytes":65536}),
            )
            .map_err(|e| e.to_string())?,
        )?;
        let service = Arc::new(Mutex::new(service));
        let listener = SurfaceListener::bind(
            socket,
            // SAFETY: geteuid has no preconditions.
            unsafe { libc::geteuid() },
            SurfaceBinding::new(S.into(), vec![C.into()])?,
        )?
        .with_service(service.clone())?;
        Ok(Self {
            service,
            serving: std::thread::spawn(move || listener.serve_one()),
            deadline: Instant::now() + LIMIT,
        })
    }

    /// Wait until the guest has consumed both receipts (`mc.result` and
    /// `action.outcome`) of every action it emitted.
    fn settled(&self) -> Result<()> {
        loop {
            {
                let service = self.service.lock().map_err(|_| "runtime poisoned")?;
                let records = service.records();
                let actions: usize = records
                    .iter()
                    .map(|r| r["actions"].as_array().map_or(0, Vec::len))
                    .sum();
                let receipts = records
                    .iter()
                    .filter(|r| r["events"][0]["kind"] == "runtime.inbox")
                    .count();
                if actions > 0 && receipts == 2 * actions {
                    return Ok(());
                }
                if Instant::now() >= self.deadline || self.serving.is_finished() {
                    return Err(format!(
                        "session ended before the guest settled: {}",
                        json!(records.iter().map(|r| json!({"ev": r["events"].as_array().map(|e| e.iter().map(|e| e["kind"].clone()).collect::<Vec<_>>()), "a": r["actions"].as_array().map(Vec::len), "s": r["status"], "inbox": r["input_files"]["/data/inbox.jsonl"].as_str().map(|h| String::from_utf8_lossy(&hex::decode(h).unwrap()).into_owned())})).collect::<Vec<_>>())
                    ));
                }
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// Wait for the adapter to disconnect, then report the durable evidence.
    fn finish(self, wal: &Path) -> Result<Value> {
        while !self.serving.is_finished() {
            if Instant::now() >= self.deadline {
                return Err("adapter did not disconnect".into());
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        self.serving.join().map_err(|_| "listener panicked")??;
        let records = self
            .service
            .lock()
            .map_err(|_| "runtime poisoned")?
            .records()
            .to_vec();
        drop(self.service);
        let store = DurableStore::open(wal)?;
        let state = store.state().ok_or("empty runtime WAL")?;
        let results: Vec<&Value> = state["private_events"]
            .as_object()
            .into_iter()
            .flat_map(|events| events.values())
            .filter(|e| e["event"]["kind"] == "mc.result")
            .map(|e| &e["event"]["payload"])
            .collect();
        let actions: Vec<Value> = records
            .iter()
            .flat_map(|r| r["actions"].as_array().into_iter().flatten())
            .map(|action| {
                let id = action["id"].as_str().unwrap_or_default();
                json!({"id": id, "capability": action["capability"],
                    "outcome": state["dispatches"][id]["outcome"],
                    "result": results.iter().find(|r| r["id"] == id)})
            })
            .collect();
        Ok(json!({"actions": actions, "records": records}))
    }
}

/// Dig then place, both succeeded, every guest step committed and measured.
fn verify(evidence: &Value) -> Result<()> {
    let actions = evidence["actions"].as_array().ok_or("no actions")?;
    let records = evidence["records"].as_array().ok_or("no records")?;
    if actions.len() != 2
        || actions[0]["capability"] != "mc.dig"
        || actions[1]["capability"] != "mc.place"
        || actions.iter().any(|a| {
            a["outcome"]["status"] != "succeeded" || a["result"]["status"] != "done"
        })
        || records.len() != 5
        || records.iter().any(|r| {
            r["status"] != "committed" || r["usage"]["compute"].as_u64().unwrap_or(0) == 0
        })
    {
        return Err(format!("guest/receipt invariant failed: {evidence}"));
    }
    Ok(())
}

fn say(line: &Value) -> Result<()> {
    println!("{line}");
    io::stdout().flush().map_err(|e| e.to_string())
}

fn run() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 3 {
        return Err("usage: craftmax-real-guest-fixture SOCKET NEW_WAL".into());
    }
    let wal = Path::new(&args[2]);
    if wal.exists() {
        return Err("refusing existing fixture WAL".into());
    }
    let host = Host::listen(Path::new(&args[1]), wal)?;
    // SAFETY: getuid has no preconditions.
    let uid = unsafe { libc::getuid() };
    say(
        &json!({"fixture":"ready","pid":std::process::id(),"uid":uid,"profile":"surface-0.2","wasm_sha256":digest(WASM)}),
    )?;
    host.settled()?;
    // The supervisor now stops the adapter.
    say(&json!({"fixture":"settled"}))?;
    let evidence = host.finish(wal)?;
    verify(&evidence)?;
    say(
        &json!({"fixture":"complete","profile":"surface-0.2","actions":evidence["actions"],"records":evidence["records"],"wal":wal}),
    )
}

fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}

#[cfg(test)]
mod tests;
