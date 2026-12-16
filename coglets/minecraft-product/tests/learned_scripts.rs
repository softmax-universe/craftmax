//! Native registration and dispatch of executable skill metadata (no world execution claim).
use craftmax_minecraft_product::{USER, PLANNER};
use serde_json::json;
mod common;
use common::MemoryHost;

fn patch() -> serde_json::Value {
    json!({"kind":"script","id":"learned_patrol","description":"Patrol using a count parameter",
        "target":"js-sandbox-v1","digest":format!("sha256:{}", "a".repeat(64)),
        "params_schema":{"type":"object","properties":{"count":{"type":"integer"}},"required":["count"]}})
}
#[test]
fn script_is_registered_advertised_and_dispatched_with_params() {
    let mut h = MemoryHost::default();
    h.event(USER, "factory.patch", json!({"recipe_json":patch().to_string()}), &"0".repeat(32)).unwrap();
    let req = h.request();
    let prompt = h.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(prompt.contains("learned_patrol"));
    assert!(prompt.contains("params_schema"));
    h.plan(&req, json!({"skill":"learned_patrol","args_json":"{\"count\":100}"}));
    let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap();
    assert_eq!(action.args["op"].as_text(), Some("learned.script"));
    let args: serde_json::Value = serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(args["id"], "learned_patrol");
    assert_eq!(args["params"]["count"], 100);
    assert_eq!(args["digest"], format!("sha256:{}", "a".repeat(64)));
}
#[test]
fn invalid_patch_or_non_object_params_never_dispatch() {
    let mut h = MemoryHost::default();
    let mut invalid = patch(); invalid["steps"] = json!([{"skill":"stop","args_json":"{}"}]);
    assert!(h.event(USER, "factory.patch", json!({"recipe_json":invalid.to_string()}), &"0".repeat(32)).is_err());
    h.event(USER, "factory.patch", json!({"recipe_json":patch().to_string()}), &"0".repeat(32)).unwrap();
    let req = h.request();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({
        "reply":null,"action":{"skill":"learned_patrol","args_json":"[]"}}).to_string()}), &"1".repeat(32)).unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
