//! Real guest wake/checkpoints with authored model output, not live inference.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "11111111111111111111111111111111";
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
fn result(h: &mut MemoryHost, id: &str, value: Value) {
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":value.to_string()}), CORR).unwrap();
}
fn latest(h: &mut MemoryHost, value: Value) {
    result(h, &h.models.last().unwrap().id.clone(), value);
}
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}

// behavior: product.rapid-build-refinement
#[test]
fn rapid_house_wall_edits_fence_old_drafts_without_superseding_the_build() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build me a house","fast_concierge":true}), CORR).unwrap();
    latest(&mut h, json!({"route":"plan","concierge_reply":"Building you a house."}));
    let old_draft = h.models.last().unwrap().id.clone();
    h.event(USER, "user.steer", json!({"text":"Oh make the walls red actually","fast_concierge":true}), CORR).unwrap();
    let first_fast = h.models.last().unwrap().id.clone();
    h.event(USER, "user.steer", json!({"text":"I said to make the walls red","fast_concierge":true}), CORR).unwrap();
    let current_fast = h.models.last().unwrap().id.clone();
    let before = state(&h);
    result(&mut h, &old_draft, json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:oak_planks\"}"}}));
    result(&mut h, &first_fast, json!({"steer_kind":"replace","concierge_reply":"Stale reply."}));
    let mut after_stale = state(&h);
    let mut before_stale = before.clone();
    // Delivery high-water advances even for ignored stale messages.
    assert!(after_stale["seen"][PLANNER].as_u64().unwrap() > before_stale["seen"][PLANNER].as_u64().unwrap());
    after_stale.as_object_mut().unwrap().remove("seen");
    before_stale.as_object_mut().unwrap().remove("seen");
    assert_eq!(after_stale, before_stale, "stale drafts/classifications cannot mutate current work");
    assert_eq!(state(&h)["active"]["model"], current_fast);
    latest(&mut h, json!({"steer_kind":"refine","concierge_reply":"Updating the walls."}));
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    let after = state(&h);
    assert_eq!(after["active"]["goal_uid"], before["active"]["goal_uid"]);
    assert!(prompt(&h)["active_request"].as_str().unwrap().starts_with("Build me a house"));
    let requests = prompt(&h)["recent_user_requests"].to_string();
    assert!(requests.contains("Oh make the walls red actually"));
    assert!(requests.contains("I said to make the walls red"));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let spoken: Vec<_> = h.actions.iter().filter(|a| a.capability == "face.say").collect();
    assert_eq!(spoken.len(), 2, "each current response acknowledges before Slow or any receipt");
}

#[test]
fn wall_refinement_keeps_live_placement_and_confirmed_progress_through_receipt_race() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build me a house"}), CORR).unwrap();
    latest(&mut h, json!({"build_brief":"Hollow house with a roof and walls.","action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:oak_planks\"}"}}));
    let before = state(&h);
    let action = before["active"]["flight"]["id"].clone();
    h.event(USER, "user.steer", json!({"text":"Oh make the walls red actually","fast_concierge":true}), CORR).unwrap();
    let fast = h.models.last().unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"changed":[{"x":0,"y":70,"z":0,"from":"minecraft:air","to":"minecraft:oak_planks"}]}}}).to_string()}), CORR).unwrap();
    assert_eq!(state(&h)["active"]["model"], fast);
    latest(&mut h, json!({"steer_kind":"refine","concierge_reply":"Updating the walls."}));
    let after = state(&h);
    assert_eq!(after["active"]["goal_uid"], before["active"]["goal_uid"]);
    assert_eq!(after["active"]["build_plan"], before["active"]["build_plan"]);
    assert_eq!(after["active"]["construction_required"], true);
    assert!(prompt(&h)["adapter_receipts_json"].to_string().contains("minecraft:oak_planks"));
    assert!(after["active"]["flight"].is_null());
    assert!(!h.actions.iter().any(|a| a.args.get("op").and_then(|v| v.as_text()) == Some("mc.stop")));
}
