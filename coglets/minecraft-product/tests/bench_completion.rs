//! #1069: a `done` claim for a bench is judged on confirmed seat/back/four-support geometry,
//! not on `placed` receipts. Offline replay of the live scan (bench-917-investigation.json);
//! this is not live Fabric/inference proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "97979797979797979797979797979797";

fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn last_report(h: &MemoryHost) -> Option<String> {
    h.actions.iter().rfind(|a| a.capability == "product.report").and_then(|a| a.args["status"].as_text().map(str::to_owned))
}
fn fill(h: &mut MemoryHost, block: &str, lo: [i64; 3], hi: [i64; 3]) {
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn supports(h: &mut MemoryHost) {
    for (x, z) in [(247, 7), (247, 9), (249, 7), (249, 9)] { fill(h, "minecraft:oak_log", [x, 77, z], [x, 77, z]); }
}

#[test]
fn bench_done_claim_requires_full_seat_beneath_the_back() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a park bench here.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    supports(&mut h);
    // Live #1069 scan: seat only over z7..8, back at z9 floating with no seat row beneath it.
    fill(&mut h, "minecraft:oak_planks", [247, 78, 7], [249, 78, 8]);
    fill(&mut h, "minecraft:oak_planks", [247, 79, 9], [249, 79, 9]);
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    plan(&mut h, json!({"reply":"The bench is done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "bench without a full seat must not settle as answered");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports);
    assert_eq!(h.models.len(), before + 1, "planner must receive bench_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("bench_incomplete") && reason.contains("(247,78,9)"), "{reason}");
    // Repair: fill the seat row beneath the back; the claim is then accepted.
    fill(&mut h, "minecraft:oak_planks", [247, 78, 9], [249, 78, 9]);
    plan(&mut h, json!({"reply":"The bench is done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn bench_done_claim_requires_all_four_supports_and_a_back() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a bench.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    for (x, z) in [(247, 7), (247, 9), (249, 7)] { fill(&mut h, "minecraft:oak_log", [x, 77, z], [x, 77, z]); }
    fill(&mut h, "minecraft:oak_planks", [247, 78, 7], [249, 78, 9]);
    plan(&mut h, json!({"reply":"Done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "three supports must not satisfy the bench");
}

#[test]
fn bench_question_and_non_bench_builds_are_not_gated() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"What is a bench?",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    plan(&mut h, json!({"construction_required":false,"reply":"A seat.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
