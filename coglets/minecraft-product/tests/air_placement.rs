//! #1144: authored failed-tree decisions, not live-model/world completion proof.
use craftmax_minecraft_product::{Step, skill};
use serde_json::json;
mod common;

#[test]
fn failed_tree_air_fill_replans_before_world_dispatch() {
    use craftmax_minecraft_product::{USER, PLANNER};
    let mut h = common::MemoryHost::default();
    let corr = "14141414141414141414141414141414";
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree here.",
        "advertised_ops":["mc.fill_area","mc.dig","mc.query"]}), corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    let before = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({
        "action":{"skill":"fill_area","args_json":json!({"block":"minecraft:air",
            "x":344,"x2":344,"y":78,"y2":78,"z":8,"z2":8}).to_string()}
    }).to_string()}), corr).unwrap();
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), before);
    assert_eq!(h.models.len(), 2, "invalid placement must produce a corrective planner round");
    let state: serde_json::Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("cannot place air") && reason.contains("clear_area"), "{reason}");
}

#[test]
fn placement_skills_cannot_clear_with_air() {
    for block in ["minecraft:air", "minecraft:cave_air", "minecraft:void_air"] {
        let fills = json!({"x":344,"y":78,"z":8,"x2":344,"y2":78,"z2":8,"block":block});
        let cases = [
            ("fill_area", fills.clone()),
            ("place", json!({"x":344,"y":78,"z":8,"block":block})),
            ("blueprint", json!({"x":344,"y":78,"z":8,"shape":"pillar","size":{"x":1,"y":1,"z":1},"block":block})),
            ("build_plan", json!({"steps":[{"skill":"fill_area","args_json":fills.to_string()}]})),
        ];
        for (name, args) in cases {
            assert!(skill(&Step { skill:name.into(), args_json:args.to_string() }).is_err(),
                "{name} accepted {block}; air placement is not clearing");
        }
    }
}

#[test]
fn foliage_placement_and_explicit_clearing_remain_available() {
    let fills = json!({"x":342,"y":78,"z":8,"x2":343,"y2":78,"z2":8,"block":"minecraft:spruce_leaves"});
    assert!(skill(&Step { skill:"fill_area".into(), args_json:fills.to_string() }).is_ok());
    assert!(skill(&Step { skill:"build_plan".into(), args_json:json!({"steps":[{"skill":"fill_area","args_json":fills.to_string()}]}).to_string() }).is_ok());
    let clear = json!({"x":344,"y":78,"z":8,"x2":344,"y2":78,"z2":8,"floor_y":77,"blocks":["minecraft:stone"]});
    assert!(skill(&Step { skill:"clear_area".into(), args_json:clear.to_string() }).is_ok());
}

const CORR: &str = "15151515151515151515151515151515";
fn plan(h: &mut common::MemoryHost, decision: serde_json::Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(craftmax_minecraft_product::PLANNER, "model.result",
        json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn fill(h: &mut common::MemoryHost, block: &str, lo: [i64; 3], hi: [i64; 3]) {
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(craftmax_minecraft_product::BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn tier(h: &mut common::MemoryHost, y: i64, r: i64) {
    for (lo, hi) in [([344 - r, y, 8 - r], [344 + r, y, 7]), ([344 - r, y, 9], [344 + r, y, 8 + r]),
        ([344 - r, y, 8], [343, y, 8]), ([345, y, 8], [344 + r, y, 8])] {
        fill(h, "minecraft:spruce_leaves", lo, hi);
    }
}
fn last_report(h: &common::MemoryHost) -> Option<String> {
    h.actions.iter().rfind(|a| a.capability == "product.report").and_then(|a| a.args["status"].as_text().map(str::to_owned))
}

/// #1144 recorded run: after a rejected `fill_area(air)` clear attempt the tree had no foliage tiers.
/// Recovery = corrective round, then real foliage; a done claim is only accepted once tiers exist.
#[test]
fn tree_recovers_from_rejected_air_fill_and_completes_layered_foliage() {
    use craftmax_minecraft_product::USER;
    let mut h = common::MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree here.",
        "advertised_ops":["mc.fill_area","mc.place","mc.dig","mc.query"]}), CORR).unwrap();
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    let acts = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    plan(&mut h, json!({"construction_required":true,"action":{"skill":"fill_area","args_json":json!({"block":"minecraft:air",
        "x":344,"x2":344,"y":78,"y2":78,"z":8,"z2":8}).to_string()}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), acts, "air fill must not reach the world");
    // The planner gets the corrective round; a premature done claim is still refused for missing foliage.
    let before = h.models.len();
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
    assert_eq!(h.models.len(), before + 1, "tree_incomplete feedback expected");
    for (y, r) in [(78, 2), (79, 2), (80, 1)] { tier(&mut h, y, r); }
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
