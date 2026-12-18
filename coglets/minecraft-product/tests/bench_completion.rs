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
    let before = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), before + 1, "fill must be admitted: {block}");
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
fn overwritten_bench_cells_do_not_count() {
    for cell in [[247, 77, 7], [248, 78, 8], [248, 79, 9]] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Build a bench.",
            "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
        supports(&mut h);
        fill(&mut h, "minecraft:oak_planks", [247, 78, 7], [249, 78, 9]);
        fill(&mut h, "minecraft:oak_planks", [247, 79, 9], [249, 79, 9]);
        fill(&mut h, "minecraft:stone", cell, cell);
        plan(&mut h, json!({"reply":"Done.","disposition":"done"}));
        assert_ne!(last_report(&h).as_deref(), Some("answered"), "overwritten {cell:?}");
    }
}

#[test]
fn confirmed_dig_invalidates_support() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a bench.",
        "advertised_ops":["mc.place","mc.fill_area","mc.dig","mc.query"]}), CORR).unwrap();
    supports(&mut h);
    fill(&mut h, "minecraft:oak_planks", [247, 78, 7], [249, 78, 9]);
    fill(&mut h, "minecraft:oak_planks", [247, 79, 9], [249, 79, 9]);
    plan(&mut h, json!({"action":{"skill":"dig","args_json":json!({"x":247,"y":77,"z":7}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"dug","evidence":{"changed":[{"pos":{"x":247,"y":77,"z":7}}]}}}).to_string()}), CORR).unwrap();
    plan(&mut h, json!({"reply":"Done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn distant_supports_do_not_expand_unbounded_footprints() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a bench.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    supports(&mut h);
    // Inject confirmed distant geometry at the persistence boundary: dispatch validation
    // normally rejects such distant placements before a receipt can be produced.
    let mut state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    for raw in state["active"]["receipts"].as_array_mut().unwrap() {
        let mut row: Value = serde_json::from_str(raw.as_str().unwrap()).unwrap();
        let mut args: Value = serde_json::from_str(row["args_json"].as_str().unwrap()).unwrap();
        for key in ["x", "x2"] { args[key] = json!(if args[key] == 247 { 0 } else { 10000 }); }
        for key in ["z", "z2"] { args[key] = json!(if args[key] == 7 { 0 } else { 10000 }); }
        row["args_json"] = json!(args.to_string());
        *raw = json!(row.to_string());
    }
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&state).unwrap());
    // Unknown oversized geometry abstains, without allocating a 10001x10001 seat.
    plan(&mut h, json!({"reply":"Done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn bench_question_and_non_bench_builds_are_not_gated() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"What is a bench?",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    plan(&mut h, json!({"construction_required":false,"reply":"A seat.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
