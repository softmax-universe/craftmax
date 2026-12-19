//! #1151: offline replay of the reported stone fills, not live fluid acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
fn decide(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn fill(h: &mut MemoryHost, lo: [i64; 3], hi: [i64; 3], block: &str, requirements: Value) {
    decide(h, json!({"construction_required":true,"completion_requirements":requirements,
        "action":{"skill":"fill_area","args_json":json!({"x":lo[0],"y":lo[1],"z":lo[2],
            "x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
}
#[test]
fn stone_or_water_alternative_cannot_declare_the_fountain_basin() {
    // #1151: stone fills settled a fountain because water was declared as an any_of alternative.
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a round stone-brick fountain here with a water basin.",
        "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
    let before = h.actions.len();
    fill(&mut h, [296, 77, 8], [302, 77, 14], "minecraft:stone_bricks",
        json!([{"name":"basin","any_of":["minecraft:stone_bricks","minecraft:water"]}]));
    assert_eq!(h.actions.len(), before, "mixed solid-or-water requirement must be rejected, not dispatched");
    assert!(prompt(&h)["plan_validation_errors"].to_string().contains("minecraft:water must be its own requirement"));
    // Corrected declaration with a separate water requirement proceeds normally.
    fill(&mut h, [296, 77, 8], [302, 77, 14], "minecraft:stone_bricks",
        json!([{"name":"stone basin","any_of":["minecraft:stone_bricks"]},{"name":"basin water","any_of":["minecraft:water"]}]));
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"area_filled","evidence":{"changed":[
            {"pos":{"x":296,"y":77,"z":8},"to":"minecraft:stone_bricks"}]}}}).to_string()}), CORR).unwrap();
    decide(&mut h, json!({"reply":"Done.","disposition":"done"}));
    assert!(prompt(&h)["plan_validation_errors"].to_string().contains("basin water"));
}
#[test]
fn guidance_requires_water_for_every_fountain_as_its_own_requirement() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a small stone fountain here.",
        "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
    let text = prompt(&h)["output"]["completion_requirements"].as_str().unwrap().to_owned();
    assert!(text.contains("its own requirement") && text.contains("fountains need it by default"));
}

#[test]
fn water_with_ice_alternative_is_rejected_and_water_alone_accepted() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Fill the trench with water.",
        "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
    let before = h.actions.len();
    fill(&mut h, [1, 70, 1], [3, 70, 3], "minecraft:packed_ice",
        json!([{"name":"fill","any_of":["minecraft:water","minecraft:packed_ice"]}]));
    assert_eq!(h.actions.len(), before);
    fill(&mut h, [1, 70, 1], [3, 70, 3], "minecraft:water",
        json!([{"name":"fill","any_of":["minecraft:water"]}]));
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
}

#[test]
fn fountain_without_declared_water_requirement_cannot_settle_on_stone_only() {
    // #1226: the planner declared only stone features (or `[]`), built the basin rim and claimed done
    // with no water; independent verification then refused "fountain water basin missing".
    for requirements in [json!([]), json!([{"name":"stone basin","any_of":["minecraft:stone_bricks"]}])] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Build a small stone fountain here.",
            "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
        fill(&mut h, [296, 77, 8], [302, 77, 14], "minecraft:stone_bricks", requirements);
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
            "result":{"status":"done","code":"area_filled","evidence":{"changed":[
                {"pos":{"x":296,"y":77,"z":8},"to":"minecraft:stone_bricks"}]}}}).to_string()}), CORR).unwrap();
        decide(&mut h, json!({"reply":"Done.","disposition":"done"}));
        assert!(prompt(&h)["plan_validation_errors"].to_string().contains("fountain water"),
            "stone-only fountain must be bounced back for water");
    }
}

#[test]
fn dry_fountain_does_not_require_water() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a dry stone fountain here.",
        "advertised_ops":["mc.fill_area"]}), CORR).unwrap();
    fill(&mut h, [296, 77, 8], [302, 77, 14], "minecraft:stone_bricks", json!([]));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"area_filled","evidence":{"changed":[
            {"pos":{"x":296,"y":77,"z":8},"to":"minecraft:stone_bricks"}]}}}).to_string()}), CORR).unwrap();
    decide(&mut h, json!({"reply":"Done.","disposition":"done"}));
    assert!(!prompt(&h)["plan_validation_errors"].to_string().contains("fountain water"));
}
