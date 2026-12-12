//! Bounded trusted-local upstream guest execution. No inferred cross-guest routing.
use super::*;
use coglet_runtime::{NativeEngine, cbor, digest};

pub(super) const USER: &str =
    "hub:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const WORLD: &str = "surface:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FAST: &str = "coglet:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SLOW: &str = "coglet:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const PLANNER: &str = "hub:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const NAMES: [&str; 5] = ["fast", "slow", "face", "memory", "product"];
pub(super) fn setup(name: &str) -> Result<(Value, Vec<u8>)> {
    let (bytes, raw_manifest): (&[u8], &str) = match name {
        "product" => (
            include_bytes!("../.build/minecraft-product.wasm"),
            include_str!("../../../coglets/minecraft-product/manifest.json"),
        ),
        "fast" => (
            include_bytes!("../.build/fast-loop.wasm"),
            include_str!("../.source/coglet/coglets/fast-loop/manifest.json"),
        ),
        "slow" => (
            include_bytes!("../.build/fast-loop-work.wasm"),
            include_str!("../.source/coglet/coglets/fast-loop-work/manifest.json"),
        ),
        "face" => (
            include_bytes!("../.build/face.wasm"),
            include_str!("../.source/coglet/coglets/face/manifest.json"),
        ),
        "memory" => (
            include_bytes!("../.build/memory.wasm"),
            include_str!("../.source/coglet/coglets/memory/manifest.json"),
        ),
        _ => return Err("unknown guest".into()),
    };
    let code = normalize::canonicalize(bytes)?;
    let mut manifest: Value = serde_json::from_str(raw_manifest).map_err(|e| e.to_string())?;
    // Retain the pinned guests' budgets; host integration grants no cap increase.
    if name == "slow" {
        manifest["subscriptions"] = json!([
            "slow.intent",
            "slow.control",
            "slow.serving",
            "runtime.timer",
            "runtime.inbox"
        ]);
        manifest["required_capabilities"] = json!([
            "intent.complete",
            "llm.complete",
            "slow.start",
            "slow.step",
            "slow.resume",
            "slow.cancel",
            "intent.report",
            "memory.query",
            "memory.write"
        ]);
    }
    let source_tree = if name == "product" {
        include_str!("../.build/product-source-tree.txt").trim()
    } else {
        include_str!("../.build/source-tree.txt").trim()
    };
    let recipe: &[u8] = if name == "product" {
        b"CraftMax product; pinned upstream library; locked wasm32-wasip1 release opt-level=z lto=true codegen-units=1"
    } else {
        b"pinned upstream guest cargo locked wasm32-wasip1 release opt-level=z lto=true codegen-units=1"
    };
    let provenance = json!({"version":"2.0","source_tree":source_tree,"recipe_sha256":digest(recipe),"policy_sha256":digest(b"trusted-local bounded execution; no external dispatch"),"original_sha256":digest(bytes),"rewritten_sha256":digest(&code),"transform_sha256":digest(include_bytes!("normalize.rs"))});
    let mut files = BTreeMap::from([
        ("/code/bin/step.wasm".to_string(), hex::encode(&code)),
        (
            "/code/build/provenance.cbor".into(),
            hex::encode(cbor(&provenance)?),
        ),
    ]);
    let mut put = |path: &str, value: Value| -> Result<()> {
        files.insert(
            path.into(),
            hex::encode(serde_json::to_vec(&value).map_err(|e| e.to_string())?),
        );
        Ok(())
    };
    if name == "slow" {
        put(
            "/code/slow-loop.json",
            json!({"coglet":SLOW,"fast":FAST,"planner":USER,"window_steps":3,"window_us":30_000_000}),
        )?;
        put(
            "/code/fast-loop/work.json",
            json!({"catalog_sha256":"7deaacd8a9e63758a25a1a4c8ff47ec994ea104b826d734bd4419e9c12bbe346","router_source":WORLD,"owner":FAST,"executor":SLOW,"llm_sender":PLANNER,"route":"disabled-local"}),
        )?;
    }
    if name == "memory" {
        files.insert(
            "/code/memory/seed.json".into(),
            hex::encode(br#"{"version":1,"records":[]}"#),
        );
    }
    let setup = json!({"manifest":manifest,"initial_files":files,"initial_effect_ids":{"actions":[],"timers":[],"llm_requests":[]},"initial_inbox_wakes":[],"initial_timers":[],"initial_llm_requests":[],"initial_actions":[],"inputs":{"trace_id":"0123456789abcdef0123456789abcdef"}});
    Ok((setup, code))
}
// Retain only immutable native module proofs/leases, never a runtime, instance,
// memory, prepared step or replay state. At most the two bound event guests.
// Dropping the enclosing Companion (error/reopen/EOF) releases all leases.
#[derive(Default)]
pub(super) struct Host {
    engines: BTreeMap<String, (Value, NativeEngine)>,
}
impl Host {
    fn step(&mut self, root: &Path, name: &str, event: Value, fresh: bool) -> Result<Value> {
        if !matches!(name, "fast" | "slow" | "product") {
            return Err("inbox guest requires authenticated receiver".into());
        }
        if !self.engines.contains_key(name) {
            let (setup, code) = setup(name)?;
            let engine =
                NativeEngine::new(code, &setup["manifest"]["budgets"], 32 * 1024 * 1024, 65536)?;
            self.engines.insert(name.into(), (setup, engine));
        }
        let result = {
            let (setup, engine) = self
                .engines
                .get_mut(name)
                .ok_or("native module cache absent")?;
            step(root, name, event, fresh, setup, engine)
        };
        // A failed admission/execution may leave a prepared instance. Never
        // preserve it across the error boundary, even outside Companion.
        if result.is_err() {
            self.engines.clear();
        }
        result
    }
}
fn step(
    root: &Path,
    name: &str,
    event: Value,
    fresh: bool,
    setup: &Value,
    engine: &mut NativeEngine,
) -> Result<Value> {
    let path = root.join(format!("{name}.wal"));
    if !fresh && !path.is_file() {
        return Err("guest WAL missing; no implicit initialization".into());
    }
    let mut runtime = RuntimeService::open(&path, setup, 4).map_err(|error| {
        // The pinned runtime compares the original WAL setup, including the
        // manifest, Wasm and provenance, before admitting any new events.
        if name == "product" && !fresh && error == "original WAL setup differs from configuration" {
            format!(
                "Retained product guest at {} differs from the bundled revision. \
                 Use Stop in the Minecraft helper menu and shut down Flightdeck. \
                 Keep the old state and restart with CRAFTMAX_STATE_ROOT set to a new directory \
                 and CRAFTMAX_INIT=1. For direct companion use, run --init --approve-bootstrap \
                 with a new state directory.",
                path.display()
            )
        } else {
            error
        }
    })?;
    if runtime.queued() != 0 {
        return Err(
            "recovered pending guest events require explicit reconciliation; no implicit replay"
                .into(),
        );
    }

    let now = event["logical_time"]
        .as_u64()
        .ok_or("logical_time required")?;
    if !matches!(name, "fast" | "slow" | "product") {
        return Err("inbox guest requires authenticated receiver".into());
    }
    runtime.enqueue(event)?;
    let trace = "0123456789abcdef0123456789abcdef";
    let context = json!({"trace_id":trace,"logical_time":now,"seed":7,"budgets":setup["manifest"]["budgets"],"grants":setup["manifest"]["required_capabilities"],"boundary":[]});
    let result = runtime
        .run_next(&context, engine)?
        .ok_or("guest step absent")?;
    if result["journal"]["status"] != "committed" {
        return Err(format!(
            "{name} guest did not commit: {}; usage={}",
            result["journal"]["failure"], result["journal"]["usage"]
        ));
    }
    let journal = &result["journal"];
    Ok(
        json!({"guest":name,"revision":REVISION,"committed":{"journal":{"status":journal["status"],"record_hash":journal["record_hash"],"actions":journal["actions"],"timers":journal["timers"],"llm_requests":journal["llm_requests"],"usage":journal["usage"]}}}),
    )
}
pub fn initialize(root: &Path) -> Result<()> {
    let root = root.join("guests");
    std::fs::create_dir(&root).map_err(|e| e.to_string())?;
    let mut inbox = crate::inbox::Host::new()?;
    let mut host = Host::default();
    for name in NAMES {
        if matches!(name, "face" | "memory") {
            inbox.provision(&root, name, true)?;
            let (kind, payload) = if name == "memory" {
                (
                    "memory.command",
                    json!({"version":1,"command":{"op":"query","text":"bootstrap","limit":1}}),
                )
            } else {
                ("host.bootstrap", json!({}))
            };
            inbox.event(&root, name, json!({"source":USER,"kind":kind,"seq":0,"logical_time":0,"payload":payload,"correlation_id":"00000000000000000000000000000000"}))?;
            continue;
        }
        let event = if name == "product" {
            json!({"source":USER,"kind":"host.bootstrap","seq":0,"logical_time":0,"payload":{},"correlation_id":"00000000000000000000000000000000"})
        } else {
            json!({"source":WORLD,"kind":"world.observation","seq":0,"logical_time":0,"payload":{},"correlation_id":"00000000000000000000000000000000"})
        };
        host.step(&root, name, event, true)?;
    }
    Ok(())
}
impl Host {
    pub fn event(&mut self, root: &Path, name: &str, event: Value) -> Result<Value> {
        let kind = event["kind"].as_str().ok_or("event kind required")?;
        // This process is a trusted-local router, not a remote authorization API.
        // Payloads never choose authority: pin each admitted guest/kind pair here.
        let expected = match (name, kind) {
            ("product", "user.request" | "host.cancel") => USER,
            ("product", "world.observation" | "world.surprise") => WORLD,
            ("product", "model.result") => PLANNER,
            ("product", "body.receipt") => {
                "surface:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
            }
            ("fast", "user.request") => USER,
            ("fast", "world.observation" | "world.surprise") => WORLD,
            (
                "fast",
                "slow.start" | "slow.step" | "slow.release" | "slow.resume" | "slow.cancel",
            ) => SLOW,
            ("slow", "slow.intent" | "slow.serving") => USER,
            ("slow", "slow.control") => FAST,

            _ => return Err("unbound guest event kind".into()),
        };
        if event["source"] != expected {
            return Err("event source differs from pinned upstream binding".into());
        }
        self.step(&root.join("guests"), name, event, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn product_bootstrap() -> Value {
        json!({"source":USER,"kind":"host.bootstrap","seq":0,"logical_time":0,"payload":{},"correlation_id":"00000000000000000000000000000000"})
    }

    fn product_request() -> Value {
        json!({"source":USER,"kind":"user.request","seq":1,"logical_time":1,"payload":{"intent":"Check my inventory"},"correlation_id":"11111111111111111111111111111111"})
    }

    #[test]
    fn current_product_reopens_without_redispatching_a_model_request() {
        let root = tempfile::tempdir().unwrap();
        let mut host = Host::default();
        host.step(root.path(), "product", product_bootstrap(), true)
            .unwrap();
        let request = product_request();
        let first = host
            .step(root.path(), "product", request.clone(), false)
            .unwrap();
        assert_eq!(
            first["committed"]["journal"]["llm_requests"][0]["capability"],
            "llm.complete"
        );
        drop(host);

        let replay = Host::default()
            .step(root.path(), "product", request, false)
            .unwrap();
        assert_eq!(replay["committed"]["journal"]["llm_requests"], json!([]));
        assert_eq!(replay["committed"]["journal"]["actions"], json!([]));
    }

    #[test]
    fn stale_product_refuses_without_writing_and_fresh_product_accepts() {
        let retained = tempfile::tempdir().unwrap();
        let path = retained.path().join("product.wal");
        let (mut prior_setup, code) = setup("product").unwrap();
        prior_setup["manifest"]["required_capabilities"]
            .as_array_mut()
            .unwrap()
            .retain(|cap| cap != "product.thought");
        let engine = NativeEngine::new(
            code,
            &prior_setup["manifest"]["budgets"],
            32 * 1024 * 1024,
            65536,
        )
        .unwrap();
        let mut prior_host = Host::default();
        prior_host
            .engines
            .insert("product".into(), (prior_setup, engine));
        prior_host
            .step(retained.path(), "product", product_bootstrap(), true)
            .unwrap();
        let active = prior_host
            .step(retained.path(), "product", product_request(), false)
            .unwrap();
        assert_eq!(
            active["committed"]["journal"]["llm_requests"][0]["capability"],
            "llm.complete"
        );
        drop(prior_host);
        let before = std::fs::read(&path).unwrap();

        let error = Host::default()
            .step(retained.path(), "product", product_request(), false)
            .unwrap_err();
        assert!(
            error.contains("differs from the bundled revision"),
            "{error}"
        );
        assert!(error.contains("CRAFTMAX_INIT=1"), "{error}");
        assert_eq!(std::fs::read(&path).unwrap(), before);

        let fresh = tempfile::tempdir().unwrap();
        let mut host = Host::default();
        host.step(fresh.path(), "product", product_bootstrap(), true)
            .unwrap();
        let first = host
            .step(fresh.path(), "product", product_request(), false)
            .unwrap();
        assert_eq!(
            first["committed"]["journal"]["llm_requests"][0]["capability"],
            "llm.complete"
        );
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }

    #[test]
    fn retained_module_lease_preserves_replay_and_error_fences() {
        let root = tempfile::tempdir().unwrap();
        let mut host = Host::default();
        let bootstrap = json!({"source":WORLD,"kind":"world.observation","seq":0,"logical_time":0,"payload":{},"correlation_id":"00000000000000000000000000000000"});
        host.step(root.path(), "fast", bootstrap, true).unwrap();
        let request = json!({"source":USER,"kind":"user.request","seq":1,"logical_time":1,"payload":{"intent":"new task"},"correlation_id":"11111111111111111111111111111111"});
        let first = host
            .step(root.path(), "fast", request.clone(), false)
            .unwrap();
        assert_eq!(host.engines.len(), 1);
        let engine_address = &host.engines["fast"].1 as *const NativeEngine;
        assert!(
            !first["committed"]["journal"]["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        let duplicate = host.step(root.path(), "fast", request, false).unwrap();
        assert!(
            duplicate["committed"]["journal"]["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            engine_address,
            &host.engines["fast"].1 as *const NativeEngine
        );
        assert_ne!(
            first["committed"]["journal"]["record_hash"],
            duplicate["committed"]["journal"]["record_hash"]
        );
        std::fs::remove_file(root.path().join("fast.wal")).unwrap();
        let error = host
            .step(root.path(), "fast", json!({}), false)
            .unwrap_err();
        assert!(error.contains("guest WAL missing"), "{error}");
        assert!(
            host.engines.is_empty(),
            "failure must drop retained native leases"
        );
        assert!(!root.path().join("fast.wal").exists());
    }

    #[test]
    fn recovered_unexecuted_event_is_fenced() {
        let root = std::env::temp_dir().join(format!("craftmax-pending-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let (setup, _) = setup("fast").unwrap();
        let event = json!({"source":USER,"kind":"user.request","seq":1,"logical_time":1,"payload":{"intent":"new task"},"correlation_id":"11111111111111111111111111111111"});
        {
            let mut runtime = RuntimeService::open(&root.join("fast.wal"), &setup, 4).unwrap();
            runtime.enqueue(event.clone()).unwrap();
            // Drop models termination after durable admission, before execution.
        }
        let error = Host::default()
            .step(&root, "fast", event, false)
            .unwrap_err();
        assert!(error.contains("explicit reconciliation"), "{error}");
        std::fs::remove_dir_all(root).unwrap();
    }
}
