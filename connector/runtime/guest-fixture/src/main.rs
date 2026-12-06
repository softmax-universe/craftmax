use coglet_runtime::{
    RuntimeService, SurfaceBinding, SurfaceSession, TrustedExtensionCatalog, cbor, digest,
};
use serde_json::{Value, json};
use std::{
    io::{self, Read, Write},
    os::{fd::AsRawFd, unix::net::UnixStream},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
const C: &str = "coglet:1111111111111111111111111111111111111111111111111111111111111111";
const S: &str = "surface:2222222222222222222222222222222222222222222222222222222222222222";
const WASM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/guest.wasm"));
type Result<T> = std::result::Result<T, String>;
fn rec(fields: Vec<(&str, Value)>) -> Value {
    json!({"op":"record","fields":fields.into_iter().map(|(name,t)|json!({"name":name,"optional":false,"type":t})).collect::<Vec<_>>()})
}
fn lit(v: Value) -> Value {
    json!({"op":"literal","value":v})
}
fn text() -> Value {
    json!({"op":"primitive","name":"tstr"})
}
fn integer() -> Value {
    json!({"op":"range","min":-30000000,"max":30000000})
}
fn uri(op: &str) -> String {
    format!("https://softmax.com/craftmax/spec/v0.1/ops/{op}.json#/properties/args")
}
fn catalog() -> Vec<u8> {
    let pos = rec(vec![("x", integer()), ("y", integer()), ("z", integer())]);
    let changed = json!({"op":"array","min":0,"max":96,"item":rec(vec![("pos",pos.clone()),("from",text()),("to",text())])});
    let held = json!({"op":"union","items":[lit(Value::Null),rec(vec![("item",text()),("count",json!({"op":"range","min":1,"max":64}))])]});
    let mut operations = serde_json::Map::new();
    let mut schemas = serde_json::Map::new();
    let mut rules = serde_json::Map::new();
    for (op, code, args) in [
        (
            "mc.dig",
            "broken",
            rec(vec![
                ("x", lit(json!(4))),
                ("y", lit(json!(78))),
                ("z", lit(json!(0))),
                ("expectedBlock", lit(json!("minecraft:dirt"))),
            ]),
        ),
        (
            "mc.place",
            "placed",
            rec(vec![
                ("x", lit(json!(4))),
                ("y", lit(json!(78))),
                ("z", lit(json!(2))),
                ("block", lit(json!("minecraft:dirt"))),
                ("face", lit(json!("top"))),
            ]),
        ),
    ] {
        let input = uri(op);
        let output = format!("https://softmax.com/craftmax/guest-fixture/1#{op}-result");
        let input_rule = format!("{op}-args");
        let output_rule = format!("{op}-result");
        schemas.insert(input.clone(), json!(input_rule));
        schemas.insert(output.clone(), json!(output_rule));
        rules.insert(input_rule, args);
        rules.insert(
            output_rule,
            rec(vec![
                ("id", text()),
                ("source", lit(json!("adapter"))),
                (
                    "result",
                    rec(vec![
                        ("status", lit(json!("done"))),
                        ("code", lit(json!(code))),
                        ("note", text()),
                        (
                            "evidence",
                            rec(vec![("changed", changed.clone()), ("held", held.clone())]),
                        ),
                    ]),
                ),
            ]),
        );
        operations.insert(op.into(),json!({"entry":"mc.control","direction":"action","input":input,"output":output,"resources":[],"single_owner":true}));
    }
    serde_json::to_vec(&json!({"version":1,"namespace":"mc","entries":{"mc.control":[]},"schemas":schemas,"rules":rules,"operations":operations})).unwrap()
}
fn setup() -> Result<Value> {
    // Retained public ABI fixture supplies the provenance record only. No scripted guest.
    let cases: Value = serde_json::from_str(include_str!(
        "../../../../../coglet/conformance/abi/cases.json"
    ))
    .map_err(|e| e.to_string())?;
    let mut s = cases
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == "no-effects")
        .unwrap()["steps"][0]["send"]
        .clone();
    for key in ["operation", "inputs", "guest_script"] {
        s.as_object_mut().unwrap().remove(key);
    }
    s["contract_profile"] = json!("surface-0.1");
    s["manifest"]["id"] = json!(C);
    s["manifest"]["subscriptions"] = json!(["action.outcome"]);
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
fn open(wal: &Path) -> Result<Arc<Mutex<RuntimeService>>> {
    let raw = catalog();
    let cat = TrustedExtensionCatalog::from_pinned_bytes(&raw, &digest(&raw))?;
    let mut service = RuntimeService::open_with_catalog(wal, &setup()?, 128, cat)?;
    service.supervised_now()?;
    service.enable_native(
        serde_json::from_value(
            json!({"trace_id":"5".repeat(32),"seed":7,"runtime_bytes":8388608,"stack_bytes":65536}),
        )
        .unwrap(),
    )?;
    Ok(Arc::new(Mutex::new(service)))
}
fn decode(raw: &[u8]) -> Result<Value> {
    coglet_types::decode("surface-message", raw)?
        .deserialized()
        .map_err(|e| e.to_string())
}
fn sample(s: &Arc<Mutex<RuntimeService>>) -> Result<u64> {
    s.lock().map_err(|_| "poisoned")?.supervised_now()
}
fn run() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 3 {
        return Err("usage: craftmax-real-guest-fixture SOCKET NEW_WAL (stdin: {\"peer_pid\": binding_pid})".into());
    }
    let wal = Path::new(&args[2]);
    if wal.exists() {
        return Err("refusing existing fixture WAL".into());
    }
    let service = open(wal)?;
    println!(
        "{}",
        json!({"fixture":"ready","pid":std::process::id(),"uid":unsafe{libc::getuid()},"profile":"surface-0.1","wasm_sha256":digest(WASM)})
    );
    io::stdout().flush().map_err(|e| e.to_string())?;
    let mut line = String::new();
    io::stdin()
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    let start: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
    let peer_pid = start["peer_pid"]
        .as_u64()
        .filter(|p| *p > 0)
        .ok_or("explicit binding peer_pid required")?;
    let end = Instant::now() + Duration::from_secs(60);
    let mut sock = loop {
        match UnixStream::connect(&args[1]) {
            Ok(s) => break s,
            Err(e) if Instant::now() < end => {
                let _ = e;
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(e) => return Err(e.to_string()),
        }
    };
    // Authenticate the exact binding process, not just a socket path.
    #[cfg(target_os = "linux")]
    {
        let mut cred: libc::ucred = unsafe { std::mem::zeroed() };
        let mut len = std::mem::size_of_val(&cred) as libc::socklen_t;
        if unsafe {
            libc::getsockopt(
                sock.as_raw_fd(),
                libc::SOL_SOCKET,
                libc::SO_PEERCRED,
                (&mut cred as *mut libc::ucred).cast(),
                &mut len,
            )
        } != 0
            || cred.uid != unsafe { libc::getuid() }
            || cred.pid as u64 != peer_pid
        {
            return Err("binding UID/PID mismatch".into());
        }
    }
    sock.set_nonblocking(true).map_err(|e| e.to_string())?;
    let mut session = SurfaceSession::with_service(
        SurfaceBinding::new(S.into(), vec![C.into()])?,
        service.clone(),
    )?;
    let (go_tx, go_rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut line = String::new();
        let result = io::stdin()
            .read_line(&mut line)
            .map_err(|e| e.to_string())
            .and_then(|_| serde_json::from_str::<Value>(&line).map_err(|e| e.to_string()))
            .and_then(|v| {
                if v == json!({"run":true}) {
                    Ok(())
                } else {
                    Err("expected {\"run\":true}".into())
                }
            });
        let _ = go_tx.send(result);
    });
    let mut running = false;
    let mut incoming = Vec::new();
    let mut outgoing = Vec::new();
    let mut written = 0;
    let mut outcomes = Vec::new();
    let mut acts = Vec::new();
    loop {
        if Instant::now() >= end {
            return Err("fixture real-monotonic deadline exceeded".into());
        }
        let mut chunk = [0u8; 65536];
        match sock.read(&mut chunk) {
            Ok(0) => return Err("binding EOF before completion".into()),
            Ok(n) => incoming.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => (),
            Err(e) => return Err(e.to_string()),
        }
        while incoming.len() >= 4 {
            let n = u32::from_be_bytes(incoming[..4].try_into().unwrap()) as usize;
            if n == 0 || n > 1048576 {
                return Err("frame limit".into());
            }
            if incoming.len() < n + 4 {
                break;
            }
            let raw = incoming[4..n + 4].to_vec();
            let msg = decode(&raw)?;
            let rc = session.send(&raw, sample(&service)?);
            if rc == 1 {
                break;
            }
            if rc != 0 {
                return Err(format!("SurfaceSession refused {}: {rc}", msg));
            }
            if msg["type"] == "grants" {
                println!(
                    "{}",
                    json!({"fixture":"bound","epoch":msg["body"]["epoch"]})
                );
                io::stdout().flush().map_err(|e| e.to_string())?;
            }
            if msg["type"] == "event" && msg["body"]["kind"] == "action.outcome" {
                outcomes.push(msg["body"]["payload"].clone());
            }
            incoming.drain(..n + 4);
        }
        if incoming.len() > 1048580 {
            return Err("input buffer limit".into());
        }
        session.tick(sample(&service)?);
        if !running {
            match go_rx.try_recv() {
                Ok(result) => {
                    result?;
                    running = true;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => (),
                Err(_) => return Err("start gate disconnected".into()),
            }
        }
        if running {
            session.pump_dispatch(sample(&service)?)?;
        }
        if session.is_closed() {
            return Err("surface session closed".into());
        }
        if written == outgoing.len() {
            outgoing.clear();
            written = 0;
            while let Some(raw) = session.pop() {
                let msg = decode(&raw)?;
                if msg["type"] == "hello_reply" && msg["body"]["selection"]["version"] != "0.1" {
                    return Err("wire profile changed".into());
                }
                if msg["type"] == "act" {
                    acts.push(msg["body"]["action"].clone());
                }
                outgoing.extend_from_slice(&(raw.len() as u32).to_be_bytes());
                outgoing.extend(raw);
            }
        }
        if written < outgoing.len() {
            match sock.write(&outgoing[written..]) {
                Ok(0) => return Err("write EOF".into()),
                Ok(n) => written += n,
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => (),
                Err(e) => return Err(e.to_string()),
            }
        }
        if outcomes.len() == 2 {
            let records = service.lock().unwrap().records().to_vec();
            if acts.len() != 2
                || acts[0]["capability"] != "mc.dig"
                || acts[1]["capability"] != "mc.place"
                || outcomes.iter().any(|o| o["status"] != "succeeded")
                || records.len() != 3
                || records.iter().any(|r| {
                    r["status"] != "committed" || r["usage"]["compute"].as_u64().unwrap_or(0) == 0
                })
            {
                return Err(format!(
                    "guest/receipt invariant failed: {}",
                    json!({"acts":acts,"outcomes":outcomes,"records":records})
                ));
            }
            println!(
                "{}",
                json!({"fixture":"complete","profile":"surface-0.1","scope":{"scope":"workspace","coworld":null,"league":null},"acts":acts,"outcomes":outcomes,"records":records,"wal":wal})
            );
            session.disconnect();
            return Ok(());
        }
        if outcomes.iter().any(|o| o["status"] != "succeeded") {
            return Err(format!("actual action failed: {}", json!(outcomes)));
        }
        std::thread::sleep(Duration::from_millis(2));
    }
}
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
#[cfg(test)]
mod tests;
