//! #1224: a `done` claim for "two fresh upper stories and traversable stairs" is judged on confirmed
//! continuous stair flights, not on isolated `placed` stair receipts. Offline replay of the live trace
//! (stairs at (393,83,8) and (392,83,9) only); this is not live Fabric/inference proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "24242424242424242424242424242424";

fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn last_report(h: &MemoryHost) -> Option<String> {
    h.actions.iter().rfind(|a| a.capability == "product.report").and_then(|a| a.args["status"].as_text().map(str::to_owned))
}
fn place(h: &mut MemoryHost, block: &str, state: Option<&str>, at: [i64; 3]) {
    let before = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    let mut args = json!({"x":at[0],"y":at[1],"z":at[2],"block":block});
    if let Some(s) = state { args["state"] = json!(s); }
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"place","args_json":args.to_string()}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), before + 1, "place must be admitted: {block}");
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"placed","evidence":{"changed":[{"pos":{"x":at[0],"y":at[1],"z":at[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn flight(h: &mut MemoryHost, from: [i64; 3], rise: i64) {
    for i in 0..rise { place(h, "minecraft:oak_stairs", Some("[facing=east]"), [from[0] + i, from[1] + i, from[2]]); }
}

#[test]
fn stories_done_claim_requires_continuous_stair_flights() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Add two fresh upper stories with traversable stairs",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    // Live #1224 trace: furniture plus two isolated stairs on one level.
    place(&mut h, "minecraft:red_bed", None, [393, 79, 8]);
    place(&mut h, "minecraft:oak_stairs", Some("[facing=west]"), [393, 83, 8]);
    place(&mut h, "minecraft:oak_stairs", Some("[facing=north]"), [392, 83, 9]);
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    plan(&mut h, json!({"reply":"Both stories are done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "isolated stairs must not settle as answered");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports);
    assert_eq!(h.models.len(), before + 1, "planner must receive stairs_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("stairs_incomplete"), "{reason}");
    // One flight is still only one story.
    flight(&mut h, [400, 78, 8], 4);
    plan(&mut h, json!({"reply":"Both stories are done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "one flight is one story");
    // A second flight starting at the first one's top connects the second upper story.
    flight(&mut h, [403, 82, 8], 4);
    plan(&mut h, json!({"reply":"Both stories are done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn stories_level_adjacent_stairs_refused_before_dispatch_1227() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    // Live #1227 trace: a stairs tread, then another level beside it (facing south), then repeated per floor.
    place(&mut h, "minecraft:crafting_table", None, [395, 83, 9]);
    place(&mut h, "minecraft:oak_stairs", Some("[facing=north]"), [395, 83, 10]);
    let acts = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    let models = h.models.len();
    plan(&mut h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"place",
        "args_json":json!({"x":395,"y":83,"z":11,"block":"minecraft:oak_stairs","state":"[facing=south]"}).to_string()}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), acts, "level-adjacent stairs must not reach the world");
    assert_eq!(h.models.len(), models + 1, "planner must receive stairs_flat feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("stairs_flat"), "{reason}");
    // A rising continuation is still admitted, and the isolated pair still cannot be claimed done.
    place(&mut h, "minecraft:oak_stairs", Some("[facing=north]"), [395, 84, 9]);
    plan(&mut h, json!({"reply":"Both stories are done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
}
