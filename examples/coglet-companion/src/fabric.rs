//! Direct CraftMax Fabric WebSocket JSON-RPC. No child process, retries or replay.
use crate::Result;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::tungstenite::{Message, protocol::WebSocketConfig};

type Call = (
    String,
    Value,
    oneshot::Sender<Result<Value>>,
    tokio::time::Instant,
);
#[derive(Clone)]
pub(crate) struct Fabric {
    tx: mpsc::Sender<Call>,
    controls: mpsc::Sender<Call>,
}
impl Fabric {
    pub async fn connect(
        url: &str,
        token: String,
        events: broadcast::Sender<Value>,
        telemetry: crate::telemetry::Shared,
        paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    ) -> Result<Self> {
        // The adapter owns authorization, claim checks, deadlines and materials.
        // Local plaintext is intentional; remote adapters must use their TLS path.
        let destination = url::Url::parse(url).map_err(|_| "invalid Fabric URL")?;
        if destination.scheme() != "ws"
            || !destination.username().is_empty()
            || destination.password().is_some()
            || !matches!(
                destination.host_str(),
                Some("127.0.0.1" | "localhost" | "[::1]")
            )
        {
            return Err("Fabric URL must be a loopback ws endpoint".into());
        }
        let config = WebSocketConfig::default().max_message_size(Some(1_048_576));
        let (socket, _) = tokio::time::timeout(
            Duration::from_secs(5),
            tokio_tungstenite::connect_async_with_config(url, Some(config), false),
        )
        .await
        .map_err(|_| "Fabric connect timeout")?
        .map_err(|e| e.to_string())?;
        Self::attach(socket, url, token, events, telemetry, paused).await
    }
    pub(crate) async fn attach<
        S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static,
    >(
        mut socket: tokio_tungstenite::WebSocketStream<S>,
        url: &str,
        token: String,
        events: broadcast::Sender<Value>,
        telemetry: crate::telemetry::Shared,
        paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    ) -> Result<Self> {
        socket
            .send(Message::Text(
                json!({"jsonrpc":"2.0","id":"hello","method":"hello",
            "params":{"version":"0.1","token":token,"extensions":["owner_snapshot_v1","world_identity_v1"]}})
                .to_string()
                .into(),
            ))
            .await
            .map_err(|e| e.to_string())?;
        // Do not expose the token or echo the hello request into telemetry.
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let frame = socket
                    .next()
                    .await
                    .ok_or("Fabric closed during hello")?
                    .map_err(|e| e.to_string())?;
                if let Message::Text(text) = frame {
                    let v: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
                    if v["id"] == "hello" {
                        if v.get("error").is_some() || !v["result"].is_object() {
                            return Err("Fabric hello refused".into());
                        }
                        {
                            let mut t = telemetry.lock().map_err(|_| "inspection poisoned")?;
                            t.connected = true;
                            t.workspace = json!({"adapterUrl":url,"tokenFingerprint":coglet_runtime::digest(token.as_bytes()),"version":v["result"]["version"]});
                            t.session = v["result"]["session"].clone();
                            t.bodies = v["result"]["bodies"].clone();
                        }
                        return Ok::<_, String>(());
                    }
                }
            }
        })
        .await
        .map_err(|_| "Fabric hello timeout")??;
        let (tx, mut rx) = mpsc::channel::<Call>(32);
        let (controls, mut control_rx) = mpsc::channel::<Call>(32);
        tokio::spawn(async move {
            let mut n = 0u64;
            let mut pending = std::collections::BTreeMap::new();
            let mut captures = std::collections::BTreeMap::new();
            let mut operations =
                std::collections::BTreeMap::<String, (String, Value, Value)>::new();
            loop {
                tokio::select! {
                    call = async {
                        tokio::select! {
                            biased;
                            c = control_rx.recv() => c,
                            c = rx.recv() => c,
                        }
                    } => {
                        let Some((method, mut params, reply, deadline)) = call else { break };
                        // A caller whose absolute deadline expired must not leave
                        // queued work that dispatches later with fresh authority.
                        if reply.is_closed() || tokio::time::Instant::now() >= deadline { continue; }
                        if pending.len() >= 64 || (method != "mc.stop" && pending.len() >= 32) { let _ = reply.send(Err("Fabric pending limit".into())); continue; }
                        let restore = params.as_object_mut().and_then(|p|p.remove("_restore_fence"));
                        if let Some(expected) = &restore {
                            if !paused.load(std::sync::atomic::Ordering::SeqCst) || !telemetry.lock().map(|t|crate::creative_undo::fenced(&t,expected)).unwrap_or(false) {
                                let _=reply.send(Err("restore dispatch fenced".into())); continue;
                            }
                        }
                        let part = params["args"].as_object_mut().and_then(|p|p.remove("_undo_part"));
                        if method == "mc.stop" && restore.is_none() {
                            if let Ok(mut t) = telemetry.lock() {
                                if params["body"] == t.selected { t.selection_epoch += 1; }
                            }
                        }
                        let no_undo_capture = params.as_object_mut().and_then(|p| p.remove("_no_undo_capture")).is_some_and(|v| v == true);
                        let capture = if restore.is_none() && !no_undo_capture && matches!(method.as_str(),"mc.place"|"mc.dig"|"mc.fill_area"|"mc.clear_area"|"mc.blueprint") {
                            telemetry.lock().ok().and_then(|t| {
                                let body=&params["body"];
                                let action=&params["_product_action"];
                                if !crate::creative_undo::creative(&t,body) || action.is_null() {return None;}
                                Some(crate::creative_undo::Capture::new(crate::creative_undo::scope(&t,body),
                                    json!({"job":t.product["active"]["correlation"],"task":t.binding["turn"],
                                        "part":part.unwrap_or_else(||json!("Build"))}),
                                    &t.state["data"]["scan"]))
                            })
                        } else {None};
                        let follow_intent = params.as_object_mut().and_then(|p| p.remove("_follow_intent"));
                        if let Some(action)=params.as_object_mut().and_then(|p|p.remove("_product_action")) {
                            let (authorized, superseded) = telemetry
                                .lock()
                                .map(|t| {
                                    let sup = t.product["active"]["flight"]["superseded"] == true;
                                    let ok = t.action_authorized(&action)
                                        && follow_intent.as_ref().is_none_or(|intent| {
                                            t.product["active"]["intent"] == *intent
                                        });
                                    (ok, sup)
                                })
                                .unwrap_or((false, false));
                            if superseded {
                                let _ = reply.send(Err("product dispatch superseded".into()));
                                continue;
                            }
                            if !authorized || paused.load(std::sync::atomic::Ordering::SeqCst) {
                                let _ = reply.send(Err("product dispatch fenced".into()));
                                continue;
                            }
                        }
                        n += 1;
                        let id = format!("daemon-{}-{n}",std::process::id());
                        let frame = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params});
                        // Sync the dispatch attempt before crossing the adapter boundary.
                        let (call_body, call_args) = (params["body"].clone(), params["args"].clone());
                        let recorded=telemetry.lock().map_err(|_|"inspection poisoned".to_string()).and_then(|mut t|t.trace_call("dispatch-attempt",&json!(id),&json!(method),Value::Null,"daemon",Value::Null,&call_body,&call_args));
                        if recorded.is_err() {let _=reply.send(Err("trace unavailable; not dispatched".into()));continue;}
                        if reply.is_closed() || tokio::time::Instant::now() >= deadline { continue; }
                        if let Some(capture)=capture { captures.insert(id.clone(),capture); }
                        operations.insert(id.clone(),(method,call_body,call_args));
                        if socket.send(Message::Text(frame.to_string().into())).await.is_err() {
                            let _ = reply.send(Err("Fabric disconnected; effects uncertain".into())); break;
                        }
                        pending.insert(id, reply);
                    }
                    frame = socket.next() => {
                        match frame {
                            Some(Ok(Message::Text(text))) => {
                                let Ok(v) = serde_json::from_str::<Value>(&text) else { break };
                                if v["jsonrpc"] != "2.0" { break; }
                                if let Some(id) = v["id"].as_str() {
                                    if let Some(reply) = pending.remove(id) {
                                        if let Some(capture)=captures.remove(id) {
                                            if let Ok(mut t)=telemetry.lock() {
                                                t.undo.record(capture,&v);
                                                t.publish_undo(&events);
                                            }
                                        }
                                        let (op,call_body,call_args)=operations.remove(id).unwrap_or((String::new(),Value::Null,Value::Null));
                                        let status=v.pointer("/result/result/status").or_else(||v.pointer("/result/status")).cloned().unwrap_or(Value::Null);
                                        let saved=telemetry.lock().map_err(|_|"inspection poisoned".to_string()).and_then(|mut t|t.trace_call("result",&json!(id),&json!(op),status,"adapter",v.clone(),&call_body,&call_args));
                                        let _ = reply.send(saved.map(|_|v));
                                    }
                                } else {
                                    if let Ok(mut t)=telemetry.lock(){
                                        let before = crate::creative_undo::fence(&t);
                                        t.wire(&v);
                                        if before != crate::creative_undo::fence(&t) || matches!(v["method"].as_str(), Some("body.appeared" | "body.gone" | "body.vanished")) {
                                            t.publish_undo(&events);
                                        }

                                    }
                                    let _ = events.send(json!({"type":"fabric.event","data":v}));
                                }
                            }
                            Some(Ok(Message::Ping(bytes))) => { if socket.send(Message::Pong(bytes)).await.is_err() { break; } }
                            Some(Ok(Message::Pong(_))) => (),
                            _ => break,
                        }
                    }
                }
            }
            if let Ok(mut t) = telemetry.lock() {
                t.disconnected();
            }
            for (_, reply) in pending {
                let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
            }
            let _ =
                events.send(json!({"type":"fabric.disconnected","data":{"effects":"uncertain"}}));
        });
        Ok(Self { tx, controls })
    }
    pub async fn call(&self, method: String, params: Value) -> Result<Value> {
        self.call_until(
            method,
            params,
            tokio::time::Instant::now() + Duration::from_secs(65),
        )
        .await
    }
    pub async fn call_until(
        &self,
        method: String,
        params: Value,
        deadline: tokio::time::Instant,
    ) -> Result<Value> {
        let (tx, rx) = oneshot::channel();
        let queue = if method == "mc.stop" {
            &self.controls
        } else {
            &self.tx
        };
        queue
            .try_send((method, params, tx, deadline))
            .map_err(|_| "Fabric unavailable or queue full")?;
        tokio::time::timeout_at(deadline, rx)
            .await
            .map_err(|_| "Fabric deadline; effects uncertain (not retried)")?
            .map_err(|_| "Fabric disconnected; effects uncertain")?
    }
}
