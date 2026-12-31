//! Real product wake/checkpoint path with authored decisions and fake receipts.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{json, Value};

#[test]
fn dispatch_records_manifest_before_receipt_compaction_and_replans_with_it() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Build windows","advertised_ops":["mc.fill_area"]}), &corr).unwrap();
    let steps: Vec<_> = (0..20).map(|i| json!({"part_id":format!("window-{i}"),"skill":"fill_area",
        "args_json":{"x":i*2,"y":65,"z":0,"x2":i*2,"y2":67,"z2":0,"block":"minecraft:glass"}})).collect();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"reply":null,
        "action":{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}}).to_string()}), &corr).unwrap();
    let action = h.actions.iter().find(|a| a.capability == "actor.assign_program").unwrap();
    let id = action.id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor",
        "result":{"status":"done","code":"build_plan_completed","evidence":{"completed_cells":60,
            "completed_steps":20,"total_steps":20,"completed_plan_steps":20}}}).to_string()}), &corr).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let parts = &state["goals"][0]["parts"];
    assert!(!parts.as_array().unwrap().is_empty());
    assert_eq!(parts.as_array().unwrap().last().unwrap()["bounds"], json!([38,65,0,38,67,0]));
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["goal_ledger"]["active"][0]["parts"], *parts);
}
