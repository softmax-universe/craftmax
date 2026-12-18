//! #1017: a furnished cottage `done` claim after only clear/fill receipts must continue, not settle.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const COTTAGE: &str = "Build a furnished cottage here with windows, a door, a bed, a table and chairs.";

fn snap() -> String {
    json!({"pos":{"x":0.5,"y":70,"z":0.5},"looking_at":{"x":4,"y":69,"z":0,"block":"minecraft:stone","face":"up"}}).to_string()
}
fn decide(h: &mut MemoryHost, corr: &str, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), corr).unwrap();
}
fn receipt(h: &mut MemoryHost, corr: &str) {
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"placed","evidence":{"changed":[{"pos":{"x":1,"y":70,"z":0}}]}}}).to_string()}), corr).unwrap();
}
fn last_status(h: &MemoryHost) -> String {
    h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap().args["status"].as_text().unwrap().into()
}
fn act(skill: &str, args: Value) -> Value { json!({"action":{"skill":skill,"args_json":args.to_string()}}) }

#[test]
fn cottage_done_claim_without_furnishings_replans_then_settles_after_placing_them() {
    let mut h = MemoryHost::default();
    let corr = "5".repeat(32);
    h.event(USER, "user.request", json!({"intent":COTTAGE,"play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    // The observed #1017 prefix: only clear_area + fill_area receipts, all `done`.
    let floor = json!({"x":0,"y":70,"z":0,"x2":6,"y2":70,"z2":6,"block":"minecraft:oak_planks"});
    let walls = json!({"x":0,"y":71,"z":0,"x2":6,"y2":73,"z2":6,"block":"minecraft:oak_planks","hollow":true});
    for args in [floor, walls] {
        decide(&mut h, &corr, act("fill_area", args));
        receipt(&mut h, &corr);
    }
    let rounds = h.models.len();
    let done = json!({"reply":"The cottage is finished.","action":null,"disposition":"done","construction_required":true});
    decide(&mut h, &corr, done.clone());
    assert_eq!(h.models.len(), rounds + 1, "an unfurnished cottage claim must re-plan");
    let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let errors = p["plan_validation_errors"].to_string();
    assert!(errors.contains("building_features_missing"), "{errors}");
    for word in ["door", "window", "bed", "table", "chair"] { assert!(errors.contains(word), "{word} not named: {errors}"); }
    assert_ne!(last_status(&h), "answered");
    // Place every requested feature, then the claim settles.
    for block in ["spruce_door", "glass_pane", "red_bed", "crafting_table", "oak_stairs"] {
        decide(&mut h, &corr, act("place", json!({"x":2,"y":71,"z":2,"block":format!("minecraft:{block}")})));
        receipt(&mut h, &corr);
    }
    decide(&mut h, &corr, done);
    assert_eq!(last_status(&h), "answered");
}

#[test]
fn persistent_unfurnished_cottage_claim_is_bounded_and_needs_help() {
    let mut h = MemoryHost::default();
    let corr = "6".repeat(32);
    h.event(USER, "user.request", json!({"intent":COTTAGE,"play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    decide(&mut h, &corr, act("fill_area", json!({"x":0,"y":70,"z":0,"x2":6,"y2":70,"z2":6,"block":"minecraft:oak_planks"})));
    receipt(&mut h, &corr);
    let done = json!({"reply":"Done.","action":null,"disposition":"done","construction_required":true});
    for _ in 0..4 { decide(&mut h, &corr, done.clone()); }
    assert_eq!(last_status(&h), "needs_help");
}

#[test]
fn exclusions_do_not_demand_furniture() {
    let mut h = MemoryHost::default();
    let corr = "4".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Build a cottage with a door and no bed","play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    decide(&mut h, &corr, act("place", json!({"x":2,"y":71,"z":2,"block":"minecraft:spruce_door"})));
    receipt(&mut h, &corr);
    decide(&mut h, &corr, json!({"reply":"Done.","action":null,"disposition":"done","construction_required":true}));
    assert_eq!(last_status(&h), "answered");
}
