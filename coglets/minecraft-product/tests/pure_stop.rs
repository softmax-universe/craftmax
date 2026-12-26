//! Standalone cancellation is deterministic and never re-enters the planner.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, is_pure_stop};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
const PATH: &str = "/data/minecraft-product.json";
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files[PATH]).unwrap()
}
fn steer(h: &mut MemoryHost, text: &str) {
    h.event(
        USER,
        "user.steer",
        json!({"text":text,"supersede":true,"admission_reply":"On it now."}),
        CORR,
    )
    .unwrap();
}
fn receipt(h: &mut MemoryHost, id: &str) {
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"cancelled","evidence":{}}}).to_string()}),CORR).unwrap();
}
fn replies(h: &MemoryHost) -> Vec<&str> {
    h.actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .map(|a| a.args["text"].as_text().unwrap())
        .collect()
}
#[test]
fn exact_stop_cues_only() {
    for text in [
        "stop",
        "stop now",
        "stop it",
        "stop that",
        "stop please",
        "please stop",
        "cancel",
        "cancel that",
        "cancel it",
        "never mind",
        "nevermind",
        "forget it",
        "Pip, stop!",
        "Hey Pip: Cancel.",
    ] {
        assert!(is_pure_stop(text), "{text}");
    }
    for text in [
        "stop and come here",
        "cancel the trees",
        "don't stop",
        "if it rains, stop",
        "please stop and follow me",
        "stopwatch",
        "",
    ] {
        assert!(!is_pure_stop(text), "{text}");
    }
}
#[test]
fn active_follow_stop_speaks_once_and_retires_without_slow_or_duplicate_stop() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(
        &req,
        json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":5}"}),
    );
    let id = state(&h)["active"]["flight"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(state(&h)["active"]["flight"]["op"], "mc.follow");
    let models = h.models.len();
    h.actions.clear();
    steer(&mut h, "Pip, Stop!");
    let s = state(&h);
    assert_eq!(s["active"]["flight"]["superseded"], true);
    assert_eq!(s["active"]["cancel_requested"], true);
    assert_eq!(s["active"]["queue"], json!([]));
    assert_eq!(s["goal_stack"], json!([]));
    assert_eq!(replies(&h), vec!["Stopping."]);
    receipt(&mut h, &id);
    let s = state(&h);
    assert!(s["active"].is_null());
    assert!(s["goal"].is_null());
    assert!(s["goal_snapshot"].is_null());
    assert_eq!(s["goal_receipts"], json!([]));
    assert!(s["settled"]["flight"].is_null());
    assert_eq!(s["settled"]["correlation"], CORR);
    assert_eq!(h.models.len(), models);
    assert_eq!(replies(&h), vec!["Stopping."]);
    assert!(!h.actions.iter().any(|a| a.capability == "mc.stop"));
    // A late duplicate receipt cannot restart the job or speak again.
    receipt(&mut h, &id);
    assert_eq!(h.models.len(), models);
    assert_eq!(replies(&h), vec!["Stopping."]);
}
#[test]
fn invalid_receipts_do_not_retire_cancellation() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(
        &req,
        json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":5}"}),
    );
    let id = state(&h)["active"]["flight"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    h.actions.clear();
    steer(&mut h, "Stop");
    let models = h.models.len();
    for outcome in [
        json!({"source":"actor","result":{"status":"cancelled"}}),
        json!({"source":"adapter","result":{"status":"running"}}),
    ] {
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":id,"outcome_json":outcome.to_string()}),
            CORR,
        )
        .unwrap();
        assert_eq!(state(&h)["active"]["cancel_requested"], true);
        assert_eq!(h.models.len(), models);
        assert_eq!(replies(&h), vec!["Stopping."]);
    }
    receipt(&mut h, &id);
    assert!(state(&h)["active"].is_null());
}
#[test]
fn idle_stop_ignores_admission_ack_and_fast_concierge() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Stop","fast_concierge":true,"admission_reply":"On it."}),
        CORR,
    )
    .unwrap();
    assert_eq!(replies(&h), vec!["Stopped."]);
    assert!(h.models.is_empty());
    assert!(state(&h)["active"].is_null());
    assert_eq!(state(&h)["settled"]["correlation"], CORR);
}
#[test]
fn stop_while_planning_ignores_late_model_result() {
    let mut h = MemoryHost::default();
    let id = h.request();
    h.actions.clear();
    steer(&mut h, "Never mind");
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"reply":"Done.","action":{"skill":"stop","args_json":"{}"}}).to_string()}),CORR).unwrap();
    assert_eq!(replies(&h), vec!["Stopped."]);
    assert_eq!(h.models.len(), 1);
    assert!(state(&h)["active"].is_null());
}
#[test]
fn later_steer_cannot_resume_cancelled_work() {
    for settled in [false, true] {
        for adjustment in ["What time is it?", "also tell me the time", "yes"] {
            let mut h = MemoryHost::default();
            let req = h.request();
            h.plan(
                &req,
                json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":5}"}),
            );
            let id = state(&h)["active"]["flight"]["id"]
                .as_str()
                .unwrap()
                .to_owned();
            steer(&mut h, "Stop");
            if settled {
                receipt(&mut h, &id);
            }
            steer(&mut h, adjustment);
            assert_eq!(state(&h)["active"]["intent"], adjustment);
            assert_eq!(state(&h)["goal_stack"], json!([]));
            if !settled {
                receipt(&mut h, &id);
            }
            let request_id = state(&h)["active"]["model"].as_str().unwrap().to_owned();
            let models = h.models.len();
            h.event(PLANNER,"model.result",json!({"request_id":request_id,
                "decision_json":json!({"reply":"It is noon.","disposition":"done","resume_suspended":true}).to_string()}),CORR).unwrap();
            assert_eq!(
                h.models.len(),
                models,
                "settled={settled}, adjustment={adjustment}"
            );
            assert_eq!(state(&h)["goal_stack"], json!([]));
            assert!(state(&h)["active"].is_null());
        }
    }
}
#[test]
fn compound_pivot_still_uses_slow_after_cancellation() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(
        &req,
        json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":5}"}),
    );
    let id = state(&h)["active"]["flight"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let models = h.models.len();
    steer(&mut h, "stop and come here");
    receipt(&mut h, &id);
    assert_eq!(h.models.len(), models + 1);
    assert!(!state(&h)["active"]["model"].is_null());
}
