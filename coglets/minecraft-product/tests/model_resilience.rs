//! Offline reducer policy: model retries never replay world effects.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
#[test]
fn transient_model_error_retries_then_succeeds_without_abort_speech() {
    let mut h = MemoryHost::default();
    let first = h.request();
    let corr = "1".repeat(32);
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":first,"error":"timeout"}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
    // An old completion cannot replace the retried plan.
    h.plan(&first, json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let next = h.models.last().unwrap().id.clone();
    h.plan(&next, json!({"skill":"come","args_json":"{}"}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    assert!(!format!("{:?}", h.actions).contains("couldn't get a plan"));
}
#[test]
fn exhausted_model_retries_preserve_receipts_and_resume_without_replay() {
    let mut h = MemoryHost::default();
    let first = h.request();
    let corr = "1".repeat(32);
    h.plan(&first, json!({"skill":"come","args_json":"{}"}));
    let flight = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&corr).unwrap();
    let before = state(&h)["active"]["receipts"].clone();
    for _ in 0..3 {
        let id = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":id,"error":"transient"}),
            &corr,
        )
        .unwrap();
    }
    assert!(state(&h)["active"].is_null());
    assert_eq!(state(&h)["settled"]["receipts"], before);
    let count = h.models.len();
    h.event(USER, "user.steer", json!({"text":"continue"}), &corr)
        .unwrap();
    assert_eq!(h.models.len(), count + 1);
    assert_eq!(state(&h)["active"]["receipts"], before);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
}
#[test]
fn new_continue_turn_preserves_settled_owner_corrections() {
    let mut h = MemoryHost::default();
    h.request();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.steer",
        json!({"text":"use birch, not oak","owner_snapshot_json":"{\"pos\":{\"x\":8}}"}),
        &corr,
    )
    .unwrap();
    let before = state(&h)["active"].clone();
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"error":"temporary","retryable":false}),
        &corr,
    )
    .unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"continue"}),
        &"2".repeat(32),
    )
    .unwrap();
    let resumed = state(&h)["active"].clone();
    assert_eq!(resumed["intent"], before["intent"]);
    assert_eq!(
        resumed["command_owner_snapshot"],
        before["command_owner_snapshot"]
    );
    assert_eq!(resumed["correlation"], "2".repeat(32));
    assert_eq!(resumed["receipts"], before["receipts"]);
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
#[test]
fn host_exhaustion_or_permanent_error_does_not_multiply_retry_budget() {
    let mut h = MemoryHost::default();
    let id = h.request();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"error":"HTTP 401","retryable":false}),
        &"1".repeat(32),
    )
    .unwrap();
    assert_eq!(h.models.len(), 1);
    assert!(state(&h)["settled"].is_object());
}
