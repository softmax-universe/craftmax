//! Minecraft product outbox wiring. Guest policy and provider accounting stay native.
use crate::{Result, fabric::Fabric, telemetry::Shared};
pub(crate) mod approach;
pub(crate) mod deliver;
mod follow;
mod json_response;
mod level;
mod model_request;
pub(crate) mod model_route;
mod orbit;
pub(crate) mod program;
mod program_clear;
mod survey;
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

pub(super) fn is_superseded_dispatch(err: &str) -> bool {
    err.contains("product dispatch superseded")
}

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
fn nonempty_env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}
pub(crate) fn model(
    root: &Path,
    request: &Value,
    t: &Shared,
    paused: &AtomicBool,
    planner_model: String,
) -> Result<String> {
    json_response::complete(
        request,
        || current(t, paused, request, true),
        |attempt| model_once(root, request, t, paused, planner_model.clone(), attempt),
    )
}
fn model_once(
    root: &Path,
    request: &Value,
    t: &Shared,
    paused: &AtomicBool,
    planner_model: String,
    attempt: u8,
) -> Result<String> {
    let fast = request["model"] == "minecraft-concierge";
    let check = || {
        current(
            t,
            paused,
            request.get("factory_action").unwrap_or(request),
            request.get("factory_action").is_none(),
        )
    };
    // Runtime settings override only the Slow planner; Fast never inherits it.
    let explicit_model = if fast {
        model_route::explicit(true, nonempty_env)
    } else {
        Some(planner_model)
            .filter(|m| !m.is_empty())
            .or_else(|| model_route::explicit(false, nonempty_env))
    };
    let has_openai_or_custom =
        nonempty_env("CRAFTMAX_MODEL_KEY").is_some() || nonempty_env("OPENAI_API_KEY").is_some();
    let has_openrouter = nonempty_env("OPENROUTER_API_KEY").is_some();
    let use_openrouter = nonempty_env("CRAFTMAX_MODEL_URL").is_none()
        && nonempty_env("OPENAI_BASE_URL").is_none()
        && has_openrouter
        && (!has_openai_or_custom || explicit_model.as_deref().is_some_and(|m| m.contains('/')));
    let model = match explicit_model {
        Some(m) => m,
        None if use_openrouter && fast => "anthropic/claude-haiku-5.5".into(),
        None if use_openrouter => "openai/gpt-6.2-sol".into(),
        None if fast => "gpt-5.4-nano".into(),
        None => "gpt-5.4".into(),
    };
    let endpoint = nonempty_env("CRAFTMAX_MODEL_URL").unwrap_or_else(|| {
        if use_openrouter {
            "https://openrouter.ai/api/v1/chat/completions".into()
        } else {
            format!(
                "{}/chat/completions",
                nonempty_env("OPENAI_BASE_URL")
                    .unwrap_or_else(|| "https://api.openai.com/v1".into())
                    .trim_end_matches('/')
            )
        }
    });
    // The host supplies a secret by environment, never through HTTP or guest state.
    let config = HttpConfig {
        api: ModelApi::OpenAi,
        endpoint,
        model,
        secret_name: "craftmax-model".into(),
        max_output_tokens: if fast { 512 } else { 4096 },
        max_prompt_bytes: if fast {
            131072
        } else {
            model_request::CHAT_PROMPT_BYTES
        },
        input_micro_per_token: 1,
        output_micro_per_token: 1,
        timeout: Duration::from_secs(if fast { 10 } else { 60 }),
        chat: if fast {
            Default::default()
        } else {
            model_request::planner_pricing()
        },
    };
    let mut provider = HttpProvider::new(config, move |_: &str| {
        let key = if use_openrouter {
            nonempty_env("OPENROUTER_API_KEY")
                .or_else(|| nonempty_env("CRAFTMAX_MODEL_KEY"))
                .or_else(|| nonempty_env("OPENAI_API_KEY"))
        } else {
            nonempty_env("CRAFTMAX_MODEL_KEY")
                .or_else(|| nonempty_env("OPENAI_API_KEY"))
                .or_else(|| nonempty_env("OPENROUTER_API_KEY"))
        };
        key.ok_or_else(|| "model credential unavailable".into())
    })?;
    let ceiling = provider.required_ceiling();
    // Per-request gateway retains uncertain claims. Never pump another request
    // from a prior daemon lifetime or automatically retry an ambiguous HTTP send.
    let id = request["id"].as_str().ok_or("model request id absent")?;
    let suffix = if attempt == 0 { "" } else { "-json-retry" };
    let mut gateway = Gateway::open(
        root.join(format!("model-{id}{suffix}.sqlite")),
        BTreeMap::from([(
            request["model"]
                .as_str()
                .ok_or("model route absent")?
                .to_owned(),
            Route {
                provider: "configured".into(),
                ceiling,
            },
        )]),
    )?;
    gateway.set_budget(PRODUCT, ceiling)?;
    // The guest retains its llm.complete prompt ABI; this target host requests
    // constrained JSON only for Slow. IDs, accounting and cancellation stay on
    // the original request. Fast and legacy complete calls are not translated.
    let provider_request = model_request::structured_planner(request)?;
    gateway.enqueue(
        Admission {
            coglet: PRODUCT,
            llm_complete_granted: true,
            llm_chat_granted: request["model"] == "minecraft-planner"
                && request["capability"] == "llm.complete",
        },
        &provider_request,
    )?;
    let mut text = None;
    gateway.dispatch_next_checked(
        |_| check(),
        |call| {
            let completion = provider.complete_scoped(call, &mut || check())?;
            text = completion.reply["output"]["text"]
                .as_str()
                .map(str::to_owned);
            Ok(completion)
        },
    )?;
    text.ok_or("model completion unavailable".into())
}

fn flight_settled(journal: &Value, id: &str) -> bool {
    journal["events"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|event| {
            matches!(
                event["kind"].as_str(),
                Some("body.receipt" | "body.not_dispatched")
            ) && event["payload"]["action_id"] == id
        })
}

fn superseded_steer_flight(journal: &Value) -> Option<(String, String)> {
    // Fast steering commits the interruption on model.result, not user.steer.
    let has_steer = journal["events"].as_array().is_some_and(|events| {
        events
            .iter()
            .any(|e| matches!(e["kind"].as_str(), Some("user.steer" | "model.result")))
    });
    if !has_steer {
        return None;
    }
    let hex_raw = journal["output_files"]["/data/minecraft-product.json"].as_str()?;
    let bytes = hex::decode(hex_raw).ok()?;
    let state: Value = serde_json::from_slice(&bytes).ok()?;
    let flight = &state["active"]["flight"];
    if flight["superseded"] != true {
        return None;
    }
    let id = flight["id"].as_str()?;
    // A later steer can observe the same retiring flight. Only the transition
    // into superseded owns cancellation; repeated Stop must not dispatch again.
    if let Some(raw) = journal["input_files"]["/data/minecraft-product.json"].as_str() {
        let before: Value = serde_json::from_slice(&hex::decode(raw).ok()?).ok()?;
        if before["active"]["flight"]["id"] == id
            && before["active"]["flight"]["superseded"] == true
        {
            return None;
        }
    }
    let op = flight["op"].as_str()?;
    if matches!(
        op,
        "mc.query" | "mc.stop" | "factory.request" | "skill.search" | "skill.read"
    ) {
        return None;
    }
    Some((id.to_owned(), op.to_owned()))
}

fn has_valid_body(body: &Value) -> bool {
    body.as_str().is_some_and(|s| !s.trim().is_empty())
}

fn no_body_rejection(source: &str) -> Value {
    json!({
        "source": source,
        "result": {
            "status": "rejected",
            "code": "no_body",
            "note": "No Minecraft helper is spawned or selected in the world yet."
        }
    })
}

fn preflight_action_rejection(op: &str, args: &Value, body: &Value) -> Option<Value> {
    if matches!(op, "skill.run" | "actor.assign_program") {
        return (!has_valid_body(body)).then(|| no_body_rejection("actor"));
    }
    if op.starts_with("mc.") {
        if !args.is_object() {
            return Some(json!({
                "source": "adapter",
                "result": {"status": "rejected", "code": "unsupported_op", "note": "native operation unavailable"}
            }));
        }
        return (!has_valid_body(body)).then(|| no_body_rejection("adapter"));
    }
    let source = if op.starts_with("kb.") {
        "memory/minecraft"
    } else {
        "adapter"
    };
    Some(json!({
        "source": source,
        "result": {"status": "rejected", "code": "unsupported_op", "note": "native operation unavailable"}
    }))
}

pub(crate) async fn pump(
    api: crate::daemon::Api,
    root: std::path::PathBuf,
    mut rx: tokio::sync::mpsc::UnboundedReceiver<Value>,
    telemetry: Shared,
    paused: Arc<AtomicBool>,
    fabric: Option<Fabric>,
) {
    let mut pending_stops: BTreeMap<String, tokio::task::JoinHandle<()>> = BTreeMap::new();
    let mut active_survey_flight: Option<(String, String)> = None;
    while let Some(journal) = rx.recv().await {
        crate::daemon::face::sync_hud(&api);
        if let Some(rcon) = &api.rcon {
            let body = telemetry
                .lock()
                .ok()
                .and_then(|t| t.binding["body"].as_str().map(str::to_owned));
            if let Some(body) = body {
                rcon.observe_journal(&body, &journal);
            }
        }
        // Resolve both sources before dispatching actions: one stop per body/journal.
        let survey_stop = active_survey_flight.take().and_then(|(body, id)| {
            if flight_settled(&journal, &id) {
                return None;
            }
            let still_active = telemetry.lock().ok().is_some_and(|t| {
                t.product["active"]["flight"]["id"] == id
                    && t.product["active"]["flight"]["superseded"] != true
            });
            if still_active {
                active_survey_flight = Some((body, id));
                None
            } else {
                Some(body)
            }
        });
        if superseded_steer_flight(&journal).is_some() {
            api.skill_cancel
                .send_modify(|generation| *generation = generation.wrapping_add(1));
        }
        let steer_stop = superseded_steer_flight(&journal).and_then(|(flight_id, _op)| {
            if flight_settled(&journal, &flight_id) {
                return None;
            }
            let stop_body = telemetry.lock().ok().and_then(|t| {
                (!paused.load(Ordering::SeqCst)
                    && t.connected
                    && t.product["active"]["flight"]["id"] == flight_id
                    && t.product["active"]["flight"]["superseded"] == true)
                    .then(|| t.binding["body"].as_str().map(str::to_owned))
                    .flatten()
            });
            stop_body
        });
        let stop_body = survey_stop.or(steer_stop).filter(|body| {
            telemetry.lock().ok().is_some_and(|t| {
                !paused.load(Ordering::SeqCst) && t.connected && t.binding["body"] == *body
            })
        });
        if let (Some(body), Some(f)) = (stop_body, fabric.clone()) {
            if let Some(prev) = pending_stops.remove(&body) {
                let _ = prev.await;
            }
            let target = body.clone();
            let handle = tokio::spawn(async move {
                let _ = f
                    .call(
                        "mc.stop".into(),
                        json!({"body": target, "args": {}, "deadline_s": 5}),
                    )
                    .await;
            });
            pending_stops.insert(body, handle);
        }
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
                let planner_model = api.settings.active().planner_model;
                let result =
                    tokio::task::spawn_blocking(move || model(&r, &req, &t, &p, planner_model))
                        .await;
                let payload = match result {
                    Ok(Ok(text)) => json!({"request_id":request["id"],"decision_json":text}),
                    _ => {
                        json!({"request_id":request["id"],"error":"model unavailable or outcome uncertain","retryable":false})
                    }
                };
                deliver::event(
                    &api,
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
            if action["capability"] != "factory.request"
                && !matches!(
                    action["args"]["op"].as_str(),
                    Some("skill.search" | "skill.read")
                )
            {
                let body_key = telemetry
                    .lock()
                    .ok()
                    .and_then(|t| t.binding["body"].as_str().map(str::to_owned));
                if let Some(handle) = body_key.and_then(|b| pending_stops.remove(&b)) {
                    let _ = handle.await;
                }
            }
            let is_survey = action["args"]["args_json"]
                .as_str()
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                .is_some_and(|args| args["program"] == "survey_site");
            if is_survey {
                active_survey_flight = telemetry.lock().ok().and_then(|t| {
                    Some((
                        t.binding["body"].as_str()?.to_owned(),
                        action["id"].as_str()?.to_owned(),
                    ))
                });
            }
            let factory_root = root.clone();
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
                if action["capability"] == "factory.request" || op == "factory.request" {
                    let outcome =
                        crate::skill_factory::run(&api, &action, &args, &t, &p, &factory_root)
                            .await;
                    deliver::event(&api, BODY, "body.receipt", action["correlation_id"].clone(),
                        json!({"action_id":action["id"],"outcome_json":compact_receipt(outcome).to_string()})).await;
                    return;
                }
                if matches!(op, "skill.search" | "skill.read") {
                    let ops = t
                        .lock()
                        .ok()
                        .map(|t| t.product["active"]["advertised_ops"].clone())
                        .unwrap_or(Value::Null);
                    let result = {
                        let store = api.skills.lock().map_err(|_| "skills poisoned");
                        store.and_then(|store| {
                            if op == "skill.search" {
                                Ok(store.search_filtered(
                                    args["query"]
                                        .as_str()
                                        .or_else(|| args["text"].as_str())
                                        .unwrap_or(""),
                                    args["prefix"].as_str().unwrap_or(""),
                                    args["limit"].as_u64().unwrap_or(8).min(8) as usize,
                                    &ops,
                                ))
                            } else {
                                store
                                    .read(
                                        args["id"]
                                            .as_str()
                                            .or_else(|| args["skill_id"].as_str())
                                            .unwrap_or(""),
                                        &ops,
                                    )
                                    .map_err(|_| "skill unavailable")
                            }
                        })
                    };
                    let outcome = result.unwrap_or_else(|error| json!({"source":"memory/skills","result":{"status":"failed","reason":error}}));
                    deliver::event(&api, BODY, "body.receipt", action["correlation_id"].clone(),
                        json!({"action_id":action["id"],"outcome_json":compact_receipt(outcome).to_string()})).await;
                    return;
                }
                if let Some(mut outcome) = preflight_action_rejection(op, &args, &body) {
                    if op == "mc.clear_area" {
                        outcome["progress"] = json!({"completed_cells": 0});
                    }
                    deliver::event(&api, BODY,
                            "body.receipt",
                            action["correlation_id"].clone(),
                            json!({"action_id": action["id"], "outcome_json": compact_receipt(outcome).to_string()}),
                        )
                        .await;
                    return;
                }
                if op == "skill.run" {
                    let outcome =
                        crate::skill_runner::run(&api, &action, &args, &t, &p, f.as_ref()).await;
                    await_post_result_state(&t, &outcome).await;
                    deliver::event(&api, BODY,"body.receipt",action["correlation_id"].clone(),
                        json!({"action_id":action["id"],"outcome_json":compact_receipt(outcome).to_string()})).await;
                    return;
                }
                if op == "actor.assign_program" {
                    let outcome = match args["program"].as_str() {
                        Some("follow_owner") => {
                            follow::run(&action, &args, &t, &p, f.as_ref()).await
                        }
                        Some("orbit_owner") => orbit::run(&action, &args, &t, &p, f.as_ref()).await,
                        Some("survey_site") => {
                            survey::run(&action, &args, &t, &p, f.as_ref()).await
                        }
                        Some(name) => {
                            program::run(
                                name,
                                &action,
                                &args,
                                &t,
                                &p,
                                f.as_ref(),
                                Some(&program::steps::ProgressSink {
                                    events: &api.events,
                                    rcon: api.rcon.as_ref(),
                                }),
                            )
                            .await
                        }
                        None => {
                            program::actor_outcome("rejected", Some("missing_program"), json!({}))
                        }
                    };
                    await_post_result_state(&t, &outcome).await;
                    deliver::event(&api, BODY,
                            "body.receipt",
                            action["correlation_id"].clone(),
                            json!({"action_id":action["id"],"outcome_json":compact_receipt(outcome).to_string()}),
                        )
                        .await;
                    return;
                }
                let (result, completed_cells) = if let Some(f) = f {
                    approach::call_with_approach(&f, op, &body, &args, &action["id"], &t, &p).await
                } else {
                    (Err("Fabric unavailable".into()), 0)
                };
                // Preserve actual wire receipt; only a pre-dispatch superseded fence is cleanly cancelled.
                let mut outcome = match result {
                    Ok(v) => json!({"source":"adapter","result":v["result"]}),
                    Err(ref err) if is_superseded_dispatch(err) => {
                        json!({"source":"adapter","result":{"status":"cancelled","code":"superseded"}})
                    }
                    Err(_) => json!({"source":"transport","result":{"status":"uncertain"}}),
                };
                if op == "mc.clear_area" {
                    outcome["progress"] = json!({"completed_cells": completed_cells});
                }
                await_post_result_state(&t, &outcome).await;
                deliver::event(&api, BODY,
                        "body.receipt",
                        action["correlation_id"].clone(),
                        json!({"action_id":action["id"],"outcome_json":compact_receipt(outcome).to_string()}),
                    )
                    .await;
            });
        }
    }
}
/// After a `done` result, the Fabric `mc.state` that clears the body's task may still be
/// in flight. Give it a short bounded window so the receipt's observation flush carries
/// post-action coordinates. Fixtures without `seq` pay nothing.
async fn await_post_result_state(t: &Shared, outcome: &Value) {
    const STEP: Duration = Duration::from_millis(10);
    const MAX_WAIT: Duration = Duration::from_millis(75);
    if program::receipt_status(outcome) != Some("done") {
        return;
    }
    let seq_at_result = t.lock().ok().and_then(|t| t.state["seq"].as_u64());
    let has_active_task = t
        .lock()
        .ok()
        .is_some_and(|t| t.state["data"]["task"].is_string());
    let Some(seq_at_result) = seq_at_result.filter(|_| has_active_task) else {
        return;
    };
    let mut waited = Duration::ZERO;
    while waited < MAX_WAIT {
        let step = STEP.min(MAX_WAIT - waited);
        tokio::time::sleep(step).await;
        waited += step;
        if t.lock()
            .ok()
            .is_none_or(|t| t.state["seq"].as_u64() != Some(seq_at_result))
        {
            break;
        }
    }
}
const MAX_RECEIPT_BYTES: usize = 7680;
pub(crate) fn compact_receipt(mut outcome: Value) -> Value {
    if outcome.to_string().len() <= MAX_RECEIPT_BYTES {
        return outcome;
    }
    // Local block grids are atomic: dropping cells would break dims/index alignment.
    // The adapter bounds their evidence to < 7 KiB. Shed unrelated envelope detail first.
    if outcome
        .pointer("/result/evidence/what")
        .and_then(Value::as_str)
        == Some("blocks")
    {
        let compact = json!({"source":outcome["source"],"truncated":true,"result":{
            "status":outcome["result"]["status"],"code":outcome["result"]["code"],
            "note":"","evidence":outcome["result"]["evidence"]}});
        if compact.to_string().len() <= MAX_RECEIPT_BYTES {
            return compact;
        }
    }
    outcome["truncated"] = json!(true);
    if let Some(evidence) = outcome
        .pointer_mut("/result/evidence")
        .and_then(Value::as_object_mut)
    {
        evidence.insert("truncated".into(), json!(true));
        let keys = [
            // Prefer confirmed mutation evidence over redundant query/skip detail:
            // world memory learns builds from changed/placed/cleared cells.
            "blocks", "entities", "items", "scan", "near", "skipped", "changed", "placed",
            "cleared", "skills",
            // Spatial queries keep what/origin/suggested_pad; shed the bulky grids first.
            "heights", "surfaces",
        ];
        while outcome.to_string().len() > MAX_RECEIPT_BYTES {
            let Some(target_key) = keys.iter().find(|&&k| {
                outcome
                    .pointer(&format!("/result/evidence/{k}"))
                    .and_then(Value::as_array)
                    .is_some_and(|a| {
                        !a.is_empty() && !(k == "skipped" && a == &[json!({"code": "truncated"})])
                    })
            }) else {
                break;
            };
            let arr = outcome
                .pointer_mut(&format!("/result/evidence/{target_key}"))
                .and_then(Value::as_array_mut)
                .unwrap();
            if *target_key == "skipped" {
                for cell in arr.iter_mut() {
                    if let Some(code) = cell.get("code").cloned() {
                        *cell = json!({"code": code});
                    }
                }
            }
            let keep = arr.len() / 2;
            arr.truncate(keep);
            if *target_key == "skipped" && arr.is_empty() {
                arr.push(json!({"code": "truncated"}));
            }
        }
    }
    if outcome.to_string().len() > MAX_RECEIPT_BYTES {
        if let Some(note) = outcome.pointer("/result/note").and_then(Value::as_str) {
            let clipped: String = note.chars().take(512).collect();
            outcome["result"]["note"] = json!(clipped);
        }
        if outcome.to_string().len() > MAX_RECEIPT_BYTES {
            let status = outcome["result"]["status"].clone();
            let code = outcome["result"]["code"].clone();
            let note = outcome["result"]["note"].clone();
            let had_skipped = outcome
                .pointer("/result/evidence/skipped")
                .and_then(Value::as_array)
                .is_some_and(|a| !a.is_empty());
            let mut evidence = json!({"truncated": true});
            if had_skipped {
                evidence["skipped"] = json!([{"code": "truncated"}]);
            }
            outcome = json!({
                "source": outcome["source"],
                "truncated": true,
                "result": {"status": status, "code": code, "note": note, "evidence": evidence}
            });
        }
    }
    outcome
}

pub(crate) fn normalized_observation_key(epoch: u64, state: &Value) -> String {
    let mut normalized = state.clone();
    if let Some(obj) = normalized.as_object_mut() {
        obj.remove("seq");
        obj.remove("at");
    }
    if let Some(snap) = normalized
        .pointer_mut("/data/owner/snapshot")
        .and_then(Value::as_object_mut)
    {
        snap.remove("captured_at");
    }
    format!("{epoch}:{normalized}")
}

pub(crate) async fn observe(
    api: crate::daemon::Api,
    mut rx: tokio::sync::broadcast::Receiver<Value>,
    _t: Shared,
) {
    const OBSERVE_INTERVAL: Duration = Duration::from_millis(500);
    const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(5);
    let mut last_sent: Option<tokio::time::Instant> = None;
    let mut last_key: Option<String> = None;
    let mut heard = crate::daemon::heard::Heard::new(api.clone());
    loop {
        let event = match rx.recv().await {
            Ok(event) => event,
            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
            Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
        };
        crate::daemon::face::sync_hud(&api);
        if event["type"] == "fabric.event" && event["data"]["method"] == "mc.heard" {
            heard.admit(&event["data"]["params"]);
        }
        if event["type"] == "fabric.event" && event["data"]["method"] == "mc.state" {
            let (state, key) = match _t.lock() {
                Ok(t) => {
                    if t.product["active"].is_null() {
                        last_key = None;
                        continue;
                    }
                    if t.state["body"] != event["data"]["params"]["body"] {
                        continue;
                    }
                    let key = normalized_observation_key(t.selection_epoch, &t.state);
                    (t.state.clone(), key)
                }
                _ => continue,
            };
            let changed = last_key.as_deref() != Some(key.as_str());
            let due = if changed {
                last_sent.is_none_or(|t| t.elapsed() >= OBSERVE_INTERVAL)
            } else {
                last_sent.is_some_and(|t| t.elapsed() >= HEARTBEAT_INTERVAL)
            };
            if !due {
                continue;
            }
            last_sent = Some(tokio::time::Instant::now());
            last_key = Some(key);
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_stop_only_schedules_cancellation_on_first_supersede() {
        let checkpoint = |id: &str, superseded: bool| {
            hex::encode(
                json!({"active":{"flight":{"id":id,"op":"mc.follow","superseded":superseded}}})
                    .to_string(),
            )
        };
        let mut journal = json!({"events":[{"kind":"user.steer"}],
            "input_files":{"/data/minecraft-product.json":checkpoint("flight-1", false)},
            "output_files":{"/data/minecraft-product.json":checkpoint("flight-1", true)}});
        assert_eq!(
            superseded_steer_flight(&journal),
            Some(("flight-1".into(), "mc.follow".into()))
        );
        journal["input_files"]["/data/minecraft-product.json"] =
            json!(checkpoint("flight-1", true));
        assert_eq!(superseded_steer_flight(&journal), None);
        // Fast's result owns the same cancellation transition as direct steering.
        journal["events"] = json!([{"kind":"model.result"}]);
        journal["input_files"]["/data/minecraft-product.json"] =
            json!(checkpoint("flight-1", false));
        assert_eq!(
            superseded_steer_flight(&journal),
            Some(("flight-1".into(), "mc.follow".into()))
        );
        journal["output_files"]["/data/minecraft-product.json"] =
            json!(checkpoint("flight-1", false));
        assert_eq!(superseded_steer_flight(&journal), None);
        // A new flight still owns its own cancellation, even after an old stop.
        journal["output_files"]["/data/minecraft-product.json"] =
            json!(checkpoint("flight-2", true));
        assert_eq!(
            superseded_steer_flight(&journal),
            Some(("flight-2".into(), "mc.follow".into()))
        );
    }
    #[test]
    fn compact_receipt_preserves_atomic_local_block_grid() {
        let evidence = json!({"what":"blocks","palette":["unknown","minecraft:air"],
            "dims":[8,8,8],"cells":vec![1;512]});
        let outcome = json!({"source":"adapter","irrelevant":"x".repeat(9000),"result":{
            "status":"done","code":"queried","note":"","evidence":evidence}});
        let compact = compact_receipt(outcome);
        assert!(compact.to_string().len() <= MAX_RECEIPT_BYTES);
        assert_eq!(compact["result"]["evidence"], evidence);
    }
    #[test]
    fn compact_receipt_caps_oversized_query_and_preserves_truncated_flag() {
        let blocks: Vec<Value> = (0..300)
            .map(|i| json!({"x": i, "y": 64, "z": 0, "block": "minecraft:birch_leaves"}))
            .collect();
        let outcome = json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"blocks":blocks,"skipped":[{"code":"filtered"}]}}});
        assert!(outcome.to_string().len() > 8192);
        let compact = compact_receipt(outcome);
        assert!(compact.to_string().len() <= MAX_RECEIPT_BYTES);
        assert_eq!(compact["truncated"], true);
        assert_eq!(compact["result"]["evidence"]["truncated"], true);
    }
    #[test]
    fn compact_receipt_sheds_spatial_grids_but_keeps_pad() {
        let heights: Vec<Vec<i32>> = (0..60).map(|_| vec![-2048; 25]).collect();
        let surfaces: Vec<String> = (0..25).map(|_| "N".repeat(25)).collect();
        let outcome = json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{
            "what":"heightmap","origin":{"x":-12,"z":-12},"radius":12,"truncated":false,
            "heights":heights,"surfaces":surfaces,
            "suggested_pad":{"x":1,"y":63,"z":2,"flatness_delta":0,"water_adjacent":false}}}});
        assert!(outcome.to_string().len() > MAX_RECEIPT_BYTES);
        let compact = compact_receipt(outcome);
        assert!(compact.to_string().len() <= MAX_RECEIPT_BYTES);
        let ev = &compact["result"]["evidence"];
        assert_eq!(ev["what"], "heightmap");
        assert_eq!(ev["origin"]["x"], -12);
        assert_eq!(ev["suggested_pad"]["y"], 63);
    }
    #[test]
    fn compact_fill_receipt_keeps_confirmed_changes_for_world_memory() {
        let changed = json!([{"pos":{"x":390,"y":78,"z":8},
            "from":"minecraft:air","to":"minecraft:cobblestone"}]);
        let skipped: Vec<Value> = (0..300)
            .map(|x| json!({"pos":{"x":x,"y":78,"z":8},"code":"already_correct"}))
            .collect();
        let outcome = json!({"source":"adapter","result":{"status":"done",
            "code":"area_filled","evidence":{"changed":changed,"skipped":skipped}}});
        assert!(outcome.to_string().len() > MAX_RECEIPT_BYTES);
        let compact = compact_receipt(outcome);
        assert!(compact.to_string().len() <= MAX_RECEIPT_BYTES);
        assert_eq!(compact["result"]["evidence"]["changed"], changed);
        assert_eq!(compact["truncated"], true);
        assert_eq!(compact["result"]["evidence"]["truncated"], true);
        assert!(
            !compact["result"]["evidence"]["skipped"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    #[test]
    fn compact_fill_receipt_bounds_large_mutations_after_skipped_sentinel() {
        let changed: Vec<Value> = (0..300)
            .map(|x| {
                json!({"pos":{"x":x,"y":78,"z":8},
                "from":"minecraft:air","to":"minecraft:cobblestone"})
            })
            .collect();
        let compact = compact_receipt(json!({"source":"adapter","result":{
            "status":"done","code":"area_filled","evidence":{
                "changed":changed,"skipped":[{"code":"already_correct"}]}}}));
        assert!(compact.to_string().len() <= MAX_RECEIPT_BYTES);
        assert!(
            !compact["result"]["evidence"]["changed"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            compact["result"]["evidence"]["skipped"],
            json!([{"code":"truncated"}])
        );
        assert_eq!(compact["result"]["evidence"]["truncated"], true);
    }
    #[test]
    fn normalized_observation_key_ignores_volatile_seq_at_captured_at() {
        let a = json!({"seq":1,"at":1000,"body":"h_pip","data":{"pos":{"x":1},"owner":{"snapshot":{"captured_at":999,"ok":true}}}});
        let b = json!({"seq":2,"at":2000,"body":"h_pip","data":{"pos":{"x":1},"owner":{"snapshot":{"captured_at":1234,"ok":true}}}});
        assert_eq!(
            normalized_observation_key(1, &a),
            normalized_observation_key(1, &b)
        );
        assert_ne!(
            normalized_observation_key(1, &a),
            normalized_observation_key(2, &b)
        );
    }
    #[test]
    fn missing_body_rejects_with_no_body_instead_of_uncertain_transport() {
        for missing in [Value::Null, json!(""), json!("   ")] {
            let mc = preflight_action_rejection("mc.goto", &json!({}), &missing).unwrap();
            assert_eq!(mc["source"], "adapter");
            assert_eq!(mc["result"]["status"], "rejected");
            assert_eq!(mc["result"]["code"], "no_body");

            for actor_op in ["skill.run", "actor.assign_program"] {
                let actor = preflight_action_rejection(actor_op, &json!({}), &missing).unwrap();
                assert_eq!(actor["source"], "actor");
                assert_eq!(actor["result"]["status"], "rejected");
                assert_eq!(actor["result"]["code"], "no_body");
            }
        }
        assert!(preflight_action_rejection("mc.goto", &json!({}), &json!("h_pip")).is_none());
        assert!(preflight_action_rejection("skill.run", &json!({}), &json!("h_pip")).is_none());
        assert!(
            preflight_action_rejection("actor.assign_program", &json!({}), &json!("h_pip"))
                .is_none()
        );
        let bad_args =
            preflight_action_rejection("mc.goto", &Value::Null, &json!("h_pip")).unwrap();
        assert_eq!(bad_args["source"], "adapter");
        assert_eq!(bad_args["result"]["code"], "unsupported_op");
        let bad_kb = preflight_action_rejection("kb.recall", &json!({}), &json!("h_pip")).unwrap();
        assert_eq!(bad_kb["source"], "memory/minecraft");
        assert_eq!(bad_kb["result"]["code"], "unsupported_op");
        let bad = preflight_action_rejection("unknown.op", &json!({}), &json!("h_pip")).unwrap();
        assert_eq!(bad["source"], "adapter");
        assert_eq!(bad["result"]["code"], "unsupported_op");
    }
}
