//! Bounded JSON-lines bridge to the pinned factory runtime. No guest execution
//! or recursive capability policy is reimplemented in Rust.
use crate::{Result, daemon::Api, fabric::Fabric, telemetry::Shared};
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{Arc, atomic::AtomicBool},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
};

pub(crate) async fn run(
    api: &Api,
    action: &Value,
    args: &Value,
    t: &Shared,
    paused: &Arc<AtomicBool>,
    fabric: Option<&Fabric>,
) -> Value {
    match invoke(api, action, args, t, paused, fabric).await {
        Ok(value) => value,
        Err(error) => json!({"source":"actor","result":{"status":"failed","reason":error}}),
    }
}
async fn invoke(
    api: &Api,
    action: &Value,
    args: &Value,
    t: &Shared,
    paused: &Arc<AtomicBool>,
    fabric: Option<&Fabric>,
) -> Result<Value> {
    let id = args["id"]
        .as_str()
        .or_else(|| args["skill_id"].as_str())
        .ok_or("skill id required")?;
    let (ops, state, body) = {
        let t = t.lock().map_err(|_| "inspection poisoned")?;
        (
            t.product["active"]["advertised_ops"].clone(),
            t.state.clone(),
            t.binding["body"].clone(),
        )
    };
    let (entries, advertised) = {
        let store = api.skills.lock().map_err(|_| "skills poisoned")?;
        // Verify all blobs passed to the child. A corrupt unrelated skill is not
        // executable, but does not prevent a healthy root from running.
        store.code(id, &ops)?;
        let mut entries = serde_json::Map::new();
        let mut fallback = std::collections::BTreeSet::new();
        for key in store.skills.keys() {
            if let Ok((skill, code)) = store.code(key, &ops) {
                fallback.extend(skill.required_ops.iter().cloned());
                entries.insert(key.clone(), json!({"skill":skill,"code":code}));
            }
        }
        let advertised = ops
            .as_array()
            .cloned()
            .unwrap_or_else(|| fallback.into_iter().map(Value::String).collect());
        (entries, advertised)
    };
    let input = json!({"id":id,"params":args.get("params").cloned().unwrap_or(json!({})),"skills":entries,
        "advertised_ops":advertised,"state":state,"maxActs":args["maxActs"].as_u64().unwrap_or(256).clamp(1,10000),
        "timeoutMs":args["timeoutMs"].as_u64().unwrap_or(30000).clamp(1,300000)});
    let mut cancel = api.skill_cancel.subscribe();
    let mut child = Command::new("node")
        .arg(Path::new(env!("CARGO_MANIFEST_DIR")).join("skill-runtime.mjs"))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("skill stdin absent")?;
    stdin
        .write_all(format!("{}\n", json!({"kind":"start","input":input})).as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("skill stdout absent")?;
    let mut lines = BufReader::new(stdout).lines();
    let result = tokio::time::timeout(Duration::from_secs(305), async {
        loop {
            let line = tokio::select! {
                _ = cancel.changed() => {
                    stdin.write_all(b"{\"kind\":\"cancel\"}\n").await.map_err(|e|e.to_string())?;
                    // Node aborts ctx.signal cooperatively, then preempts its worker.
                    let end = tokio::time::timeout(Duration::from_millis(250), lines.next_line()).await;
                    if let Ok(Ok(Some(line))) = end {
                        if let Ok(message) = serde_json::from_str::<Value>(&line) {
                            if message["kind"] == "done" { break Ok(message["outcome"].clone()); }
                        }
                    }
                    break Ok(json!({"source":"actor","result":{"status":"cancelled","reason":"control_abort"}}));
                }
                line = lines.next_line() => line.map_err(|e|e.to_string())?.ok_or("skill subprocess exited")?,
            };
            if line.len() > 2_000_000 { break Err("skill bridge message too large".into()); }
            let message: Value = serde_json::from_str(&line).map_err(|e|e.to_string())?;
            if message["kind"] == "done" { break Ok(message["outcome"].clone()); }
            if message["kind"] != "act" { break Err("unknown skill bridge message".into()); }
            let op = message["op"].as_str().ok_or("skill op absent")?;
            let dispatch = async {
                let fabric = fabric.ok_or("Fabric unavailable")?;
                super::product_loop::approach::call_with_approach(fabric,op,&body,&message["args"],&action["id"],t,paused).await.0
            };
            let receipt = tokio::select! {
                _ = cancel.changed() => {
                    let _ = stdin.write_all(b"{\"kind\":\"cancel\"}\n").await;
                    // Dropping an in-flight adapter future is not proof of no
                    // effect. Report cancellation, never fabricate changed cells.
                    let end = tokio::time::timeout(Duration::from_millis(250), lines.next_line()).await;
                    if let Ok(Ok(Some(line))) = end {
                        if let Ok(message) = serde_json::from_str::<Value>(&line) {
                            if message["kind"] == "done" { break Ok(message["outcome"].clone()); }
                        }
                    }
                    break Err("cancelled skill did not return accumulated evidence".into());
                }
                result = dispatch => result,
            };
            let reply = match receipt {
                Ok(mut value) => {
                    if let Ok(t) = t.lock() { value["state"] = t.state.clone(); }
                    json!({"kind":"reply","id":message["id"],"value":value})
                },
                Err(error) => json!({"kind":"reply","id":message["id"],"error":error}),
            };
            stdin.write_all(format!("{reply}\n").as_bytes()).await.map_err(|e|e.to_string())?;
        }
    }).await.map_err(|_| "skill bridge deadline exceeded")?;
    drop(stdin);
    let _ = child.kill().await;
    let _ = child.wait().await;
    if let Ok(ref outcome) = result {
        if let Ok(mut store) = api.skills.lock() {
            let _ = store.outcome(id, outcome["result"]["status"] == "done");
        }
    }
    result
}
