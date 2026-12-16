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

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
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
    /// Final ASR text, not raw audio. Existing voice session/clean endpoints remain available.
    Voice {
        turn: String,
        text: String,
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
    Health,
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
    telemetry: crate::telemetry::Shared,
    tx: mpsc::Sender<Work>,
    events: broadcast::Sender<Value>,
    fabric: Option<Fabric>,
    authority: String,
    paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    control: std::sync::Arc<tokio::sync::Mutex<()>>,
}
impl Api {
    pub(crate) async fn product_event(
        &self,
        source: &str,
        kind: &str,
        correlation: Value,
        payload: Value,
    ) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(Work {
                command: Command::ProductEvent {
                    source: source.into(),
                    kind: kind.into(),
                    correlation,
                    payload,
                },
                reply,
            })
            .await
            .map_err(|_| "daemon owner unavailable")?;
        rx.await
            .map_err(|_| "daemon owner exited; effects uncertain")?
    }

    async fn submit(&self, command: Command) -> Result<Value> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .try_send(Work { command, reply })
            .map_err(|_| "daemon busy or unavailable")?;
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
        let receipt = if let Some(fabric) = &api.fabric {
            if let Some(body) = body
                .as_deref()
                .filter(|b| b.starts_with("h_") && b.len() <= 80)
            {
                fabric
                    .call(
                        "mc.stop".into(),
                        json!({"body":body,"args":{},"deadline_s":5}),
                    )
                    .await
            } else {
                Err("body required to stop configured Fabric adapter".into())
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
    let result = if let Command::FabricAction {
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
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Chat {
    text: String,
    #[serde(default)]
    steering: Option<bool>,
    correlation_id: Option<String>,
}
async fn chat(State(api): State<Api>, headers: HeaderMap, Json(chat): Json<Chat>) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let active = api.telemetry.lock().ok().and_then(|t| {
        t.product["active"]["correlation"]
            .as_str()
            .map(str::to_owned)
    });
    let steering = chat.steering.unwrap_or(active.is_some());
    let correlation = if steering {
        chat.correlation_id.or_else(|| {
            api.telemetry.lock().ok().and_then(|t| {
                t.product["active"]["correlation"]
                    .as_str()
                    .map(str::to_owned)
            })
        })
    } else {
        chat.correlation_id.or_else(|| {
            use std::io::Read;
            let mut bytes = [0; 16];
            std::fs::File::open("/dev/urandom")
                .and_then(|mut f| f.read_exact(&mut bytes))
                .ok()
                .map(|_| hex::encode(bytes))
        })
    };
    let Some(turn) = correlation else {
        return response(Err("active correlation_id required for steering".into()));
    };
    let command = if steering {
        Command::Steer {
            turn: turn.clone(),
            text: chat.text,
        }
    } else {
        Command::Chat {
            turn: turn.clone(),
            text: chat.text,
        }
    };
    match api.submit(command).await {
        Ok(_) => Json(json!({"ok":true,"accepted":true,"steering":steering,"correlation_id":turn}))
            .into_response(),
        Err(e) => response(Err(e)),
    }
}
async fn overview(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|t| t.overview())
    {
        Ok(v) => Json(v).into_response(),
        Err(e) => response(Err(e)),
    }
}
async fn trace(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|t| t.traces())
    {
        Ok(v) => Json(v).into_response(),
        Err(e) => response(Err(e)),
    }
}
async fn health(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    response(api.submit(Command::Health).await)
}
async fn stream(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    // Subscribe before snapshot: no live frame can be lost during snapshot delivery.
    let rx = api.events.subscribe();
    let first = futures_util::stream::once(async {
        Ok::<_, Infallible>(
            Event::default().event("snapshot").data(
                json!({"revision":crate::REVISION,"pid":std::process::id(),"mode":"resident"})
                    .to_string(),
            ),
        )
    });
    let live = BroadcastStream::new(rx).map(|item| {
        let value = item.unwrap_or_else(|_| json!({"type":"stream.gap","data":{"resync":true}}));
        Ok::<_, Infallible>(
            Event::default()
                .event(value["type"].as_str().unwrap_or("event"))
                .data(value.to_string()),
        )
    });
    Sse::new(first.chain(live))
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)))
        .into_response()
}

struct Owner {
    embedding: Embedding,
    flight: Flight,
    seq: u64,
    paused: bool,
    admission: std::sync::Arc<std::sync::atomic::AtomicBool>,
    telemetry: crate::telemetry::Shared,
}
impl Owner {
    fn command(&mut self, command: Command) -> Result<Value> {
        match &command {
            Command::Pause { turn, .. } | Command::Stop { turn, .. } => validate_turn(turn)?,
            _ => (),
        }
        match command {
            Command::ProductEvent {
                source,
                kind,
                correlation,
                payload,
            } => {
                self.seq += 1;
                self.embedding.handle(Request::Event{_id:Value::Null,guest:"product".into(),event:json!({"source":source,"kind":kind,"seq":self.seq,"logical_time":self.seq,"correlation_id":correlation,"payload":payload})})
            }
            Command::Health => {
                if self.embedding.companion.is_none() {
                    return Err("owner latched closed; explicit reopen required".into());
                }
                Ok(
                    json!({"revision":crate::REVISION,"state":"ready","pid":std::process::id(),"paused":self.paused}),
                )
            }
            Command::Flight { command } => self.flight.command(&command),
            Command::Guest { request } => self
                .embedding
                .handle(serde_json::from_value(request).map_err(|e| e.to_string())?),
            Command::FabricAction { .. } => Err("Fabric action requires async adapter".into()),
            command => {
                let (turn, kind, payload) = match command {
                    Command::Chat { turn, text } | Command::Voice { turn, text } => {
                        if self.paused || self.admission.load(std::sync::atomic::Ordering::SeqCst) {
                            return Err("paused; resume before submitting a new turn".into());
                        }
                        (turn, "user.request", json!({"intent":text}))
                    }
                    Command::Steer { turn, text } => (turn, "user.steer", json!({"text":text})),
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
                if matches!(kind, "user.request" | "user.steer") {
                    let mut t = self.telemetry.lock().map_err(|_| "inspection poisoned")?;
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
                        let selected = std::env::var("CRAFTMAX_BODY").ok();
                        let roster_has_state = t.connected
                            && t.bodies.as_array().is_some_and(|bodies| {
                                bodies.iter().any(|b| b["body"] == t.state["body"])
                            });
                        let single = t.bodies.as_array().is_some_and(|b| b.len() == 1);
                        t.binding = if roster_has_state
                            && (single
                                || selected.as_deref() == t.state["body"].as_str()
                                    && selected.is_some())
                        {
                            json!({"turn":turn,"body":t.state["body"],"owner":t.state["data"]["owner"],"session":t.session})
                        } else {
                            Value::Null
                        };
                    } else if t.product["active"]["correlation"] != turn
                        && t.product["settled"]["correlation"] != turn
                    {
                        return Err("steering correlation is not active or settled".into());
                    }
                    if let Some(snapshot) = t
                        .state
                        .pointer("/data/owner/snapshot")
                        .filter(|s| s.is_object())
                    {
                        payload["owner_snapshot_json"] = json!(snapshot.to_string());
                    }
                    if kind == "user.request" {
                        if let Some(ops) = t
                            .state
                            .pointer("/data/capabilities/ops")
                            .filter(|s| s.is_array())
                        {
                            payload["advertised_ops"] = ops.clone();
                        }
                    }
                }
                if kind == "user.request" {
                    let state = self
                        .telemetry
                        .lock()
                        .map_err(|_| "inspection poisoned")?
                        .state
                        .clone();
                    if !state.is_null() {
                        self.seq += 1;
                        self.embedding.handle(Request::Event{_id:Value::Null,guest:"product".into(),event:json!({"source":"surface:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"world.observation","seq":self.seq,"logical_time":self.seq,"correlation_id":turn,"payload":{"wire_json":json!({"jsonrpc":"2.0","method":"mc.state","params":state}).to_string()}})})?;
                    }
                }
                self.seq += 1;
                self.embedding.handle(Request::Event {
                    _id: Value::Null,
                    guest: "product".into(),
                    event: json!({"source":crate::guests::USER,"kind":kind,"seq":self.seq,
                        "logical_time":self.seq,"correlation_id":turn,"payload":payload}),
                })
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
fn publish(events: &broadcast::Sender<Value>, result: &Result<Value>) {
    let _ = events.send(
        json!({"type":"event","data":match result {Ok(v)=>v.clone(),Err(e)=>json!({"error":e})}}),
    );
    if let Ok(value) = result {
        let journal = &value["committed"]["journal"];
        if !journal.is_null() {
            let _ = events
                .send(json!({"type":"spend","data":{"usage":journal["usage"],"cost_usd":null}}));
            for action in journal["actions"].as_array().into_iter().flatten() {
                let kind = match action["capability"].as_str() {
                    Some("memory.command") => "memory",
                    Some("product.thought" | "product.report" | "minecraft.act") => "build-plan",
                    _ => "action",
                };
                let _ = events.send(json!({"type":kind,"data":action}));
            }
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
    let pump_root = root.clone();
    let owner_telemetry = telemetry.clone();
    let (effects_tx, effects_rx) = mpsc::unbounded_channel();
    let (events, _) = broadcast::channel(256);
    let (tx, mut rx) = mpsc::channel::<Work>(32);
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
            };
            while let Some(work) = rx.blocking_recv() {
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
                publish(&owner_events, &result);
                let _ = work.reply.send(result);
            }
        })
        .map_err(|e| e.to_string())?;
    ready_rx
        .recv()
        .map_err(|_| "owner failed during startup")??;
    let rt = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    let result=rt.block_on(async move {
        let fabric=match std::env::var("CRAFTMAX_FABRIC_URL") {
            Ok(url)=> {
                let file=std::env::var("ADAPTER_TOKEN_FILE").map_err(|_| "ADAPTER_TOKEN_FILE required")?;
                let token=std::fs::read_to_string(file).map_err(|_| "cannot read adapter token file")?;
                Some(Fabric::connect(&url,token.trim().into(),events.clone(),telemetry.clone(),paused.clone()).await?)
            }
            Err(_)=>None,
        };
        let listener=tokio::net::TcpListener::bind(addr).await.map_err(|e| e.to_string())?;
        let actual=listener.local_addr().map_err(|e| e.to_string())?;
        let api=Api { tx, events:events.clone(), fabric:fabric.clone(), authority:actual.to_string(), paused:paused.clone(), control:Default::default(), telemetry:telemetry.clone() };
        tokio::spawn(crate::product_loop::observe(api.clone(),events.subscribe(),telemetry.clone()));
        tokio::spawn(crate::product_loop::pump(api.clone(),pump_root,effects_rx,telemetry,paused,fabric));
        let app=Router::new().route("/health",get(health)).route("/api/command",post(command))
            .route("/api/overview",get(overview)).route("/api/trace",get(trace)).route("/api/chat",post(chat)).route("/api/stream",get(stream)).layer(DefaultBodyLimit::max(32768)).with_state(api);
        println!("{}",json!({"state":"ready","listen":actual.to_string(),"pid":std::process::id(),"revision":crate::REVISION}));
        use std::io::Write;
        std::io::stdout().flush().map_err(|e| e.to_string())?;
        axum::serve(listener,app).await.map_err(|e| e.to_string())
    });
    // HTTP owns the only senders; dropping it closes the worker mailbox.
    drop(rt);
    let _ = owner.join();
    result
}
