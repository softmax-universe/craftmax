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
    Chat {
        turn: String,
        text: String,
    },
    /// Final ASR text, not raw audio. Existing voice session/clean endpoints remain available.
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
struct Api {
    tx: mpsc::Sender<Work>,
    events: broadcast::Sender<Value>,
    fabric: Option<Fabric>,
    authority: String,
    paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    control: std::sync::Arc<tokio::sync::Mutex<()>>,
}
impl Api {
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
}
impl Owner {
    fn command(&mut self, command: Command) -> Result<Value> {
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
                    .is_some_and(|s| s.trim().is_empty() || s.len() > 4096)
                {
                    return Err("text must contain 1..4096 bytes".into());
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
                    .map(|_| seq)
            });
            let seq = match boot {
                Ok(seq) => seq,
                Err(error) => {
                    let _ = ready_tx.send(Err(error));
                    return;
                }
            };
            let _ = ready_tx.send(Ok::<_, String>(()));
            let mut owner = Owner {
                embedding,
                flight: Flight::default(),
                seq,
                paused: false,
                admission,
            };
            // This small runtime only waits on the mailbox/deadline. All native
            // engine operations stay on this dedicated thread, outside block_on.
            let clock = tokio::runtime::Builder::new_current_thread()
                .enable_time()
                .build()
                .expect("owner clock runtime");
            loop {
                for result in owner.flight.fire_timers() {
                    publish(&owner_events, &result);
                    if result.is_err() {
                        return; // Never spin or retry uncertain timer effects.
                    }
                }
                let work = match owner.flight.next_timer_delay() {
                    Some(delay) => match clock
                        .block_on(async { tokio::time::timeout(delay, rx.recv()).await })
                    {
                        Ok(work) => work,
                        Err(_) => continue,
                    },
                    None => rx.blocking_recv(), // Zero idle polling/inference.
                };
                let Some(work) = work else { break };
                let result = owner.command(work.command);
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
                Some(Fabric::connect(&url,token.trim().into(),events.clone()).await?)
            }
            Err(_)=>None,
        };
        let listener=tokio::net::TcpListener::bind(addr).await.map_err(|e| e.to_string())?;
        let actual=listener.local_addr().map_err(|e| e.to_string())?;
        let api=Api { tx, events, fabric, authority:actual.to_string(), paused, control:Default::default() };
        let app=Router::new().route("/health",get(health)).route("/api/command",post(command))
            .route("/api/stream",get(stream)).layer(DefaultBodyLimit::max(32768)).with_state(api);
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
