//! #987: offline planner-contract regression (scripted receipts), not live Fabric/inference proof.
//! A Christmas tree must not settle `answered` on a `done` claim while verified receipts hold only
//! a lopsided canopy (the verifier's "tree layered foliage missing").
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "98989898989898989898989898989898";

fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn fill(h: &mut MemoryHost, block: &str, lo: [i64; 3], hi: [i64; 3]) {
    plan(h, json!({"construction_required":true,"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn last_report(h: &MemoryHost) -> Option<String> {
    h.actions.iter().rfind(|a| a.capability == "product.report").and_then(|a| a.args["status"].as_text().map(str::to_owned))
}
fn leaf_tier(h: &mut MemoryHost, y: i64, r: i64) {
    // Four non-overlapping strips around the trunk at (344, 8) so every cardinal direction is covered.
    for (lo, hi) in [([344 - r, y, 8 - r], [344 + r, y, 7]), ([344 - r, y, 9], [344 + r, y, 8 + r]),
        ([344 - r, y, 8], [343, y, 8]), ([345, y, 8], [344 + r, y, 8])] {
        fill(h, "minecraft:spruce_leaves", lo, hi);
    }
}

#[test]
fn christmas_tree_done_claim_requires_layered_foliage_in_all_four_directions() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    // Observed failure: one east-only leaf fill, then a done claim.
    fill(&mut h, "minecraft:spruce_leaves", [345, 78, 8], [346, 78, 8]);
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "lopsided canopy must not settle as answered");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports + 0,
        "no terminal report for a rejected completion claim");
    assert_eq!(h.models.len(), before + 1, "planner must receive tree_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"]["validation_errors"][0]["reason"].as_str().unwrap().contains("tree_incomplete"));
    // Repair: three full tiers (all four directions), then the claim is accepted.
    leaf_tier(&mut h, 78, 2);
    leaf_tier(&mut h, 79, 2);
    leaf_tier(&mut h, 80, 1);
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
