//! Minecraft product outbox wiring. Guest policy and provider accounting stay native.
use crate::{Result, fabric::Fabric, telemetry::Shared};
mod approach;
mod follow;
mod level;
mod program;
use coglet_llm::{
    Admission, Gateway, Provider, Route,
    http::{Api as ModelApi, HttpConfig, HttpProvider},
};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

const PRODUCT: &str = "coglet:9999999999999999999999999999999999999999999999999999999999999999";
const WORLD: &str = "surface:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BODY: &str = "surface:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
const PLANNER: &str = "hub:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

fn current(t: &Shared, paused: &AtomicBool, request: &Value, model: bool) -> Result<()> {
    let t = t.lock().map_err(|_| "inspection poisoned")?;
    let active = &t.product["active"];
    if paused.load(Ordering::SeqCst)
        || active["correlation"] != request["correlation_id"]
        || (model && active["model"] != request["id"])
        || (!model && active["flight"]["id"] != request["id"])
    {
        return Err("work superseded or paused before dispatch".into());
    }
    Ok(())
}
fn model(root: &Path, request: &Value, t: &Shared, paused: &AtomicBool) -> Result<String> {
    let endpoint = std::env::var("CRAFTMAX_MODEL_URL").unwrap_or_else(|_| {
        format!(
            "{}/chat/completions",
            std::env::var("OPENAI_BASE_URL")
                .unwrap_or_else(|_| "https://api.openai.com/v1".into())
                .trim_end_matches('/')
        )
    });
    let model = std::env::var("CRAFTMAX_MODEL")
        .or_else(|_| std::env::var("LLM_MODEL"))
        .or_else(|_| std::env::var("OPENAI_MODEL"))
        .map_err(|_| "model unavailable")?;
    // The host supplies a secret by environment, never through HTTP or guest state.
    let config = HttpConfig {
        api: ModelApi::OpenAi,
        endpoint,
        model,
        secret_name: "craftmax-model".into(),
        max_output_tokens: 4096,
        max_prompt_bytes: 131072,
        input_micro_per_token: 1,
        output_micro_per_token: 1,
        timeout: Duration::from_secs(60),
    };
    let mut provider = HttpProvider::new(config, |_: &str| {
        std::env::var("CRAFTMAX_MODEL_KEY")
            .or_else(|_| std::env::var("OPENAI_API_KEY"))
            .map_err(|_| "model credential unavailable".into())
    })?;
    let ceiling = provider.required_ceiling();
    // Per-request gateway retains uncertain claims. Never pump another request
    // from a prior daemon lifetime or automatically retry an ambiguous HTTP send.
    let id = request["id"].as_str().ok_or("model request id absent")?;
    let mut gateway = Gateway::open(
        root.join(format!("model-{id}.sqlite")),
        BTreeMap::from([(
            "minecraft-planner".into(),
            Route {
                provider: "configured".into(),
                ceiling,
            },
        )]),
    )?;
    gateway.set_budget(PRODUCT, ceiling)?;
    gateway.enqueue(
        Admission {
            coglet: PRODUCT,
            llm_complete_granted: true,
        },
        request,
    )?;
    let mut text = None;
    gateway.dispatch_next_checked(
        |_| current(t, paused, request, true),
        |call| {
            let completion =
                provider.complete_scoped(call, &mut || current(t, paused, request, true))?;
            text = completion.reply["output"]["text"]
                .as_str()
                .map(str::to_owned);
            Ok(completion)
        },
    )?;
    text.ok_or("model completion unavailable".into())
}

pub(crate) async fn pump(
    api: crate::daemon::Api,
    root: std::path::PathBuf,
    mut rx: tokio::sync::mpsc::UnboundedReceiver<Value>,
    telemetry: Shared,
    paused: Arc<AtomicBool>,
    fabric: Option<Fabric>,
) {
    while let Some(journal) = rx.recv().await {
        for request in journal["llm_requests"].as_array().into_iter().flatten() {
            let (request, t, p, r, api) = (
                request.clone(),
                telemetry.clone(),
                paused.clone(),
                root.clone(),
                api.clone(),
            );
            tokio::spawn(async move {
                let req = request.clone();
                let result = tokio::task::spawn_blocking(move || model(&r, &req, &t, &p)).await;
                let payload = match result {
                    Ok(Ok(text)) => json!({"request_id":request["id"],"decision_json":text}),
                    _ => {
                        json!({"request_id":request["id"],"error":"model unavailable or outcome uncertain","retryable":false})
                    }
                };
                let _ = api
                    .product_event(
                        PLANNER,
                        "model.result",
                        request["correlation_id"].clone(),
                        payload,
                    )
                    .await;
            });
        }
        for action in journal["actions"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|a| {
                matches!(
                    a["capability"].as_str(),
                    Some("minecraft.act" | "factory.request" | "actor.assign_program")
                )
            })
        {
            let (action, t, p, f, api) = (
                action.clone(),
                telemetry.clone(),
                paused.clone(),
                fabric.clone(),
                api.clone(),
            );
            tokio::spawn(async move {
                if current(&t, &p, &action, false).is_err() {
                    return;
                }
                let op = action["args"]["op"].as_str().unwrap_or_default();
                let args: Value = action["args"]["args_json"]
                    .as_str()
                    .and_then(|s| serde_json::from_str(s).ok())
                    .unwrap_or(Value::Null);
                let body = t
                    .lock()
                    .ok()
                    .map(|t| t.binding["body"].clone())
                    .unwrap_or(Value::Null);
                if op == "actor.assign_program" {
                    let outcome = match args["program"].as_str() {
                        Some("follow_owner") => {
                            follow::run(&action, &args, &t, &p, f.as_ref()).await
                        }
                        Some(name) => program::run(name, &action, &args, &t, &p, f.as_ref()).await,
                        None => {
                            program::actor_outcome("rejected", Some("missing_program"), json!({}))
                        }
                    };
                    let _ = api
                        .product_event(
                            BODY,
                            "body.receipt",
                            action["correlation_id"].clone(),
                            json!({"action_id":action["id"],"outcome_json":outcome.to_string()}),
                        )
                        .await;
                    return;
                }
                let result = if op.starts_with("mc.") && args.is_object() && body.is_string() {
                    if let Some(f) = f {
                        approach::call_with_approach(&f, op, &body, &args, &action["id"], &t, &p)
                            .await
                    } else {
                        Err("Fabric unavailable".into())
                    }
                } else {
                    Err("native operation unavailable".into())
                };
                // Preserve actual wire receipt; an unavailable transport is explicitly
                // uncertain, never a fabricated adapter done/idle result.
                let outcome = match result {
                    Ok(v) => json!({"source":"adapter","result":v["result"]}),
                    Err(_) => json!({"source":"transport","result":{"status":"uncertain"}}),
                };
                let _ = api
                    .product_event(
                        BODY,
                        "body.receipt",
                        action["correlation_id"].clone(),
                        json!({"action_id":action["id"],"outcome_json":outcome.to_string()}),
                    )
                    .await;
            });
        }
    }
}
pub(crate) async fn observe(
    api: crate::daemon::Api,
    mut rx: tokio::sync::broadcast::Receiver<Value>,
    _t: Shared,
) {
    const OBSERVE_INTERVAL: Duration = Duration::from_millis(500);
    let mut last_sent: Option<tokio::time::Instant> = None;
    loop {
        let event = match rx.recv().await {
            Ok(event) => event,
            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
            Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
        };
        if event["type"] == "fabric.event"
            && event["data"]["method"] == "mc.state"
            && last_sent.is_none_or(|t| t.elapsed() >= OBSERVE_INTERVAL)
        {
            let state = match _t.lock() {
                Ok(t) if t.state["body"] == event["data"]["params"]["body"] => t.state.clone(),
                _ => continue,
            };
            last_sent = Some(tokio::time::Instant::now());
            let wire = crate::observation::wire(&state);
            let _ = api
                .try_product_event(
                    WORLD,
                    "world.observation",
                    json!("00000000000000000000000000000000"),
                    json!({"wire_json":wire}),
                )
                .await;
        }
    }
}
