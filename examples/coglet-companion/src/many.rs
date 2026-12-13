//! Trusted-local owner/world parcel composition. Minecraft authority remains in
//! the adapter's existing body binding; this module owns assignment and receipts.
use coglet_runtime::{
    NativeEngine, OutputGate,
    many_bodies::{Composition, Config},
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};

pub struct Host {
    composition: Composition,
    engines: BTreeMap<String, NativeEngine>,
    gates: BTreeMap<String, std::sync::Arc<OutputGate>>,
}
fn role_setup(
    id: &str,
    code: &[u8],
    dispatcher: bool,
    role: Value,
    budgets: Value,
) -> Result<Value, String> {
    let manifest: Value = serde_json::from_str(if dispatcher {
        include_str!("../.source/coglet/coglets/fast-loop-work/many-bodies-manifest.json")
    } else {
        include_str!("../.source/coglet/coglets/fast-loop-work/body-worker-manifest.json")
    })
    .map_err(|e| e.to_string())?;
    let mut manifest = manifest;
    manifest["id"] = json!(id);
    manifest["budgets"] = budgets.clone();
    let path = if dispatcher {
        "/code/many-bodies.json"
    } else {
        "/code/body-worker.json"
    };
    let original = include_bytes!("../.build/fast-loop-work.wasm");
    let provenance = json!({"version":"2.0","source_tree":include_str!("../.build/source-tree.txt").trim(),"recipe_sha256":coglet_runtime::digest(b"pinned upstream guest cargo locked wasm32-wasip1 release opt-level=z lto=true codegen-units=1"),"policy_sha256":coglet_runtime::digest(b"trusted-local bounded execution; no external dispatch"),"original_sha256":coglet_runtime::digest(original),"rewritten_sha256":coglet_runtime::digest(code),"transform_sha256":coglet_runtime::digest(include_bytes!("normalize.rs"))});
    let mut files = BTreeMap::from([
        (
            "/code/build/provenance.cbor".to_owned(),
            hex::encode(coglet_runtime::cbor(&provenance)?),
        ),
        ("/code/bin/step.wasm".to_owned(), hex::encode(code)),
        (
            path.to_owned(),
            hex::encode(serde_json::to_vec(&role).map_err(|e| e.to_string())?),
        ),
    ]);
    files.insert(
        "/code/manifest.json".into(),
        hex::encode(serde_json::to_vec(&manifest).map_err(|e| e.to_string())?),
    );
    let grants = manifest["required_capabilities"].clone();
    Ok(
        json!({"manifest":manifest,"initial_files":files,"initial_effect_ids":{"actions":[],"timers":[],"llm_requests":[]},"initial_inbox_wakes":[],"initial_timers":[],"initial_llm_requests":[],"initial_actions":[],"inputs":{"trace_id":"0123456789abcdef0123456789abcdef","seed":1,"coglet":id,"grants":grants,"budgets":budgets,"boundary":[]}}),
    )
}
impl Host {
    pub fn open(root: &Path, config: Value) -> Result<Self, String> {
        let cfg: Config = serde_json::from_value(config.clone()).map_err(|e| e.to_string())?;
        let bytes =
            super::normalize::canonicalize(include_bytes!("../.build/fast-loop-work.wasm"))?;
        let budgets = json!({"compute":10000000,"compute_mode":"wamr-2.4.3-fast-cumulative-v1","memory_pages":256,"wall_time_us":1000000,"max_events":64,"host_bytes":1048576});
        let fast = &cfg.brain.fast;
        let role_config = json!({"brain":cfg.brain,"workers":cfg.workers});
        let mut setups = BTreeMap::from([(
            fast.clone(),
            role_setup(fast, &bytes, true, role_config, budgets.clone())?,
        )]);
        for w in &cfg.workers {
            let role = json!({"coglet":w.coglet,"dispatcher":fast,"memory":cfg.brain.memory,"body":w.body,"skills":w.skills});
            setups.insert(
                w.coglet.clone(),
                role_setup(&w.coglet, &bytes, false, role, budgets.clone())?,
            );
        }
        let mut engines = BTreeMap::new();
        for (id, setup) in &setups {
            let code = hex::decode(
                setup["initial_files"]["/code/bin/step.wasm"]
                    .as_str()
                    .ok_or("missing wasm")?,
            )
            .map_err(|e| e.to_string())?;
            let engine =
                NativeEngine::new(code, &setup["manifest"]["budgets"], 32 * 1024 * 1024, 65536)
                    .map_err(|e| e.to_string())?;
            engines.insert(id.clone(), engine);
        }
        let composition = Composition::open(&root.join("many-bodies.wal"), cfg.clone(), setups)?;
        let mut gates = BTreeMap::new();
        for w in &cfg.workers {
            let gate = OutputGate::new_closed();
            gate.enable()?;
            gates.insert(w.body.clone(), gate);
        }
        let mut host = Self {
            composition,
            engines,
            gates,
        };
        for w in &cfg.workers {
            host.composition
                .bind_output(&w.body, host.gates[&w.body].clone())?;
        }
        Ok(host)
    }
    pub fn submit(&mut self, parcels: Vec<Value>) -> Result<Value, String> {
        let p = serde_json::from_value(Value::Array(parcels)).map_err(|e| e.to_string())?;
        self.composition.submit(p)?;
        Ok(json!({"accepted":true}))
    }
    pub fn cancel(&mut self, assignment: Value) -> Result<Value, String> {
        let a = serde_json::from_value(assignment).map_err(|e| e.to_string())?;
        self.composition.cancel(&a)?;
        Ok(json!({"accepted":true}))
    }
    pub fn step(&mut self, time: u64) -> Result<Value, String> {
        let Some(target) = self.composition.next_target().map(str::to_owned) else {
            return Ok(json!({"stepped":false}));
        };
        let engine = self.engines.get_mut(&target).ok_or("uninstalled engine")?;
        Ok(json!({"stepped":self.composition.step(engine,time)?}))
    }
    pub fn commands(&self) -> Value {
        json!(self.composition.commands())
    }
    pub fn publish(&mut self, worker: &str, action: &str, time: u64) -> Result<Value, String> {
        let mut published = None;
        self.composition.publish(
            worker,
            action,
            || Ok(time),
            |c| {
                published = Some(json!(c));
                Ok(())
            },
        )?;
        published.ok_or_else(|| "native command was not published".into())
    }
    pub fn receipt(&mut self, body: &str, action: &str, receipt: Value) -> Result<Value, String> {
        let r = serde_json::from_value(receipt).map_err(|e| e.to_string())?;
        self.composition.receipt(body, r, action)?;
        Ok(json!({"accepted":true}))
    }
    pub fn memory(&self, service: &str) -> Result<Value, String> {
        Ok(json!(self.composition.memory(service)?))
    }
}
