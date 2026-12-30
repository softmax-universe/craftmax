//! Direct CraftMax Fabric WebSocket JSON-RPC. No child process, retries or replay.
use crate::Result;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{future::Future, time::Duration};
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::{
    WebSocketStream,
    tungstenite::{Message, protocol::WebSocketConfig},
};

// Retired calls no longer occupy admission slots. Keep only a bounded tail for
// real late trace/undo receipts; eviction is not confirmation of any effects.
const MAX_LATE_RECEIPTS: usize = 256;
const REAP_INTERVAL: Duration = Duration::from_millis(25);
const PING_INTERVAL: Duration = Duration::from_secs(10);
const SILENCE_TIMEOUT: Duration = Duration::from_secs(25);
const INITIAL_RECONNECT_DELAY: Duration = Duration::from_millis(1500);
const MAX_RECONNECT_DELAY: Duration = Duration::from_secs(5);

type Call = (
    String,
    Value,
    oneshot::Sender<Result<Value>>,
    tokio::time::Instant,
);
type WsStream = WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

#[derive(Clone)]
pub(crate) struct Fabric {
    tx: mpsc::Sender<Call>,
    controls: mpsc::Sender<Call>,
}

enum SessionOutcome {
    SocketEnded,
    ChannelsClosed,
}

fn validate_url(url: &str) -> Result<()> {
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
    Ok(())
}

async fn dial_ws(url: &str) -> Result<WsStream> {
    let config = WebSocketConfig::default().max_message_size(Some(1_048_576));
    let (socket, _) = tokio::time::timeout(
        Duration::from_secs(5),
        tokio_tungstenite::connect_async_with_config(url, Some(config), false),
    )
    .await
    .map_err(|_| "Fabric connect timeout")?
    .map_err(|e| e.to_string())?;
    Ok(socket)
}

async fn handshake_hello<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>(
    socket: &mut WebSocketStream<S>,
    url: &str,
    token: &str,
    telemetry: &crate::telemetry::Shared,
) -> Result<()> {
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
    .map_err(|_| "Fabric hello timeout")?
}

async fn dial_and_hello(
    url: &str,
    token: &str,
    telemetry: &crate::telemetry::Shared,
) -> Result<WsStream> {
    let mut socket = dial_ws(url).await?;
    handshake_hello(&mut socket, url, token, telemetry).await?;
    Ok(socket)
}

async fn next_call(
    control_rx: &mut mpsc::Receiver<Call>,
    rx: &mut mpsc::Receiver<Call>,
) -> Option<Call> {
    let mut control_open = true;
    let mut rx_open = true;
    loop {
        tokio::select! {
            biased;
            c = control_rx.recv(), if control_open => match c {
                Some(call) => return Some(call),
                None => {
                    control_open = false;
                    if !rx_open {
                        return None;
                    }
                }
            },
            c = rx.recv(), if rx_open => match c {
                Some(call) => return Some(call),
                None => {
                    rx_open = false;
                    if !control_open {
                        return None;
                    }
                }
            },
        }
    }
}

fn drain_disconnected(control_rx: &mut mpsc::Receiver<Call>, rx: &mut mpsc::Receiver<Call>) {
    while let Ok((_, _, reply, _)) = control_rx.try_recv() {
        let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
    }
    while let Ok((_, _, reply, _)) = rx.try_recv() {
        let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
    }
}

async fn wait_or_drain<F, T>(
    fut: F,
    control_rx: &mut mpsc::Receiver<Call>,
    rx: &mut mpsc::Receiver<Call>,
) -> std::result::Result<T, ()>
where
    F: Future<Output = T>,
{
    tokio::pin!(fut);
    loop {
        tokio::select! {
            biased;
            res = &mut fut => return Ok(res),
            call = next_call(control_rx, rx) => match call {
                Some((_, _, reply, _)) => {
                    let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
                }
                None => return Err(()),
            }
        }
    }
}

async fn run_session<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static>(
    mut socket: WebSocketStream<S>,
    events: &broadcast::Sender<Value>,
    telemetry: &crate::telemetry::Shared,
    paused: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    rx: &mut mpsc::Receiver<Call>,
    control_rx: &mut mpsc::Receiver<Call>,
    n: &mut u64,
) -> SessionOutcome {
    let mut pending = std::collections::BTreeMap::<
        String,
        (oneshot::Sender<Result<Value>>, tokio::time::Instant),
    >::new();
    let mut late = std::collections::VecDeque::new();
    let mut reap = tokio::time::interval(REAP_INTERVAL);
    reap.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut captures = std::collections::BTreeMap::new();
    let mut operations = std::collections::BTreeMap::<String, (String, Value, Value)>::new();
    let mut last_inbound = tokio::time::Instant::now();
    let mut keepalive = tokio::time::interval_at(last_inbound + PING_INTERVAL, PING_INTERVAL);
    keepalive.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut channels_closed = false;

    loop {
        // This is transport bookkeeping only: no synthetic receipt, undo entry,
        // Stop, retry, or mutation/custody fence release is produced here.
        let now = tokio::time::Instant::now();
        let retired: Vec<_> = pending
            .iter()
            .filter(|(_, (reply, deadline))| reply.is_closed() || now >= *deadline)
            .map(|(id, _)| id.clone())
            .collect();
        for id in retired {
            if let Some((reply, _)) = pending.remove(&id) {
                let _ = reply.send(Err(
                    "Fabric deadline; effects uncertain (not retried)".into()
                ));
            }
            late.push_back(id);
        }
        while late.len() > MAX_LATE_RECEIPTS {
            if let Some(id) = late.pop_front() {
                captures.remove(&id);
                operations.remove(&id);
            }
        }
        tokio::select! {
            _ = reap.tick() => {},
            call = next_call(control_rx, rx) => {
                let Some((method, mut params, reply, deadline)) = call else {
                    channels_closed = true;
                    break;
                };
                // A caller whose absolute deadline expired must not leave
                // queued work that dispatches later with fresh authority.
                if reply.is_closed() || tokio::time::Instant::now() >= deadline { continue; }
                let active = pending.values().filter(|(reply, deadline)| !reply.is_closed() && tokio::time::Instant::now() < *deadline).count();
                if active >= 64 || (method != "mc.stop" && active >= 32) { let _ = reply.send(Err("Fabric pending limit".into())); continue; }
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
                *n += 1;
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
                pending.insert(id, (reply, deadline));
            }
            frame = socket.next() => {
                match frame {
                    Some(Ok(Message::Text(text))) => {
                        last_inbound = tokio::time::Instant::now();
                        let Ok(v) = serde_json::from_str::<Value>(&text) else { break };
                        if v["jsonrpc"] != "2.0" { break; }
                        if let Some(id) = v["id"].as_str() {
                            let reply = pending.remove(id).map(|(reply, _)| reply);
                            let retired = late.iter().position(|entry| entry == id)
                                .and_then(|index| late.remove(index)).is_some();
                            if reply.is_some() || retired {
                                if let Some(capture)=captures.remove(id) {
                                    if let Ok(mut t)=telemetry.lock() {
                                        t.undo.record(capture,&v);
                                        t.publish_undo(events);
                                    }
                                }
                                let (op,call_body,call_args)=operations.remove(id).unwrap_or((String::new(),Value::Null,Value::Null));
                                let status=v.pointer("/result/result/status").or_else(||v.pointer("/result/status")).cloned().unwrap_or(Value::Null);
                                let saved=telemetry.lock().map_err(|_|"inspection poisoned".to_string()).and_then(|mut t|t.trace_call("result",&json!(id),&json!(op),status,"adapter",v.clone(),&call_body,&call_args));
                                if let Some(reply) = reply { let _ = reply.send(saved.map(|_|v)); }
                            }
                        } else {
                            if let Ok(mut t)=telemetry.lock(){
                                let before = crate::creative_undo::fence(&t);
                                t.wire(&v);
                                if before != crate::creative_undo::fence(&t) || matches!(v["method"].as_str(), Some("body.appeared" | "body.gone" | "body.vanished" | "body.departed")) {
                                    t.publish_undo(events);
                                }
                            }
                            let _ = events.send(json!({"type":"fabric.event","data":v}));
                        }
                    }
                    Some(Ok(Message::Ping(bytes))) => {
                        last_inbound = tokio::time::Instant::now();
                        if socket.send(Message::Pong(bytes)).await.is_err() { break; }
                    }
                    Some(Ok(Message::Pong(_))) => {
                        last_inbound = tokio::time::Instant::now();
                    }
                    Some(Ok(Message::Frame(_))) => (),
                    _ => break,
                }
            }
            _ = keepalive.tick() => {
                let silent = last_inbound.elapsed();
                if silent >= SILENCE_TIMEOUT {
                    break;
                }
                if silent >= PING_INTERVAL
                    && socket.send(Message::Ping(Default::default())).await.is_err()
                {
                    break;
                }
            }
        }
    }

    if let Ok(mut t) = telemetry.lock() {
        t.disconnected();
    }
    for (_, (reply, _)) in pending {
        let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
    }
    let _ = events.send(json!({"type":"fabric.disconnected","data":{"effects":"uncertain"}}));

    if channels_closed {
        SessionOutcome::ChannelsClosed
    } else {
        SessionOutcome::SocketEnded
    }
}

impl Fabric {
    pub async fn connect(
        url: &str,
        token: String,
        events: broadcast::Sender<Value>,
        telemetry: crate::telemetry::Shared,
        paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    ) -> Result<Self> {
        validate_url(url)?;
        let initial_socket = dial_and_hello(url, &token, &telemetry).await?;
        let url = url.to_owned();
        let (tx, mut rx) = mpsc::channel::<Call>(32);
        let (controls, mut control_rx) = mpsc::channel::<Call>(32);
        tokio::spawn(async move {
            let mut n = 0u64;
            let mut socket = initial_socket;
            loop {
                match run_session(
                    socket,
                    &events,
                    &telemetry,
                    &paused,
                    &mut rx,
                    &mut control_rx,
                    &mut n,
                )
                .await
                {
                    SessionOutcome::ChannelsClosed => break,
                    SessionOutcome::SocketEnded => {
                        drain_disconnected(&mut control_rx, &mut rx);
                        let mut delay = INITIAL_RECONNECT_DELAY;
                        socket = loop {
                            if wait_or_drain(tokio::time::sleep(delay), &mut control_rx, &mut rx)
                                .await
                                .is_err()
                            {
                                return;
                            }
                            match wait_or_drain(
                                dial_and_hello(&url, &token, &telemetry),
                                &mut control_rx,
                                &mut rx,
                            )
                            .await
                            {
                                Err(()) => return,
                                Ok(Ok(next)) => break next,
                                Ok(Err(_)) => {
                                    delay = (delay * 2).min(MAX_RECONNECT_DELAY);
                                }
                            }
                        };
                    }
                }
            }
        });
        Ok(Self { tx, controls })
    }
    pub async fn attach<
        S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static,
    >(
        mut socket: tokio_tungstenite::WebSocketStream<S>,
        url: &str,
        token: String,
        events: broadcast::Sender<Value>,
        telemetry: crate::telemetry::Shared,
        paused: std::sync::Arc<std::sync::atomic::AtomicBool>,
    ) -> Result<Self> {
        handshake_hello(&mut socket, url, &token, &telemetry).await?;
        let (tx, mut rx) = mpsc::channel::<Call>(32);
        let (controls, mut control_rx) = mpsc::channel::<Call>(32);
        tokio::spawn(async move {
            let mut n = 0u64;
            let _ = run_session(
                socket,
                &events,
                &telemetry,
                &paused,
                &mut rx,
                &mut control_rx,
                &mut n,
            )
            .await;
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

#[cfg(test)]
#[path = "fabric_capacity_tests.rs"]
mod capacity_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, atomic::AtomicBool};
    use tempfile::tempdir;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn connect_reconnects_after_drop_without_replaying_calls_and_stops_on_drop() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let url = format!("ws://{addr}");
        let dir = tempdir().unwrap();
        let telemetry = crate::telemetry::Telemetry::open(dir.path()).unwrap();
        let paused = Arc::new(AtomicBool::new(false));
        let (events_tx, mut events_rx) = broadcast::channel(32);

        let server = tokio::spawn(async move {
            // Session 1: accept hello, then immediately drop connection.
            let (stream1, _) = listener.accept().await.unwrap();
            let mut ws1 = tokio_tungstenite::accept_async(stream1).await.unwrap();
            let hello1: Value =
                serde_json::from_str(ws1.next().await.unwrap().unwrap().to_text().unwrap())
                    .unwrap();
            assert_eq!(hello1["method"], "hello");
            ws1.send(Message::Text(
                json!({"jsonrpc":"2.0","id":"hello","result":{"version":"0.1","session":"s1","bodies":[{"body":"h_1"}]}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
            drop(ws1);

            // Session 2: accept reconnect hello, then serve one call.
            let (stream2, _) = listener.accept().await.unwrap();
            let mut ws2 = tokio_tungstenite::accept_async(stream2).await.unwrap();
            let hello2: Value =
                serde_json::from_str(ws2.next().await.unwrap().unwrap().to_text().unwrap())
                    .unwrap();
            assert_eq!(hello2["method"], "hello");
            ws2.send(Message::Text(
                json!({"jsonrpc":"2.0","id":"hello","result":{"version":"0.1","session":"s2","bodies":[{"body":"h_1"}]}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
            let req: Value =
                serde_json::from_str(ws2.next().await.unwrap().unwrap().to_text().unwrap())
                    .unwrap();
            assert_eq!(req["method"], "mc.query");
            let id = req["id"].as_str().unwrap().to_owned();
            ws2.send(Message::Text(
                json!({"jsonrpc":"2.0","id":id,"result":{"status":"done","code":"queried"}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
            // Keep session 2 open briefly so drop(fabric) exercises ChannelsClosed exit.
            let _ = tokio::time::timeout(Duration::from_secs(2), ws2.next()).await;
        });

        let fabric = Fabric::connect(
            &url,
            "secret".into(),
            events_tx,
            telemetry.clone(),
            paused.clone(),
        )
        .await
        .unwrap();

        // Wait for disconnect notification before issuing calls during backoff.
        let disc = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                if let Ok(ev) = events_rx.recv().await
                    && ev["type"] == "fabric.disconnected"
                {
                    return ev;
                }
            }
        })
        .await
        .unwrap();
        assert_eq!(disc["type"], "fabric.disconnected");
        assert!(!telemetry.lock().unwrap().connected);

        // Both normal and mc.stop calls during disconnect fail immediately without queueing.
        let stop_err = tokio::time::timeout(
            Duration::from_millis(200),
            fabric.call("mc.stop".into(), json!({"body":"h_1"})),
        )
        .await
        .expect("mc.stop must not block during reconnect")
        .unwrap_err();
        assert!(stop_err.contains("disconnected"), "{stop_err}");
        let query_err = fabric
            .call("mc.query".into(), json!({"body":"h_1","args":{}}))
            .await
            .unwrap_err();
        assert!(query_err.contains("disconnected"), "{query_err}");

        // Wait for reconnect (~1.5s initial backoff) to restore session s2.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(6);
        while tokio::time::Instant::now() < deadline {
            if telemetry.lock().unwrap().session == json!("s2") {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(telemetry.lock().unwrap().connected);
        assert_eq!(telemetry.lock().unwrap().session, json!("s2"));

        // Post-reconnect call succeeds, and none of the failed calls were replayed.
        let res = fabric
            .call("mc.query".into(), json!({"body":"h_1","args":{}}))
            .await
            .unwrap();
        assert_eq!(res["result"]["code"], "queried");

        drop(fabric);
        server.await.unwrap();
    }
}
