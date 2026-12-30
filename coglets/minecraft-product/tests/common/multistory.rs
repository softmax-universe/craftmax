//! Authored offline workloads: stacked stories planned over a nonempty receipt history.
use crate::common::MemoryHost;
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};

/// Four stories, 45 input steps and three full receipts. A longer history adds older,
/// single-fill rows ahead of the three full ones.
pub fn workload() -> (MemoryHost, Value) {
    scaled(4, 8, 3)
}

pub fn scaled(stories: i64, strips: i64, history: usize) -> (MemoryHost, Value) {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":format!("Build {stories} stories with stairs"),
        "advertised_ops":["mc.fill_area","mc.clear_area","mc.place"]}), &corr).unwrap();
    let step = |skill: &str, args: Value| json!({"skill":skill,"args_json":args});
    let mut steps = Vec::new();
    // Openings and flights follow every shell, so no later floor seals them.
    let mut openings = Vec::new();
    for story in 0..stories {
        let y = 64 + story * 6;
        steps.push(step("hollow_box", json!({"x":0,"y":y,"z":0,"width":12,"depth":12,"height":6,
            "wall":"minecraft:stone_bricks","floor":"minecraft:oak_planks","skip_roof":true})));
        openings.push(step("cut_opening", json!({"x":0,"y":y+1,"z":4,"x2":0,"y2":y+2,"z2":5})));
        openings.push(step("stairs", json!({"x":2,"y":y+1,"z":2,"facing":"east","rise":5,"block":"minecraft:oak_stairs"})));
        for x in 0..strips {
            steps.push(step("fill_area", json!({"x":x,"y":y,"z":14,"x2":x,"y2":y,"z2":15,"block":"minecraft:oak_planks"})));
        }
    }
    steps.append(&mut openings);
    steps.push(step("pitched_roof", json!({"x":0,"y":64 + stories * 6,"z":0,"width":12,"depth":12,
        "ridge_axis":"x","stair_block":"minecraft:oak_stairs","gable_block":"minecraft:oak_planks"})));
    assert_eq!(steps.len() as i64, stories * (3 + strips) + 1);
    let mut saved: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    // Old lower-story programs are disjoint from the new geometry, forcing every fill
    // to inspect the entire history. Keep encoded args, as in full recent receipts.
    let prior_steps: Vec<_> = (0..12).map(|i| json!({"op":"mc.fill_area","args":{
        "x":i,"x2":i,"y":40,"y2":40,"z":0,"z2":1,"block":"minecraft:oak_planks"}})).collect();
    let mut receipts: Vec<_> = (0..3).map(|_| json!({"op":"actor.assign_program",
        "args_json":json!({"program":"build_plan","params":{"steps":prior_steps}}).to_string(),
        "verified":true,"outcome":{"source":"actor","result":{"status":"done"}}}).to_string()).collect();
    receipts.splice(0..0, (3..history).map(|i| json!({"op":"mc.fill_area",
        "args_json":json!({"x":i,"x2":i,"y":40,"y2":40,"z":4,"z2":5,"block":"minecraft:oak_planks"}).to_string(),
        "verified":true,"outcome":{"source":"adapter","result":{"status":"done"}}}).to_string()));
    saved["active"]["receipts"] = json!(receipts);
    // A non-survey pending program must also be parsed once, even when disjoint.
    saved["active"]["flight"] = json!({"id":"2".repeat(32),"op":"actor.assign_program",
        "args_json":json!({"program":"build_plan","params":{"steps":prior_steps}}).to_string()});
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&saved).unwrap());
    let decision = json!({"completion_requirements":[],"action":{"skill":"build_plan","args_json":{"steps":steps}}});
    let event = json!({"source":PLANNER,"kind":"model.result","seq":2,"logical_time":2,
        "correlation_id":corr,"payload":{"request_id":h.models.last().unwrap().id,"decision_json":decision.to_string()}});
    (h, event)
}
