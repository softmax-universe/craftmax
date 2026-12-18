//! #1081: standalone adapter clears must invalidate earlier foliage evidence.
//! Scripted product receipts, not live Fabric proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{json, Value};
const CORR: &str = "98989898989898989898989898989898";
fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn fill(h: &mut MemoryHost, block: &str, lo: [i64; 3], hi: [i64; 3]) {
    plan(h, json!({"completion_requirements":[],"construction_required":true,"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn completion_after_clear(blocks: Value, floor_y: i64) -> (bool, Value) {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree.",
        "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), CORR).unwrap();
    fill(&mut h, "minecraft:spruce_log", [344,77,8], [344,80,8]);
    for (y,r) in [(78,2),(79,2),(80,1)] {
        for (lo,hi) in [([344-r,y,8-r],[344+r,y,7]), ([344-r,y,9],[344+r,y,8+r]),
            ([344-r,y,8],[343,y,8]), ([345,y,8],[344+r,y,8])] {
            fill(&mut h,"minecraft:spruce_leaves",lo,hi);
        }
    }
    // Force the adapter receipt path: the clear_area skill normally delegates to an actor.
    // Persist a verified direct mc.clear_area receipt as emitted by the body/coordinator.
    let mut state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    state["active"]["receipts"].as_array_mut().unwrap().push(json!(json!({
        "op":"mc.clear_area","args_json":json!({"x":343,"y":80,"z":7,"x2":345,"y2":80,"z2":9,
            "floor_y":floor_y,"blocks":blocks}).to_string(),"verified":true,
        "outcome":{"source":"adapter","result":{"status":"done","code":"area_cleared",
            "evidence":{"changed":[{"pos":{"x":343,"y":80,"z":7}}]}}}
    }).to_string()));
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&state).unwrap());
    plan(&mut h,json!({"reply":"Done.","disposition":"done","construction_required":true}));

    let answered = h.actions.iter().filter(|a| a.capability=="product.report")
        .any(|a| a.args["status"].as_text()==Some("answered"));
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    (answered, prompt)
}
#[test]
fn standalone_clear_cannot_leave_phantom_foliage_at_completion() {
    let (answered, prompt) = completion_after_clear(json!(["minecraft:spruce_leaves"]), 79);
    assert!(!answered, "cleared tier cannot remain completion evidence");
    assert!(prompt["plan_validation_errors"].to_string().contains("tree_incomplete"));
}
#[test]
fn unrelated_clear_filter_preserves_tree_completion() {
    assert!(completion_after_clear(json!(["minecraft:stone"]), 79).0);
}
#[test]
fn protected_floor_preserves_tree_completion() {
    assert!(completion_after_clear(json!(["minecraft:spruce_leaves"]), 80).0);
}
