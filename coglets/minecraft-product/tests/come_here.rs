//! Offline prompt/reducer regression, not a live-model or physical flight claim.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, WORLD};
use serde_json::{Value, json};

#[test]
fn come_here_without_gaze_dispatches_owner_target_and_waits_for_receipt() {
    let mut h = MemoryHost::default();
    let corr = "c".repeat(32);
    h.event(
        WORLD,
        "world.observation",
        json!({"wire_json":json!({
        "method":"mc.state", "params":{"body":"h_pip","data":{
            "kind":"allay", "pos":{"x":8,"y":77,"z":8},
            "owner":{"player":"p_owner","online":true,"pos":{"x":-8.5,"y":77,"z":-4.5}}
        }}
    }).to_string()}),
        &corr,
    )
    .unwrap();
    h.event(USER, "user.request", json!({"intent":"come here",
        "owner_snapshot_json":json!({"pos":{"x":-8.5,"y":77,"z":-4.5},"looking_at":null}).to_string(),
        "advertised_ops":["mc.goto","mc.query"]}), &corr).unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(
        instruction
            .contains("For come here, come to me or come beside me, use come with args_json {}")
    );
    assert!(instruction.contains("does not require looking_at or a command-time gaze target"));
    assert!(instruction.contains("An acknowledgement alone does not satisfy a movement request"));
    let request = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":request,
        "decision_json":json!({"reply":"Coming over.","action":{"skill":"come","args_json":"{}"},"disposition":"needs_help"}).to_string()}), &corr).unwrap();
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .clone();
    assert_eq!(action.args["op"].as_text(), Some("mc.goto"));
    assert_eq!(action.args["args_json"].as_text(), Some("{}"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["flight"]["id"], action.id);
    assert_eq!(
        h.models.len(),
        1,
        "wait for the actual adapter receipt, not the acknowledgement"
    );
    h.event(BODY, "body.receipt", json!({"action_id":action.id,
        "outcome_json":json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string()}), &corr).unwrap();
    let request = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":request,
        "decision_json":json!({"reply":"I'm here.","action":null,"disposition":"done","construction_required":false}).to_string()}), &corr).unwrap();
    assert!(h.actions.iter().any(
        |a| a.capability == "product.report" && a.args["status"].as_text() == Some("answered")
    ));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
}
