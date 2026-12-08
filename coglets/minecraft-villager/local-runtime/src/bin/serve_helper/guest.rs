//! Real ABI1 helper guest, fresh private WAL, pinned helper catalog. No interpreter.
use anyhow::{Context, Result, ensure};
use coglet_runtime::{NativeEngine, RuntimeService, SurfaceBinding, SurfaceSession};
use craftmax_village_local_runtime::budgets;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use std::{fs, path::Path};
const EVENTS: &[&str] = &[
    "helper.tick",
    "intent.assign",
    "intent.cancel",
    "intent.report",
];
const CAPS: &[&str] = &["intent.request", "intent.cancel", "intent.complete"];
pub struct HelperGuest {
    runtime: Arc<Mutex<RuntimeService>>,
    session: SurfaceSession,
    engine: NativeEngine,
    config: Value,
    trace: String,
    sequence: u64,
    time: u64,
    stopped: bool,
}
impl HelperGuest {
    pub fn open(
        wasm: &Path,
        config: Value,
        source: &Path,
        recipe: &Path,
        policy: &Path,
        directory: &Path,
        clock: impl Fn() -> u64,
    ) -> Result<Self> {
        let source = coglet_cli::read(source, coglet_cli::MAX_FILE)?;
        ensure!(!source.is_empty(), "empty source archive");
        let raw = serde_json::to_vec(&config)?;
        ensure!(raw.len() <= 4096, "helper config too large");
        let manifest = json!({"version":"1.0","id":config["executor"],"subscriptions":EVENTS,
            "required_capabilities":CAPS,"exclusive_outputs":[],"budgets":budgets()});
        let manifest_path = directory.join("helper.manifest.json");
        coglet_cli::private_file(&manifest_path, &serde_json::to_vec(&manifest)?)?;
        let package = directory.join("package");
        coglet_cli::build(
            wasm,
            &manifest_path,
            &coglet_runtime::digest(&source),
            recipe,
            policy,
            &package,
        )?;
        coglet_cli::private_file(&package.join("helper.json"), &raw)?;
        let mut setup = coglet_cli::package_setup(&package)?;
        coglet_runtime::admit_manifest(&manifest,
            &json!([{"events":EVENTS,"reads":[],"actions":CAPS,"exclusive":[]}]),
            &json!({"coglet":config["executor"],"operations":["helper.tick","intent.assign","intent.cancel","intent.report","intent.request","intent.cancel","intent.complete"],"resources":[]}))
            .map_err(anyhow::Error::msg)?;
        setup["initial_files"]["/code/helper.json"] = json!(hex::encode(&raw));
        let code = hex::decode(
            setup["initial_files"]["/code/bin/step.wasm"]
                .as_str()
                .context("missing WASM")?,
        )?;
        let engine = NativeEngine::new(code, &manifest["budgets"], 32_000_000, 262144)
            .map_err(anyhow::Error::msg)?;
        let state = directory.join("guest");
        let mut d = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            d.mode(0o700);
        }
        d.create(&state)?;
        let catalog = craftmax_minecraft_surface::helper_runtime_catalog()
            .map_err(|e| anyhow::anyhow!("catalog: {e:?}"))?;
        let runtime =
            RuntimeService::open_with_catalog(&state.join("runtime.wal"), &setup, 32, catalog)
                .map_err(anyhow::Error::msg)?;
        let runtime = Arc::new(Mutex::new(runtime));
        let mut session = SurfaceSession::with_service(
            SurfaceBinding::new(
                config["router"].as_str().unwrap().into(),
                vec![config["executor"].as_str().unwrap().into()],
            )
            .map_err(anyhow::Error::msg)?,
            runtime.clone(),
        )
        .map_err(anyhow::Error::msg)?;
        let catalog: Value = serde_json::from_slice(craftmax_minecraft_surface::HELPER_CATALOG)?;
        let schemas: serde_json::Map<String, Value> = catalog["operations"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), v["input"].clone()))
            .collect();
        let now = clock();
        for (typ, body) in [
            (
                "hello",
                json!({"surface":config["router"],"offer":{"versions":["0.2","0.1"]},"clock":now,"correlation_id":"a1".repeat(16)}),
            ),
            (
                "capabilities",
                json!({"revision":1,"clock":now,"entries":[{"name":"intent.work","events":["intent.assign","intent.report"],"reads":[],"actions":CAPS,"exclusive":[],"schemas":schemas}],"correlation_id":"a2".repeat(16)}),
            ),
            (
                "grants",
                json!({"epoch":1,"entries":[{"coglet":config["executor"],"operations":["intent.assign","intent.report","intent.request","intent.cancel","intent.complete"],"resources":[],"expires":1_800_000_000u64}],"correlation_id":"a3".repeat(16)}),
            ),
        ] {
            ensure!(
                session.send(
                    &coglet_runtime::cbor(&json!({"type":typ,"body":body}))
                        .map_err(anyhow::Error::msg)?,
                    now
                ) == 0,
                "helper surface {typ} refused"
            );
            while session.pop().is_some() {}
        }
        let trace = hex::encode(iroh::SecretKey::generate().public().as_bytes())[..32].to_owned();
        Ok(Self {
            runtime,
            session,
            engine,
            config,
            trace,
            sequence: 0,
            time: 0,
            stopped: false,
        })
    }
    /// Authenticated liveness while one wake's bounded native effects are
    /// drained. This does not extend a dead session, alter its three-second
    /// timeout, execute another wake, or admit additional guest capabilities.
    pub fn health(&mut self, time: u64) -> Result<()> {
        let health = json!({"type":"health","body":{"state":"ready","pending":0,"clock":time,"correlation_id":format!("{:032x}",self.sequence)}});
        ensure!(
            self.session.send(
                &coglet_runtime::cbor(&health).map_err(anyhow::Error::msg)?,
                time
            ) == 0,
            "helper surface liveness lost"
        );
        while self.session.pop().is_some() {}
        Ok(())
    }
    /// Cooperatively service this authenticated Surface only while polling one
    /// native operation. Never spawn a heartbeat task: dropping/returning from
    /// the operation must stop health immediately. Native admission executes on
    /// the first poll, before the first timed heartbeat; idle IPC gets no lease.
    pub(super) async fn native_wait<T>(
        &mut self,
        context: coglet_hub::work_router::drive::DriveContext,
        deadline: u64,
        operation: impl std::future::Future<Output = Result<T>>,
    ) -> Result<T> {
        let now = || -> Result<u64> {
            ensure!((context.authority_current)(), "native authority lost");
            let time = (context.clock)().logical_us.context("native clock lost")?;
            ensure!(time < deadline, "native request deadline expired");
            Ok(time)
        };
        // Check the pre-existing lease BEFORE polling any side-effecting work.
        self.health(now()?)?;
        tokio::pin!(operation);
        let mut heartbeat = tokio::time::interval_at(
            tokio::time::Instant::now() + std::time::Duration::from_secs(1),
            std::time::Duration::from_secs(1),
        );
        heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let expires = tokio::time::sleep(std::time::Duration::from_micros(deadline - now()?));
        tokio::pin!(expires);
        loop {
            tokio::select! {
                biased;
                _ = &mut expires => anyhow::bail!("native request deadline expired"),
                result = &mut operation => {
                    self.health(now()?)?;
                    return result;
                }
                _ = heartbeat.tick() => self.health(now()?)?,
            }
        }
    }
    pub fn tick(
        &mut self,
        time: u64,
        kind: &str,
        correlation: &str,
        payload: Value,
    ) -> Result<Value> {
        ensure!(
            !self.stopped && time > self.time && time < (1u64 << 53) && self.sequence < 3600,
            "stopped/clock/lifetime"
        );
        coglet_cli::checked("correlation-id", &json!(correlation))?;
        self.stopped = true; // all failures after this point are terminal
        // Parent must tick at least once per second. The real Surface session
        // expires after three seconds without authenticated liveness.
        self.health(time)?;
        let event = json!({"source":self.config["router"],"seq":self.sequence,"logical_time":time,
            "kind":kind,"correlation_id":correlation,"payload":payload});
        if kind == "helper.tick" {
            self.runtime
                .lock()
                .unwrap()
                .enqueue(event)
                .map_err(anyhow::Error::msg)?;
        } else {
            // Only an authenticated current Surface may deliver reserved intent
            // events. Called exclusively after native signed WorkRouter release.
            let status = self.session.send(
                &coglet_runtime::cbor(&json!({"type":"event","body":event}))
                    .map_err(anyhow::Error::msg)?,
                time,
            );
            let mut replies = vec![];
            while let Some(raw) = self.session.pop() {
                replies.push(hex::encode(raw));
            }
            ensure!(
                status == 0,
                "helper assignment surface refused {status}: {replies:?}"
            );
        }
        let context = json!({"trace_id":self.trace,"logical_time":time,"seed":16,
            "budgets":budgets(),"grants":CAPS,"boundary":[]});
        let result = self
            .runtime
            .lock()
            .unwrap()
            .run_next(&context, &mut self.engine)
            .map_err(anyhow::Error::msg)?
            .context("missing wake")?;
        let record = &result["journal"];
        ensure!(
            record["status"] == "committed",
            "helper guest aborted: {record}"
        );
        let mut actions = vec![];
        for call in record["calls"].as_array().context("missing calls")? {
            if call["result"] == 0 {
                ensure!(
                    call["op"] != "llm",
                    "helper unexpectedly requested inference"
                );
                if call["op"] == "emit" {
                    actions.push(call["argument"].clone());
                }
            }
        }
        self.time = time;
        self.sequence += 1;
        self.stopped = false;
        Ok(json!({"actions":actions,"record_hash":record["record_hash"]}))
    }
    #[cfg(test)]
    pub(super) fn wake_count(&self) -> u64 {
        self.sequence
    }
    /// Terminal idle barrier after native link revocation. The parent must
    /// already have fenced/reaped its actuators; retained jobs never resume.
    pub fn shutdown(&mut self, time: u64) -> Result<Value> {
        let result = self.tick(time, "helper.tick", &"fe".repeat(16), json!({}))?;
        self.stopped = true;
        ensure!(
            result["actions"].as_array().context("actions")?.is_empty(),
            "shutdown emitted work"
        );
        Ok(json!({"stopped":true,"physical_actuation":false,"record_hash":result["record_hash"]}))
    }
}
