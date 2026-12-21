//! Trusted-local persistent Minecraft embedding. Generic policy stays in Coglet.
//! One dedicated owner thread holds DB/WAL/native guests; HTTP never spawns turns.
use crate::{Embedding, Request, Result, fabric::Fabric, flight::Flight};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{get, post},
};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{convert::Infallible, ffi::OsString, net::SocketAddr, path::PathBuf, time::Duration};
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_stream::wrappers::BroadcastStream;
pub(crate) mod face;
mod habit;
mod ingress;
mod obs_sync;
mod pcm;
pub(crate) mod settings;
mod stream;

#[path = "restore_control.rs"]
mod restore_control;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    #[serde(skip)]
    Ingress {
        turn: String,
        steer_turn: Option<String>,
        allow_new: bool,
        allow_steer: bool,
        text: String,
        fence: Value,
        source: Option<String>,
        timing: Option<Value>,
    },
    #[serde(skip)]
    ProductEvent {
        source: String,
        kind: String,
        correlation: Value,
        payload: Value,
    },
    Chat {
        turn: String,
        text: String,
    },
    Voice {
        turn: String,
        text: String,
    },
    /// Capture/speech-start notification; not physical task cancellation.
    VoiceCapture {
        turn: String,
    },
    Steer {
        turn: String,
        text: String,
    },
    Pause {
        turn: String,
        body: Option<String>,
    },
    Stop {
        turn: String,
        body: Option<String>,
    },
    Resume {
        turn: String,
    },
    #[serde(skip)]
    SkillInstall { skill: crate::skills::Skill, code: String },
    #[serde(skip)]
    FactoryStep { request: Value, reply: bool },
    #[serde(skip)]
    Health,
    CreativeRestore {
        turn: String,
        job_id: String,
        task_id: String,
        part_id: Option<String>,
    },
    /// Existing typed JSONL envelope, same source/kind/commit validation.
    Guest {
        request: Value,
    },
    Flight {
        command: Value,
    },
    /// Explicit operator action, not an invented model plan. Adapter authorizes effects.
    FabricAction {
        method: String,
        body: String,
        args: Value,
        deadline_s: u64,
    },
}
struct Work {
    command: Command,
    reply: oneshot::Sender<Result<Value>>,
}
#[derive(Clone)]
pub(crate) struct Api {
    pub(crate) settings: settings::SettingsStore,
    pub(crate) skills: std::sync::Arc<std::sync::Mutex<crate::skills::Store>>,
    pub(crate) skill_cancel: tokio::sync::watch::Sender<u64>,
    pub(super) telemetry: crate::telemetry::Shared,
    tx: crate::mailbox::OwnerTx<Work>,
    pub(super) events: broadcast::Sender<Value>,
    fabric: Option<Fabric>,
    pub(crate) rcon: Option<crate::rcon::RconHud>,
    last_hud_partial: std::sync::Arc<
        std::sync::Mutex<Option<(String, Option<String>, String, std::time::Instant)>>,
    >,
    authority: String,
    pub(super) paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    control: std::sync::Arc<tokio::sync::Mutex<()>>,
    face: face::Face,
}
impl Api {
    pub(crate) async fn factory_step(&self, request: Value, reply: bool) -> Result<Value> {
        self.submit(Command::FactoryStep { request, reply }).await
    }
    pub(crate) async fn install_skill(&self, skill: crate::skills::Skill, code: String) -> Result<Value> {
        self.submit(Command::SkillInstall { skill, code }).await
    }

    pub(crate) async fn product_event(
        &self,
        source: &str,
        kind: &str,
        correlation: Value,
        payload: Value,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        let work = Work {
            command: Command::ProductEvent {
                source: source.into(),
                kind: kind.into(),
                correlation,
                payload,
            },
            reply,
        };
        if kind == "world.observation" {
            self.tx.send_latest_obs(work)?;
        } else {
            self.tx.send_outcome(work)?;
        }
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }

    pub(crate) async fn try_product_event(
        &self,
        source: &str,
        kind: &str,
        correlation: Value,
        payload: Value,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        let work = Work {
            command: Command::ProductEvent {
                source: source.into(),
                kind: kind.into(),
                correlation,
                payload,
            },
            reply,
        };
        if kind == "world.observation" {
            self.tx.send_latest_obs(work)?;
        } else {
            self.tx.send_outcome(work)?;
        }
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }

    pub(super) async fn submit(&self, command: Command) -> Result<Value> {
        if matches!(&command, Command::Pause { .. } | Command::Stop { .. }) {
            self.skill_cancel.send_modify(|generation| *generation = generation.wrapping_add(1));
        }
        let (reply, rx) = oneshot::channel();
        let is_control = matches!(
            &command,
            Command::Pause { .. } | Command::Stop { .. } | Command::Resume { .. }
        );
        let work = Work { command, reply };
        if is_control {
            self.tx.send_control(work)?;
        } else {
            self.tx.try_send_work(work)?;
        }
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }
}
fn authorized(headers: &HeaderMap, api: &Api) -> bool {
    headers.get("host").and_then(|v| v.to_str().ok()) == Some(api.authority.as_str())
        && headers
            .get("origin")
            .map(|v| v.to_str().ok() == Some(format!("http://{}", api.authority).as_str()))
            .unwrap_or(true)
}
fn response(result: Result<Value>) -> Response {
    match result {
        Ok(value) => Json(json!({"ok":true,"result":value})).into_response(),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":error})),
        )
            .into_response(),
    }
}
async fn command(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(command): Json<Command>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // Serialize control transitions across adapter receipt and owner cancellation.
    let _control = if matches!(
        &command,
        Command::Pause { .. } | Command::Stop { .. } | Command::Resume { .. }
    ) {
        Some(api.control.lock().await)
    } else {
        None
    };
    if matches!(&command, Command::Chat { .. } | Command::Voice { .. })
        && api.paused.load(std::sync::atomic::Ordering::SeqCst)
    {
        return response(Err("paused; resume before submitting a new turn".into()));
    }
    // Stop bypasses the serialized guest queue so an in-flight native step never
    // delays the adapter's deterministic stop. No retry after an uncertain send.
    if let Command::Pause { turn, body } | Command::Stop { turn, body } = &command {
        if let Err(error) = validate_turn(turn) {
            return response(Err(error));
        }
        api.paused.store(true, std::sync::atomic::Ordering::SeqCst);
        if let Ok(mut telemetry) = api.telemetry.lock() {
            telemetry.selection_epoch += 1;
        }
        let receipt = if let Some(fabric) = &api.fabric {
            let valid_body = |b: &str| b.starts_with("h_") && b.len() <= 80;
            let resolved = match body.as_deref() {
                Some(raw) => valid_body(raw)
                    .then(|| Some(raw.to_owned()))
                    .ok_or("body required to stop configured Fabric adapter"),
                None => {
                    let (target, roster_empty) = api
                        .telemetry
                        .lock()
                        .map(|t| {
                            let sole = t
                                .bodies
                                .as_array()
                                .filter(|b| b.len() == 1)
                                .and_then(|b| b[0]["body"].as_str());
                            let candidate = t.binding["body"]
                                .as_str()
                                .or_else(|| t.selected.as_str())
                                .or(sole)
                                .filter(|b| valid_body(b))
                                .map(str::to_owned);
                            let empty = t.bodies.as_array().is_none_or(|b| b.is_empty());
                            (candidate, empty)
                        })
                        .unwrap_or((None, false));
                    if let Some(target) = target {
                        Ok(Some(target))
                    } else if roster_empty {
                        Ok(None)
                    } else {
                        Err("body required to stop configured Fabric adapter")
                    }
                }
            };
            match resolved {
                Ok(Some(target)) => {
                    fabric
                        .call(
                            "mc.stop".into(),
                            json!({"body":target,"args":{},"deadline_s":5}),
                        )
                        .await
                }
                Ok(None) => Ok(Value::Null),
                Err(err) => Err(err.into()),
            }
        } else {
            Ok(Value::Null)
        };
        let cancelled = api.submit(command).await;
        return response(
            cancelled
                .and_then(|value| receipt.map(|receipt| json!({"guest":value,"stop":receipt}))),
        );
    }
    if matches!(&command, Command::Resume { .. }) {
        let result = api.submit(command).await;
        if result.is_ok() {
            api.paused.store(false, std::sync::atomic::Ordering::SeqCst);
        }
        return response(result);
    }
    let result = if let Command::CreativeRestore {
        turn,
        job_id,
        task_id,
        part_id,
    } = &command
    {
        restore_control::run(&api, turn, job_id, task_id, part_id).await
    } else if let Command::FabricAction {
        method,
        body,
        args,
        deadline_s,
    } = command
    {
        if api.paused.load(std::sync::atomic::Ordering::SeqCst) && method != "mc.stop" {
            Err("paused; resume before Fabric dispatch".into())
        } else if !method.starts_with("mc.")
            || body.len() > 80
            || !body.starts_with("h_")
            || !args.is_object()
            || !(1..=60).contains(&deadline_s)
        {
            Err("invalid Fabric action".into())
        } else if let Some(fabric) = &api.fabric {
            let result = fabric
                .call(
                    method,
                    json!({"body":body,"args":args,"deadline_s":deadline_s}),
                )
                .await;
            let _ = api.events.send(json!({"type":"fabric.receipt","data":match &result {Ok(v)=>v.clone(),Err(e)=>json!({"error":e})}}));
            result
        } else {
            Err("Fabric is not configured".into())
        }
    } else {
        api.submit(command).await
    };
    response(result)
}
async fn health(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    response(api.submit(Command::Health).await)
}
struct Owner {
    embedding: Embedding,
    flight: Flight,
    seq: u64,
    paused: bool,
    admission: std::sync::Arc<std::sync::atomic::AtomicBool>,
    telemetry: crate::telemetry::Shared,
    obs_sync: obs_sync::Tracker,
    skills: std::sync::Arc<std::sync::Mutex<crate::skills::Store>>,
}
impl Owner {
    fn reopen_if_latched(&mut self) -> Result<()> {
        if self.embedding.companion.is_none() {
            self.obs_sync.reset();
            self.embedding
                .handle(Request::Reopen { _id: Value::Null })?;
        }
        Ok(())
    }

    fn dispatch_product_event(
        &mut self,
        source: &str,
        kind: &str,
        correlation: &Value,
        payload: &Value,
    ) -> Result<Value> {
        if kind == "host.cancel" {
            self.obs_sync.reset();
        }
        self.seq += 1;
        let seq = self.seq;
        self.embedding.handle(Request::Event {
            _id: Value::Null,
            guest: "product".into(),
            event: json!({
                "source": source,
                "kind": kind,
                "seq": seq,
                "logical_time": seq,
                "correlation_id": correlation,
                "payload": payload,
            }),
        })
    }

    fn send_product_event_recoverable(
        &mut self,
        source: &str,
        kind: &str,
        correlation: &Value,
        payload: &Value,
        reset_on_error: bool,
        reset_on_pending: bool,
    ) -> Result<Value> {
        self.reopen_if_latched()?;
        match self.dispatch_product_event(source, kind, correlation, payload) {
            Ok(v) => Ok(v),
            Err(err)
                if reset_on_error
                    || (reset_on_pending
                        && err
                            .contains("pending guest events require explicit reconciliation")) =>
            {
                self.reopen_if_latched()?;
                self.obs_sync.reset();
                self.embedding
                    .handle(Request::ResetProduct { _id: Value::Null })?;
                self.dispatch_product_event(source, kind, correlation, payload)
            }
            Err(err) => {
                if crate::guests::product_highwater(&self.embedding.root).is_ok() {
                    let _ = self.reopen_if_latched();
                }
                Err(err)
            }
        }
    }

    fn command(&mut self, command: Command) -> Result<Value> {
        let (command, fence, metadata) = match command {
            Command::Ingress {
                turn,
                steer_turn,
                allow_new,
                allow_steer,
                text,
                fence,
                source,
                timing,
            } => {
                let resolved = {
                    let t = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
                    let current = t.ingress_fence()?;
                    if self.admission.load(std::sync::atomic::Ordering::SeqCst)
                        || !crate::telemetry::Telemetry::custody_matches(&current, &fence)
                    {
                        return Err("voice selection or turn changed; not admitted".into());
                    }
                    if let Some(target) = steer_turn {
                        Command::Steer { turn: target, text }
                    } else if allow_steer
                        && let Some(active) = current["active"].as_str().map(str::to_owned)
                    {
                        Command::Steer { turn: active, text }
                    } else if allow_new {
                        Command::Voice { turn, text }
                    } else {
                        return Err("active correlation_id required for steering".into());
                    }
                };
                (
                    resolved,
                    Some(fence),
                    json!({"source":source,"timing":timing}),
                )
            }
            command => (command, None, Value::Null),
        };
        match &command {
            Command::Pause { turn, .. } | Command::Stop { turn, .. } => {
                validate_turn(turn)?;
                // The HTTP path has already attempted physical Stop. Fence the
                // matching generation even if subsequent product cancel fails.
                self.flight.stop_turn(turn)?;
            }
            _ => (),
        }
        match command {
            Command::FactoryStep { request, reply } => {
                // Recoverable Factory errors must not consume Companion.
                self.embedding.companion.as_mut().ok_or("not booted")?.capability(request, reply)
            }
            Command::SkillInstall { skill, code } => {
                // Owner serialization covers revision preflight, blobs, guest commit,
                // and projection refresh. Blobs alone never constitute admission.
                let root = self.embedding.root.join("guests");
                let owner = self.embedding.companion.as_mut().ok_or("not booted")?;
                let index = owner.guest_host.skills_index(&root)?;
                let payload = crate::skill_memory::preflight(&index, crate::skill_memory::record(&skill)?)?;
                self.skills.lock().map_err(|_| "skills poisoned")?.admit_blobs(&skill, code.as_bytes())?;
                let seq = self.seq.checked_add(1).ok_or("sequence overflow")?;
                self.seq = seq;
                owner.guest_host.event(&root, "skills", json!({"source":crate::guests::USER,"seq":seq,
                    "logical_time":seq,"kind":"memory.command","correlation_id":&coglet_runtime::digest(skill.id().as_bytes())[..32],"payload":payload}))?;
                let index = owner.guest_host.skills_index(&root)?;
                self.skills.lock().map_err(|_| "skills poisoned")?.refresh(&index)?;
                Ok(json!({"source":"factory","result":{"status":"done","evidence":{"installed_skill_id":skill.id()}}}))
            }
            Command::ProductEvent {
                source,
                kind,
                correlation,
                payload,
            } => {
                if kind == "host.cancel" {
                    self.obs_sync.reset();
                }
                if kind == "world.observation" {
                    if let Some(wire) = payload["wire_json"]
                        .as_str()
                        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
                    {
                        let telemetry = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
                        if wire["method"] == "mc.state"
                            && (telemetry.selected.is_null()
                                || wire["params"]["body"] != telemetry.selected)
                        {
                            return Ok(json!({"ignored":"nonselected observation"}));
                        }
                        let (epoch, live) = (telemetry.selection_epoch, &telemetry.state);
                        self.obs_sync.record_if_live(&wire, epoch, live);
                    }
                }
                let result = self.reopen_if_latched().and_then(|()| {
                    if kind == "body.receipt" {
                        self.flush_before_receipt()?;
                    }
                    self.dispatch_product_event(&source, &kind, &correlation, &payload)
                });
                if result.is_err() && kind == "world.observation" {
                    self.obs_sync.reset();
                }
                if result.is_err() && crate::guests::product_highwater(&self.embedding.root).is_ok()
                {
                    let _ = self.reopen_if_latched();
                }
                result
            }
            Command::Health => {
                if self.embedding.companion.is_none() {
                    return Err("owner latched closed; explicit reopen required".into());
                }
                Ok(
                    json!({"revision":crate::REVISION,"state":"ready","pid":std::process::id(),"paused":self.paused}),
                )
            }
            Command::VoiceCapture { turn } => {
                validate_turn(&turn)?;
                Ok(json!({"voice": self.flight.barge_turn(&turn)?}))
            }
            Command::Flight { command } => self.flight.command(&command),
            Command::CreativeRestore { .. } => Err("restore must use the control endpoint".into()),
            Command::Guest { request } => {
                let request = serde_json::from_value(request).map_err(|e| e.to_string())?;
                if matches!(
                    request,
                    Request::ResetProduct { .. } | Request::Reopen { .. }
                ) {
                    self.obs_sync.reset();
                }
                self.embedding.handle(request)
            }
            Command::FabricAction { .. } => Err("Fabric action requires async adapter".into()),
            command => {
                let (turn, kind, payload) = match command {
                    Command::Chat { turn, text } | Command::Voice { turn, text } => {
                        if self.paused || self.admission.load(std::sync::atomic::Ordering::SeqCst) {
                            return Err("paused; resume before submitting a new turn".into());
                        }
                        // Custom endpoints may not serve the default Fast model.
                        // Opt them in only with an explicit Fast model override.
                        let configured =
                            |key| std::env::var(key).is_ok_and(|v| !v.trim().is_empty());
                        let fast = configured("CRAFTMAX_FAST_MODEL")
                            || (!configured("CRAFTMAX_MODEL_URL")
                                && !configured("OPENAI_BASE_URL")
                                && ["OPENAI_API_KEY", "CRAFTMAX_MODEL_KEY", "OPENROUTER_API_KEY"]
                                    .into_iter()
                                    .any(configured));
                        (
                            turn,
                            "user.request",
                            json!({"intent":text,"fast_concierge":fast}),
                        )
                    }
                    Command::Steer { turn, text } => {
                        // Fast decides whether steering interrupts the active flight.
                        let configured =
                            |key| std::env::var(key).is_ok_and(|v| !v.trim().is_empty());
                        let fast = configured("CRAFTMAX_FAST_MODEL")
                            || (!configured("CRAFTMAX_MODEL_URL")
                                && !configured("OPENAI_BASE_URL")
                                && ["OPENAI_API_KEY", "CRAFTMAX_MODEL_KEY", "OPENROUTER_API_KEY"]
                                    .into_iter()
                                    .any(configured));
                        (
                            turn,
                            "user.steer",
                            json!({"text":text,"fast_concierge":fast}),
                        )
                    }
                    Command::Pause { turn, .. } => {
                        self.paused = true;
                        (turn, "host.cancel", json!({}))
                    }
                    Command::Stop { turn, .. } => {
                        self.paused = true;
                        (turn, "host.cancel", json!({}))
                    }
                    Command::Resume { turn } => {
                        validate_turn(&turn)?;
                        self.paused = false;
                        return Ok(json!({"paused":false}));
                    }
                    _ => unreachable!(),
                };
                validate_turn(&turn)?;
                if payload
                    .get("intent")
                    .or_else(|| payload.get("text"))
                    .and_then(Value::as_str)
                    .is_some_and(|s| {
                        s.trim().is_empty()
                            || s.len() > 4096
                            || s.chars().any(|c| c.is_control() && c != '\n')
                    })
                {
                    return Err("text must contain 1..4096 bytes".into());
                }
                let mut payload = payload;
                if metadata.is_object() {
                    payload["source"] = metadata["source"].clone();
                    payload["timing"] = metadata["timing"].clone();
                }
                if matches!(kind, "user.request" | "user.steer") {
                    let index = self.embedding.companion.as_mut().ok_or("not booted")?
                        .guest_host.skills_index(&self.embedding.root.join("guests"))?;
                    let mut skills = self.skills.lock().map_err(|_| "skills poisoned")?;
                    skills.refresh(&index)?;
                    payload["memory_context_json"] = json!(skills.summary());
                    drop(skills);
                    let mut t = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
                    if let Some(fence) = &fence {
                        if self.admission.load(std::sync::atomic::Ordering::SeqCst)
                            || !crate::telemetry::Telemetry::custody_matches(
                                &t.ingress_fence()?,
                                fence,
                            )
                        {
                            return Err("voice selection or turn changed; not admitted".into());
                        }
                    }
                    if kind == "user.request" {
                        if !t.product["active"].is_null() {
                            return Err("busy; use steering for the active turn".into());
                        }
                        if t.product["requests"]
                            .as_array()
                            .is_some_and(|ids| ids.iter().any(|id| id == &turn))
                        {
                            return Err("turn already admitted; no replay".into());
                        }
                        let roster_has_state = t.connected
                            && t.bodies.as_array().is_some_and(|bodies| {
                                bodies.iter().any(|b| b["body"] == t.state["body"])
                            });
                        t.binding = if roster_has_state
                            && t.selected == t.state["body"]
                            && t.selected.is_string()
                        {
                            json!({"turn":turn,"body":t.state["body"],"owner":t.state["data"]["owner"],"session":t.session})
                        } else {
                            Value::Null
                        };
                    } else if t.product["active"]["correlation"] != turn
                        && t.product["settled"]["correlation"] != turn
                    {
                        return Err("steering correlation is not active or settled".into());
                    } else if payload["fast_concierge"] != true
                        && !self.paused
                        && !craftmax_minecraft_product::is_pure_stop(
                            payload["text"].as_str().unwrap_or(""),
                        )
                        && t.product["active"]["correlation"] == turn
                        && t.product["active"]["flight"]["op"]
                            .as_str()
                            .is_some_and(|op| {
                                !matches!(op, "mc.query" | "mc.stop" | "factory.request" | "skill.search" | "skill.read")
                            })
                    {
                        payload["admission_reply"] = json!("On it now.");
                    }
                    if let Some(snapshot) = t
                        .state
                        .pointer("/data/owner/snapshot")
                        .filter(|s| s.is_object())
                    {
                        payload["owner_snapshot_json"] = json!(snapshot.to_string());
                    }
                    if kind == "user.request" && t.connected && t.selected == t.state["body"] {
                        if let Some(body) = t
                            .bodies
                            .as_array()
                            .and_then(|bodies| bodies.iter().find(|b| b["body"] == t.state["body"]))
                        {
                            if let Some(ops) = body
                                .pointer("/data/capabilities/ops")
                                .filter(|s| s.is_array())
                            {
                                payload["advertised_ops"] = ops.clone();
                            }
                            let profile = if body
                                .pointer("/data/owner/data_class")
                                .and_then(Value::as_str)
                                != Some("adult")
                            {
                                "public-minor"
                            } else if body.pointer("/data/capabilities/creative")
                                == Some(&Value::Bool(true))
                                || body.pointer("/data/capabilities/creative-helper")
                                    == Some(&Value::Bool(true))
                            {
                                "creative-sandbox"
                            } else {
                                "survival"
                            };
                            payload["play_profile"] = json!(profile);
                        }
                    }
                }
                if matches!(kind, "user.request" | "user.steer") {
                    let (epoch, state) = {
                        let t = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
                        (t.selection_epoch, t.state.clone())
                    };
                    if !state.is_null() {
                        self.send_product_event_recoverable(
                            crate::guests::WORLD,
                            "world.observation",
                            &json!(turn),
                            &json!({"wire_json":crate::observation::wire(&state)}),
                            false,
                            kind == "user.request",
                        )?;
                        self.obs_sync.record(epoch, &state);
                    }
                }
                self.send_product_event_recoverable(
                    crate::guests::USER,
                    kind,
                    &json!(turn),
                    &payload,
                    kind == "host.cancel",
                    matches!(kind, "host.cancel" | "user.request"),
                )
            }
        }
    }
}
fn validate_turn(turn: &str) -> Result<()> {
    if turn.len() != 32
        || !turn
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        Err("turn must be 32 lowercase hex characters".into())
    } else {
        Ok(())
    }
}
fn publish(
    events: &broadcast::Sender<Value>,
    telemetry: &crate::telemetry::Shared,
    result: &Result<Value>,
) {
    let Ok(mut projection) = telemetry.lock() else {
        return;
    };
    let mut emit = |kind: &str, data: Value| {
        let _ = events.send(projection.retain(kind, data));
    };
    emit(
        "event",
        match result {
            Ok(v) => v.clone(),
            Err(e) => json!({"error":e}),
        },
    );
    if let Ok(value) = result {
        let journal = &value["committed"]["journal"];
        if !journal.is_null() {
            emit("spend", json!({"usage":journal["usage"],"cost_usd":null}));
            for event in journal["events"].as_array().into_iter().flatten() {
                if event["source"] == crate::guests::USER
                    && matches!(event["kind"].as_str(), Some("user.request" | "user.steer"))
                {
                    emit(
                        "chat",
                        json!({"id":event["correlation_id"],"role":"user","text":event["payload"].get("intent").or_else(||event["payload"].get("text"))}),
                    );
                }
            }
            for action in journal["actions"].as_array().into_iter().flatten() {
                let kind = match action["capability"].as_str() {
                    Some("memory.command") => "memory",
                    Some("product.thought" | "product.report" | "minecraft.act") => "build-plan",
                    _ => "action",
                };
                let mut projection = action.clone();
                if kind == "build-plan" {
                    if let Some(args) = action["args"]["args_json"]
                        .as_str()
                        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
                        .filter(Value::is_object)
                    {
                        projection["args"]["parsed_args"] = args.clone();
                        if args.get("plan").is_some()
                            || args.get("voxels").is_some()
                            || args.get("preview").is_some()
                        {
                            projection["args"]["plan"] = args.get("plan").cloned().unwrap_or(args);
                        }
                    }
                }
                emit(kind, projection);
            }
            projection.publish_undo_if_report(events, journal);
        }
    }
}

pub fn run(args: &[OsString]) -> Result<()> {
    if args.len() != 2 {
        return Err("usage: --daemon STATE_ROOT 127.0.0.1:PORT".into());
    }
    let root = PathBuf::from(&args[0]);
    let addr: SocketAddr = args[1]
        .to_str()
        .ok_or("invalid listen address")?
        .parse()
        .map_err(|_| "invalid listen address")?;
    if !addr.ip().is_loopback() {
        return Err("daemon binds loopback only".into());
    }
    let telemetry = crate::telemetry::Telemetry::open(&root)?;
    let skills = std::sync::Arc::new(std::sync::Mutex::new(crate::skills::Store::open()?));
    let owner_skills = skills.clone();
    let (skill_cancel, _) = tokio::sync::watch::channel(0u64);
    let pump_root = root.clone();
    let owner_telemetry = telemetry.clone();
    let (effects_tx, effects_rx) = mpsc::unbounded_channel();
    let (events, _) = broadcast::channel(256);
    let (tx, mut rx) = crate::mailbox::channel::<Work>();
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    let owner_events = events.clone();
    let paused = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let admission = paused.clone();
    // NativeEngine is thread-affine. Construct, use and drop all runtime state on
    // this thread; only bounded typed messages cross into the HTTP runtime.
    let owner = std::thread::Builder::new()
        .name("coglet-owner".into())
        .spawn(move || {
            let mut embedding = Embedding::new(root);
            let boot = crate::guests::product_highwater(&embedding.root).and_then(|seq| {
                embedding
                    .handle(Request::Boot { _id: Value::Null })
                    .and_then(|_| {
                        let history = crate::guests::product_history(&embedding.root)?;
                        owner_telemetry
                            .lock()
                            .map_err(|_| "inspection poisoned")?
                            .recover(&history)?;
                        Ok(seq)
                    })
            });
            let seq = match boot {
                Ok(seq) => seq,
                Err(error) => {
                    let _ = ready_tx.send(Err(error));
                    return;
                }
            };
            if let Some(companion) = &embedding.companion {
                if let Ok(mut t) = owner_telemetry.lock() {
                    t.factory_path = Some(companion.db.path().to_owned());
                }
            }
            let _ = ready_tx.send(Ok::<_, String>(()));
            let mut owner = Owner {
                embedding,
                flight: Flight::default(),
                seq,
                paused: false,
                admission,
                telemetry: owner_telemetry.clone(),
                obs_sync: Default::default(),
                skills: owner_skills,
            };
            loop {
                for result in owner.flight.fire_timers() {
                    publish(&owner_events, &owner_telemetry, &result);
                    if result.is_err() {
                        return; // Never spin or retry uncertain timer effects.
                    }
                }
                let work = match owner.flight.next_timer_delay() {
                    Some(delay) => {
                        match rx.recv_deadline(Some(std::time::Instant::now() + delay)) {
                            Ok(work) => Some(work),
                            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
                            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => None,
                        }
                    }
                    None => rx.blocking_recv(), // Zero idle polling/inference.
                };
                let Some(work) = work else { break };
                let result = owner.command(work.command);
                let result = result.and_then(|v| {
                    let journal = &v["committed"]["journal"];
                    if v["guest"] == "product" && !journal.is_null() {
                        owner_telemetry
                            .lock()
                            .map_err(|_| "inspection poisoned")?
                            .committed(journal)?;
                        let _ = effects_tx.send(journal.clone());
                    }
                    Ok(v)
                });
                publish(&owner_events, &owner_telemetry, &result);
                let _ = work.reply.send(result);
            }
        })
        .map_err(|e| e.to_string())?;
    ready_rx
        .recv()
        .map_err(|_| "owner failed during startup")??;
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let rt = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    let result=rt.block_on(async move {
        let mut projection_events = events.subscribe();
        let projection_telemetry = telemetry.clone();
        tokio::spawn(async move {
            loop {
                match projection_events.recv().await {
                    Ok(event) if event["type"] == "fabric.disconnected" => {
                        if let Ok(mut telemetry) = projection_telemetry.lock() { telemetry.disconnected(); }
                    },
                    Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => (),
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        });
        let fabric=match std::env::var("CRAFTMAX_FABRIC_URL") {
            Ok(url)=> {
                let file=std::env::var("ADAPTER_TOKEN_FILE").map_err(|_| "ADAPTER_TOKEN_FILE required")?;
                let token=std::fs::read_to_string(file).map_err(|_| "cannot read adapter token file")?;
                Some(Fabric::connect(&url,token.trim().into(),events.clone(),telemetry.clone(),paused.clone()).await?)
            }
            Err(_)=>None,
        };
        let rcon = crate::rcon::RconHud::from_env();
        let listener=tokio::net::TcpListener::bind(addr).await.map_err(|e| e.to_string())?;
        let actual=listener.local_addr().map_err(|e| e.to_string())?;
        let (face,face_host)=face::start(&pump_root,&telemetry,&events,rcon.clone()).await?;
        let face_pairing=telemetry.lock().map(|t|t.face_pairing.clone()).unwrap_or_default();
        let api=Api { skills, skill_cancel, face, settings: settings::SettingsStore::open(&pump_root), tx, events:events.clone(), fabric:fabric.clone(), rcon, last_hud_partial: Default::default(), authority:actual.to_string(), paused:paused.clone(), control:Default::default(), telemetry:telemetry.clone() };
        face::sync_hud(&api);
        if let Some((host,inbound))=face_host { face::spawn(api.clone(),host,inbound); }
        face::spawn_domain(api.clone());
        tokio::spawn(crate::product_loop::observe(api.clone(),events.subscribe(),telemetry.clone()));
        tokio::spawn(crate::product_loop::pump(api.clone(),pump_root,effects_rx,telemetry,paused,fabric));
        let app=Router::new().route("/health",get(health)).route("/api/command",post(command))
            .route("/api/settings",get(settings::get_settings).post(settings::post_settings).layer(DefaultBodyLimit::max(8192)))
            .route("/api/helper",post(ingress::helper)).route("/api/voice/hud",post(ingress::hud))
            .route("/api/voice/stt",post(ingress::stt).layer(DefaultBodyLimit::max(24_000_000)))
            .route("/api/voice/pcm",post(pcm::stream).layer(DefaultBodyLimit::disable()))
            .route("/api/habit",post(habit::habit))
            .route("/api/presence",get(face::presence)).route("/api/presence/probe",post(face::probe)).route("/api/voice/tts",post(face::tts)).route("/api/overview",get(ingress::overview)).route("/api/trace",get(ingress::trace)).route("/api/chat",post(ingress::chat)).route("/api/stream",get(stream::stream)).layer(DefaultBodyLimit::max(32768)).with_state(api);
        let mut ready=json!({"state":"ready","listen":actual.to_string(),"pid":std::process::id(),"revision":crate::REVISION});
        if !face_pairing.is_null() { ready["face_pairing"]=face_pairing; }
        println!("{ready}");
        use std::io::Write;
        std::io::stdout().flush().map_err(|e| e.to_string())?;
        axum::serve(listener,app).await.map_err(|e| e.to_string())
    });
    // HTTP owns the only senders; dropping it closes the worker mailbox.
    drop(rt);
    let _ = owner.join();
    result
}
