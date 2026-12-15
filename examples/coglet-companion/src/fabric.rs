//! Direct CraftMax Fabric WebSocket JSON-RPC. No child process, retries or replay.
use crate::Result;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::sync::{broadcast, mpsc, oneshot};
use tokio_tungstenite::tungstenite::{Message, protocol::WebSocketConfig};

type Call = (String, Value, oneshot::Sender<Result<Value>>);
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
        let (mut socket, _) = tokio::time::timeout(
            Duration::from_secs(5),
            tokio_tungstenite::connect_async_with_config(url, Some(config), false),
        )
        .await
        .map_err(|_| "Fabric connect timeout")?
        .map_err(|e| e.to_string())?;
        socket
            .send(Message::Text(
                json!({"jsonrpc":"2.0","id":"hello","method":"hello",
            "params":{"version":"0.1","token":token,"extensions":["owner_snapshot_v1"]}})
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
            loop {
                tokio::select! {
                    call = async {
                        tokio::select! {
                            biased;
                            c = control_rx.recv() => c,
                            c = rx.recv() => c,
                        }
                    } => {
                        let Some((method, params, reply)) = call else { break };
                        pending.retain(|_, reply: &mut oneshot::Sender<Result<Value>>| !reply.is_closed());
                        if pending.len() >= 64 || (method != "mc.stop" && pending.len() >= 32) { let _ = reply.send(Err("Fabric pending limit".into())); continue; }
                        n += 1;
                        let id = format!("daemon-{n}");
                        let frame = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params});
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
                                    if let Some(reply) = pending.remove(id) { let _ = reply.send(Ok(v)); }
                                } else {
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
            for (_, reply) in pending {
                let _ = reply.send(Err("Fabric disconnected; effects uncertain".into()));
            }
            let _ =
                events.send(json!({"type":"fabric.disconnected","data":{"effects":"uncertain"}}));
        });
        Ok(Self { tx, controls })
    }
    pub async fn call(&self, method: String, params: Value) -> Result<Value> {
        let (tx, rx) = oneshot::channel();
        let queue = if method == "mc.stop" {
            &self.controls
        } else {
            &self.tx
        };
        queue
            .try_send((method, params, tx))
            .map_err(|_| "Fabric unavailable or queue full")?;
        tokio::time::timeout(Duration::from_secs(65), rx)
            .await
            .map_err(|_| "Fabric deadline; effects uncertain (not retried)")?
            .map_err(|_| "Fabric disconnected; effects uncertain")?
    }
}
