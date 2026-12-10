//! Bounded trusted-local upstream guest execution. No inferred cross-guest routing.
use super::*;
use coglet_runtime::{NativeEngine, cbor, digest};

const USER: &str = "hub:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const WORLD: &str = "surface:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FAST: &str = "coglet:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SLOW: &str = "coglet:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const PLANNER: &str = "hub:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const NAMES: [&str; 4] = ["fast", "slow", "face", "memory"];
fn setup(name: &str) -> Result<(Value, Vec<u8>)> {
    let (bytes, raw_manifest): (&[u8], &str) = match name {
        "fast" => (include_bytes!("../.build/fast-loop.wasm"), include_str!("../.source/coglet/coglets/fast-loop/manifest.json")),
        "slow" => (include_bytes!("../.build/fast-loop-work.wasm"), include_str!("../.source/coglet/coglets/fast-loop-work/manifest.json")),
        "face" => (include_bytes!("../.build/face.wasm"), include_str!("../.source/coglet/coglets/face/manifest.json")),
        "memory" => (include_bytes!("../.build/memory.wasm"), include_str!("../.source/coglet/coglets/memory/manifest.json")),
        _ => return Err("unknown guest".into()),
    };
    let code = normalize::canonicalize(bytes)?;
    let mut manifest: Value = serde_json::from_str(raw_manifest).map_err(|e| e.to_string())?;
    // Bounded local execution envelope, not a publication/promotion claim.
    manifest["budgets"] = json!({"compute_mode":coglet_engine_wamr::COMPUTE_MODE,"compute":2_000_000_000u64,"memory_pages":256,"host_bytes":16_000_000,"wall_time_us":60_000_000,"max_events":1});
    if name == "slow" {
        manifest["required_capabilities"] = json!(["intent.complete","llm.complete","slow.start","slow.step","slow.resume","slow.cancel","intent.report","memory.query","memory.write"]);
    }
    let provenance = json!({"version":"0.1","source_commit":REVISION,"recipe_sha256":digest(b"pinned upstream guest cargo locked wasm32-wasip1"),"policy_sha256":digest(b"trusted-local bounded execution; no external dispatch"),"original_sha256":digest(bytes),"rewritten_sha256":digest(&code),"transform_sha256":digest(include_bytes!("normalize.rs"))});
    let mut files = BTreeMap::from([
        ("/code/bin/step.wasm".to_string(), hex::encode(&code)),
        ("/code/build/provenance.cbor".into(), hex::encode(cbor(&provenance)?)),
    ]);
    let mut put = |path: &str, value: Value| -> Result<()> {
        files.insert(path.into(), hex::encode(serde_json::to_vec(&value).map_err(|e| e.to_string())?));
        Ok(())
    };
    if name == "slow" {
        put("/code/slow-loop.json", json!({"coglet":SLOW,"fast":FAST,"planner":USER,"window_steps":3,"window_us":30_000_000}))?;
        put("/code/fast-loop/work.json", json!({"catalog_sha256":"7deaacd8a9e63758a25a1a4c8ff47ec994ea104b826d734bd4419e9c12bbe346","router_source":WORLD,"owner":FAST,"executor":SLOW,"llm_sender":PLANNER,"route":"disabled-local"}))?;
    }
    if name == "memory" { files.insert("/code/memory/seed.json".into(), hex::encode(br#"{"version":1,"records":[]}"#)); }
    let setup = json!({"manifest":manifest,"initial_files":files,"initial_effect_ids":{"actions":[],"timers":[],"llm_requests":[]},"initial_inbox_wakes":[],"initial_timers":[],"initial_llm_requests":[],"initial_actions":[],"inputs":{"trace_id":"0123456789abcdef0123456789abcdef"}});
    Ok((setup, code))
}
fn step(root: &Path, name: &str, event: Value, fresh: bool) -> Result<Value> {
    let (setup, code) = setup(name)?;
    let path = root.join(format!("{name}.wal"));
    if !fresh && !path.is_file() { return Err("guest WAL missing; no implicit initialization".into()); }
    let mut runtime = RuntimeService::open(&path, &setup, 4)?;
    let mut engine = NativeEngine::new(code, &setup["manifest"]["budgets"], 32 * 1024 * 1024, 65536)?;
    let now = event["logical_time"].as_u64().ok_or("logical_time required")?;
    let trace = if name == "memory" && fresh {
        let id = "00000000000000000000000000000001";
        let event = json!({"source":USER,"kind":"memory.command","seq":1,"logical_time":0,"correlation_id":id,"payload":{"version":1,"command":{"op":"query","text":"bootstrap","limit":1}}});
        let inbox = format!("{}\n", serde_json::to_string(&json!({"index":0,"id":id,"sender":USER,"event":event})).map_err(|e| e.to_string())?);
        runtime.seal_boundary(&json!("0123456789abcdef0123456789abcdef"), 0, &[json!({"actor":PLANNER,"audit_id":id,"ticket":null,"method":"hub.inbox","target":setup["manifest"]["id"],"path":"/data/inbox.jsonl","before":null,"after":hex::encode(inbox)})])?;
        runtime.start_segment(&json!("11111111111111111111111111111111"))?;
        "11111111111111111111111111111111"
    } else {
        runtime.enqueue(event)?;
        "0123456789abcdef0123456789abcdef"
    };
    let context = json!({"trace_id":trace,"logical_time":now,"seed":7,"budgets":setup["manifest"]["budgets"],"grants":setup["manifest"]["required_capabilities"],"boundary":[]});
    let result = runtime.run_next(&context, &mut engine)?.ok_or("guest step absent")?;
    if result["journal"]["status"] != "committed" { return Err(format!("{name} guest did not commit: {}", result["journal"]["failure"])); }
    let journal = &result["journal"];
    Ok(json!({"guest":name,"revision":REVISION,"committed":{"journal":{"status":journal["status"],"record_hash":journal["record_hash"],"actions":journal["actions"],"timers":journal["timers"],"llm_requests":journal["llm_requests"],"usage":journal["usage"]}}}))
}
pub fn initialize(root: &Path) -> Result<()> {
    let root = root.join("guests");
    std::fs::create_dir(&root).map_err(|e| e.to_string())?;
    for name in NAMES {
        step(&root, name, json!({"source":WORLD,"kind":"world.observation","seq":0,"logical_time":0,"payload":{},"correlation_id":"00000000000000000000000000000000"}), true)?;
    }
    Ok(())
}
pub fn event(root: &Path, name: &str, event: Value) -> Result<Value> {
    if name != "fast" { return Err("normalized FSF ingress is only defined by upstream Fast; no invented Slow/Face/Memory translation".into()); }
    let kind = event["kind"].as_str().ok_or("event kind required")?;
    if !matches!(kind, "user.request" | "world.observation" | "world.surprise") { return Err("only normalized FSF events accepted".into()); }
    let expected = if kind == "user.request" { USER } else { WORLD };
    if event["source"] != expected { return Err("event source differs from pinned upstream binding".into()); }
    step(&root.join("guests"), name, event, false)
}
