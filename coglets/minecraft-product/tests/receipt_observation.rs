//! Authored receipt samples, not Paper execution evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{json, Value};

fn flight() -> (MemoryHost, String, String) {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Place stone","play_profile":"creative-sandbox"}), &corr).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"action":{
        "skill":"place","args_json":json!({"x":0,"y":70,"z":0,"block":"minecraft:stone"}).to_string()
    }}).to_string()}), &corr).unwrap();
    let id = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    (h, corr, id)
}

#[test]
fn receipt_sample_reaches_the_next_planner_in_the_same_step() {
    let (mut h, corr, id) = flight();
    let wire = json!({"method":"mc.state","params":{"body":"h_pip","data":{"pos":{"x":19,"y":70,"z":0}}}}).to_string();
    h.event(BODY, "body.receipt", json!({"action_id":id,"observation_wire_json":wire,
        "outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}), &corr).unwrap();
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["observation_wire_json"], wire);
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
}

#[test]
fn malformed_and_oversized_samples_refuse_before_advancing_the_flight() {
    for sample in [json!(42), json!("x".repeat(16385))] {
        let (mut h, corr, id) = flight();
        let files = h.files.clone();
        assert!(h.event(BODY, "body.receipt", json!({"action_id":id,"observation_wire_json":sample,
            "outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}), &corr).is_err());
        assert_eq!(h.files, files);
        assert_eq!(h.models.len(), 1);
    }
}
