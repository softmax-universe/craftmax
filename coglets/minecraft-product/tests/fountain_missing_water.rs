//! #1151: offline replay of the reported five stone fills, not live fluid acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
fn decide(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn fill(h: &mut MemoryHost, lo: [i64; 3], hi: [i64; 3], block: &str, requirements: Value) {
    decide(h, json!({"construction_required":true,"completion_requirements":requirements,
        "action":{"skill":"fill_area","args_json":json!({"x":lo[0],"y":lo[1],"z":lo[2],
            "x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"area_filled","evidence":{"changed":[
            {"pos":{"x":lo[0],"y":lo[1],"z":lo[2]},"to":block}]}}}).to_string()}), CORR).unwrap();
}
#[test]
fn stone_only_fountain_cannot_finish_even_without_declared_water() {
    for requirements in [json!([]), json!([{"name":"stone basin","any_of":["minecraft:stone_bricks"]}]),
        json!([{"name":"basin","any_of":["minecraft:stone_bricks","minecraft:water"]}])] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Build a small stone fountain here.",
            "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
        for (lo, hi) in [([296,77,8],[302,77,14]), ([296,78,8],[302,78,8]),
            ([296,78,14],[302,78,14]), ([296,78,9],[296,78,13]), ([302,78,9],[302,78,13])] {
            fill(&mut h, lo, hi, "minecraft:stone_bricks", requirements.clone());
        }
        decide(&mut h, json!({"reply":"Done.","disposition":"done"}));
        assert!(!h.actions.iter().any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("Done.")),
            "stone-only fountain must replan rather than claim completion");
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["plan_validation_errors"].to_string().contains("basin water"));
        // Continue normal receipt-driven construction after the missing-water feedback.
        fill(&mut h, [297,78,9], [301,78,10], "minecraft:water", json!([]));
        decide(&mut h, json!({"reply":"Water placed.","disposition":"done"}));
        assert!(h.actions.iter().any(|a| a.capability == "product.report" && a.args["status"].as_text() == Some("answered")));
    }
}
