//! Offline replay of the L1 Christmas-tree silent Fast handoff (#1109).
//! Authored completions prove acknowledgement eligibility/order, not live latency.
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn silent_fast_tree_handoff_keeps_round_one_ack_before_query() {
    let mut h = MemoryHost::default();
    let corr = "a".repeat(32);
    h.event(USER, "user.request", json!({
        "intent":"Build a Christmas tree here",
        "fast_concierge":true,
        "advertised_ops":["mc.query", "mc.place", "mc.goto"],
        "command_owner_snapshot":{
            "pos":{"x":340.5,"y":77,"z":8.5},
            "looking_at":{"block":"minecraft:spruce_leaves","x":342,"y":78,"z":8}
        }
    }), &corr).unwrap();
    let fast = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":fast,
        "decision_json":r#"{"route":"plan","concierge_reply":null}"#}), &corr).unwrap();
    // #1126: a null Fast ack is replaced by a deterministic intent-only ack, spoken before Slow runs.
    let says = |h: &MemoryHost| h.actions.iter().filter(|a| a.capability == "face.say").count();
    assert_eq!(says(&h), 1);
    let slow = h.models.last().unwrap();
    assert_eq!(slow.model, "minecraft-planner");
    let prompt: Value = serde_json::from_str(slow.input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"], true, "fallback ack already spoke");
    assert_eq!(prompt["concierge_reply"], "On it.");
    let id = slow.id.clone();
    let result = json!({"request_id":id,"decision_json":json!({
        "reply":"I'll check the site and build the tree.",
        "action":{"skill":"query","args_json":"{\"what\":\"inventory\"}"}
    }).to_string()});
    h.event(PLANNER, "model.result", result.clone(), &corr).unwrap();
    let speech = h.actions.iter().position(|a| a.capability == "face.say").unwrap();
    assert_eq!(h.actions[speech].args["text"].as_text(), Some("On it."));
    let query = h.actions.iter().position(|a| a.capability == "minecraft.act").unwrap();
    assert!(speech < query, "ack must not wait for construction or query receipts");
    let count = h.actions.len();
    h.event(PLANNER, "model.result", result, &corr).unwrap();
    assert_eq!(h.actions.len(), count, "replayed result cannot repeat speech or query");
}
