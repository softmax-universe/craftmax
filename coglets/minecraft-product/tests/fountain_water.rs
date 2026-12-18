//! #1080: offline planner/receipt contract, not physical basin/flow acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
fn decide(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn receipt(h: &mut MemoryHost, result: Value) {
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,
        "outcome_json":json!({"source":"adapter","result":result}).to_string()}), CORR).unwrap();
}
fn changed(block: &str) -> Value {
    json!({"status":"done","code":"area_filled","evidence":{"changed":[
        {"pos":{"x":1,"y":70,"z":0},"to":block}]}})
}

#[test]
fn successful_stone_fill_cannot_settle_declared_basin_water_and_recovery_can() {
    for water in [None, Some(changed("minecraft:water")),
        Some(json!({"status":"refused","code":"out_of_reach"})),
        Some(json!({"status":"done","code":"area_filled","evidence":{"changed":[]}}))] {
        let expected = if water.as_ref().is_some_and(|r| r["evidence"]["changed"][0]["to"] == "minecraft:water") { "answered" } else if water.as_ref().is_some_and(|r| r["status"] == "refused") { "needs_help" } else { "uncertain" };
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Build a round stone-brick fountain here with a water basin.",
            "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
        decide(&mut h, json!({"construction_required":true,"completion_requirements":[
            {"name":"stone basin","any_of":["minecraft:stone_bricks"]},
            {"name":"basin water","any_of":["minecraft:water"]}],
            "action":{"skill":"fill_area","args_json":"{\"x\":1,\"y\":70,\"z\":0,\"x2\":2,\"y2\":70,\"z2\":0,\"block\":\"minecraft:stone_bricks\"}"}}));
        receipt(&mut h, changed("minecraft:stone_bricks"));
        // Exactly the reported failure shape: a successful stone fill followed by done.
        decide(&mut h, json!({"disposition":"done","reply":"Done.","completion_requirements":[]}));
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["plan_validation_errors"].to_string().contains("basin water"));
        assert!(!h.actions.iter().any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("Done.")));
        if let Some(result) = water {
            decide(&mut h, json!({"action":{"skill":"fill_area","args_json":"{\"x\":1,\"y\":71,\"z\":0,\"x2\":2,\"y2\":71,\"z2\":0,\"block\":\"minecraft:water\"}"}}));
            receipt(&mut h, result);
        }
        for _ in 0..3 { decide(&mut h, json!({"disposition":"done","reply":"Done.","completion_requirements":[]})); }
        let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
        if expected == "answered" {
            assert_eq!(report.args["status"].as_text(), Some("answered"));
        } else {
            assert!(matches!(report.args["status"].as_text(), Some("uncertain" | "needs_help")));
        }
    }
}
