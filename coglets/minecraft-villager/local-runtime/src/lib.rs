//! Trusted-local disposable demo runtime, NOT network enrollment or deployment.
//! The parent owns the Paper connection, clock, model gateway and WorkRouter.
//! No fixture provenance, fixture interpreter or fabricated build pins are used.
pub mod process;
pub mod router;

use anyhow::{Context, Result, ensure};
use coglet_runtime::{NativeEngine, RuntimeService};
use craftmax_minecraft_villager::{Config, Observation};
use serde_json::{Value, json};
use std::{fs, path::Path};

pub const BUDGET: &str = r#"{"compute":200000000,"compute_mode":"wamr-2.4.3-fast-cumulative-v1","memory_pages":256,"wall_time_us":5000000,"max_events":16,"host_bytes":16000000}"#;
pub fn budgets() -> Value {
    serde_json::from_str(BUDGET).unwrap()
}

/// Actual unsigned Coglet 2.0 build record over real source/recipe/policy bytes.
/// The config comes from trusted local provisioning, not a guest request.
pub fn package(
    wasm: &Path,
    config: &Path,
    source_archive: &Path,
    recipe: &Path,
    policy: &Path,
    output: &Path,
) -> Result<Value> {
    let source = coglet_cli::read(source_archive, coglet_cli::MAX_FILE)?;
    ensure!(!source.is_empty(), "empty source archive");
    let source_tree = coglet_runtime::digest(&source);
    let raw = coglet_cli::read(config, 8192)?;
    let c: Config = serde_json::from_slice(&raw)?;
    ensure!(c.valid(), "invalid provisioned villager config");
    ensure!(!output.exists(), "package already exists");
    let parent = output.parent().context("package needs parent")?;
    fs::create_dir_all(parent)?;
    // A temporary manifest is non-secret and its bytes are included in the package.
    let manifest_path = output.with_extension("manifest-staging.json");
    let manifest = json!({"version":"1.0","id":c.coglet,
        "subscriptions":["village.observe","village.shutdown"],
        "required_capabilities":["intent.request","llm.complete"],
        "exclusive_outputs":[],"budgets":budgets()});
    coglet_cli::private_file(&manifest_path, &serde_json::to_vec(&manifest)?)?;
    let result = coglet_cli::build(wasm, &manifest_path, &source_tree, recipe, policy, output);
    fs::remove_file(&manifest_path)?;
    let result = result?;
    coglet_cli::private_file(&output.join("villager.json"), &raw)?;
    Ok(result)
}

/// Each instance owns its own locked, fsynced RuntimeService WAL and WAMR engine.
/// Only an in-process trusted parent may invoke this seam. It is not an RPC API.
/// It authorizes the finite local-demo grants explicitly; it does not impersonate
/// DeviceHandler's signed managed-install admission or a production authority.
pub struct LocalGuest {
    runtime: RuntimeService,
    engine: NativeEngine,
    config: Config,
    manifest: Value,
    trace: String,
    segments: Vec<String>,
    time: u64,
    sequence: u64,
    inbox: String,
    inbox_count: u64,
    pending: Option<Value>,
    stopped: bool,
}
impl LocalGuest {
    pub fn open(package: &Path, state: &Path, trace: &str) -> Result<Self> {
        coglet_cli::checked("correlation-id", &json!(trace))?;
        ensure!(
            !state.exists(),
            "demo runtime cannot resume old actuator/model custody"
        );
        let config_raw = coglet_cli::read(&package.join("villager.json"), 8192)?;
        let config: Config = serde_json::from_slice(&config_raw)?;
        ensure!(config.valid(), "invalid config");
        let mut setup = coglet_cli::package_setup(package)?;
        ensure!(
            setup["manifest"]["id"] == config.coglet,
            "config/manifest mismatch"
        );
        let manifest = setup["manifest"].clone();
        // Trusted-local demo admission, not a network lease or managed install.
        // Neither model output nor parent messages can enlarge this catalog.
        coglet_runtime::admit_manifest(
            &manifest,
            &json!([{
                "events":["village.observe","village.shutdown"], "reads":[],
                "actions":["intent.request","llm.complete"], "exclusive":[]
            }]),
            &json!({"coglet":config.coglet,
            "operations":["village.observe","village.shutdown","intent.request","llm.complete"],
            "resources":[]}),
        )
        .map_err(anyhow::Error::msg)?;
        ensure!(
            manifest["budgets"] == budgets(),
            "unexpected runtime budgets"
        );
        ensure!(
            manifest["subscriptions"] == json!(["village.observe", "village.shutdown"])
                && manifest["required_capabilities"] == json!(["intent.request", "llm.complete"])
                && manifest["exclusive_outputs"] == json!([]),
            "unexpected local demo grants"
        );
        setup["initial_files"]["/code/villager.json"] = json!(hex::encode(config_raw));
        let catalog = craftmax_minecraft_surface::runtime_catalog()
            .map_err(|e| anyhow::anyhow!("catalog: {e:?}"))?;
        let code = hex::decode(
            setup["initial_files"]["/code/bin/step.wasm"]
                .as_str()
                .unwrap(),
        )?;
        let engine = NativeEngine::new(code, &manifest["budgets"], 32000000, 262144)
            .map_err(anyhow::Error::msg)?;
        // Atomically reserve a NEW private namespace. A pinned-catalog runtime
        // must create its own original WAL; precreating an empty WAL is correctly
        // rejected by the SDK as interrupted bootstrap. Reserve the directory,
        // not a pathname preflight or a replacement writer lock.
        let mut directory = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            directory.mode(0o700);
        }
        directory.create(state)?;
        let runtime =
            RuntimeService::open_with_catalog(&state.join("runtime.wal"), &setup, 32, catalog)
                .map_err(anyhow::Error::msg)?;
        Ok(Self {
            runtime,
            engine,
            config,
            manifest,
            trace: trace.into(),
            segments: vec![trace.into()],
            time: 0,
            sequence: 0,
            inbox: String::new(),
            inbox_count: 0,
            pending: None,
            stopped: false,
        })
    }
    fn context(&self, time: u64) -> Value {
        // start_segment resets trace-local steps, but effect IDs are lifetime
        // unique. The SDK explicitly requires a generation in the seed policy.
        // This demo never resumes an old namespace; segments is monotonic for
        // the full installation and bounded by the finite inbox budget.
        json!({"trace_id":self.trace,"logical_time":time,"seed":16 + self.segments.len() as u64,
            "budgets":self.manifest["budgets"],"grants":["intent.request","llm.complete"],"boundary":[]})
    }
    fn run(&mut self, time: u64) -> Result<Value> {
        let context = self.context(time);
        let result = self
            .runtime
            .run_next(&context, &mut self.engine)
            .map_err(anyhow::Error::msg)?
            .context("missing queued wake")?;
        ensure!(result["journal"]["status"] == "committed", "guest aborted");
        Ok(result["journal"].clone())
    }
    /// `output` is a model plan from the parent's pinned gateway; never an event,
    /// source identity, file write, grant or arbitrary runtime boundary supplied
    /// by the model. Correlation and pending-request ledger stay native.
    fn reply(&mut self, time: u64, request: &str, output: Value) -> Result<()> {
        let pending = self.pending.as_ref().context("no pending model request")?;
        ensure!(pending["id"] == request, "model request mismatch");
        let event = json!({"source":self.config.llm_sender,"seq":self.inbox_count,"logical_time":time,
            "kind":"llm.reply","correlation_id":pending["correlation_id"],
            "payload":{"request_id":request,"status":"succeeded","output":output}});
        // package_setup creates an existing empty inbox file, not an absent one.
        let before = json!(hex::encode(self.inbox.as_bytes()));
        let id = format!("{:032x}", self.inbox_count);
        let mut after = self.inbox.clone();
        after.push_str(&serde_json::to_string(&json!({"index":self.inbox_count,"id":id,"sender":self.config.llm_sender,"event":event}))?);
        after.push('\n');
        let change = json!({"actor":self.config.llm_sender,"ticket":null,"target":self.config.coglet,
            "audit_id":id,"method":"hub.inbox","path":"/data/inbox.jsonl","before":before,"after":hex::encode(after.as_bytes())});
        self.runtime
            .seal_boundary(&json!(self.trace), time, &[change])
            .map_err(anyhow::Error::msg)?;
        // seal_boundary is an archive seal, not a staging-only append. Transfer
        // the SAME locked WAL to a fresh segment, preserving pending inbox wakes,
        // lifetime effect IDs and pending-request custody before stepping again.
        self.trace =
            coglet_runtime::digest(format!("{}:{}", self.trace, self.inbox_count).as_bytes())[..32]
                .to_owned();
        self.runtime
            .start_segment(&json!(self.trace))
            .map_err(anyhow::Error::msg)?;
        self.segments.push(self.trace.clone());
        self.inbox = after;
        self.inbox_count += 1;
        self.pending = None;
        Ok(())
    }
    /// Parent supplies fresh authenticated nearby/click/confirmed-speech fields.
    /// No raw player speech enters the guest. This method does not actuate Paper.
    pub fn tick(
        &mut self,
        time: u64,
        observation: Observation,
        answer: Option<(&str, Value)>,
    ) -> Result<Value> {
        ensure!(!self.stopped, "runtime stopped");
        ensure!(
            time > self.time && time < (1u64 << 53),
            "nonmonotonic/unsafe clock"
        );
        ensure!(
            observation.sequence == self.sequence,
            "observation sequence mismatch"
        );
        ensure!(
            self.sequence < 3600 && self.inbox_count < 3600,
            "local demo lifetime exhausted"
        );
        if let Some((id, _)) = &answer {
            ensure!(
                self.pending.as_ref().is_some_and(|p| p["id"] == *id),
                "model request mismatch"
            );
        }
        // Preflight errors above have no effects. Once native mutation begins,
        // ANY failure fences this instance; the parent may not retry a boundary
        // or a possibly committed action under the same installation.
        self.stopped = true;
        if let Some((id, output)) = answer {
            self.reply(time, id, output)?;
        }
        let event = json!({"source":self.config.surface,"seq":self.sequence,"logical_time":time,
            "kind":"village.observe","correlation_id":format!("{:032x}",self.sequence),"payload":observation});
        self.runtime.enqueue(event).map_err(anyhow::Error::msg)?;
        let record = self.run(time)?;
        self.time = time;
        self.sequence += 1;
        let mut actions = vec![];
        let mut requests = vec![];
        for call in record["calls"].as_array().context("missing native calls")? {
            if call["result"] != 0 {
                continue;
            }
            if call["op"] == "emit" {
                actions.push(call["argument"].clone());
            }
            if call["op"] == "llm" {
                // FastLoop can expire a stale unanswered request. Never dispatch
                // an old pending plan merely because a new request superseded it.
                self.pending = Some(call["argument"].clone());
                requests.push(call["argument"].clone());
            }
        }
        self.stopped = !observation.active;
        if self.stopped {
            self.pending = None;
        }
        Ok(
            json!({"coglet":self.config.coglet,"actions":actions,"llm_requests":requests,"stopped":self.stopped,"record_hash":record["record_hash"]}),
        )
    }
    /// Terminal guest barrier only. Parent MUST revoke actuator authority and
    /// cancel native outstanding work first; no Paper effects are dispatched here.
    pub fn shutdown(&mut self, time: u64) -> Result<Value> {
        ensure!(!self.stopped && time > self.time, "invalid shutdown");
        self.stopped = true;
        self.runtime.enqueue(json!({"source":self.config.surface,"seq":self.sequence,"logical_time":time,
            "kind":"village.shutdown","correlation_id":format!("{:032x}",self.sequence),"payload":{}})).map_err(anyhow::Error::msg)?;
        let record = self.run(time)?;
        self.stopped = true;
        self.pending = None;
        self.time = time;
        ensure!(
            !record["calls"]
                .as_array()
                .context("native calls")?
                .iter()
                .any(|c| c["op"] == "emit" || c["op"] == "llm"),
            "shutdown staged new work"
        );
        Ok(json!({"stopped":true,"record_hash":record["record_hash"]}))
    }
    pub fn records(&self) -> &[Value] {
        self.runtime.records()
    }
    /// Private local audit, including sealed predecessor segments. Contains
    /// observations; never expose this history to a model or public endpoint.
    pub fn export_segments(&mut self) -> Result<Vec<Value>> {
        ensure!(self.stopped, "audit requires terminal local runtime");
        let mut traces = Vec::new();
        for id in &self.segments[..self.segments.len() - 1] {
            traces.push(
                self.runtime
                    .export_segment(&json!(id))
                    .map_err(anyhow::Error::msg)?,
            );
        }
        traces.push(
            self.runtime
                .export_trace(&json!(self.trace), self.time)
                .map_err(anyhow::Error::msg)?,
        );
        Ok(traces)
    }
}
