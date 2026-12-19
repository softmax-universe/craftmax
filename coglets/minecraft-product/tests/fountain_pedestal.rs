//! #1217: successful water fills do not prove a two-course central pedestal.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};

fn fill(y: i64, block: &str) -> Value {
    json!({"skill":"fill_area","args_json":json!({"x":299,"x2":299,"y":y,"y2":y,"z":13,"z2":13,"block":block}).to_string()})
}
fn run(stones: &[i64], actor: bool) -> MemoryHost {
    let mut h = MemoryHost::default();
    let corr = "c".repeat(32);
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone fountain with a basin, central pedestal and water spout.",
        "advertised_ops":["mc.fill_area"],
        "owner_snapshot_json":json!({"looking_at":{"x":296,"y":76,"z":8}}).to_string()
    }), &corr).unwrap();
    let req = h.models[0].id.clone();
    let mut steps: Vec<Value> = stones.iter().map(|y| fill(*y,"minecraft:stone_bricks")).collect();
    steps.push(fill(80,"minecraft:water"));
    let actions = if actor { json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]) } else { json!(steps) };
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":actions}).to_string()}),&corr).unwrap();
    h
}
#[test]
fn spout_without_both_pedestal_courses_is_replanned_before_dispatch() {
    for actor in [false,true] {
        for stones in [vec![],vec![78],vec![79]] {
            let h=run(&stones,actor);
            assert!(!h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),"incomplete pedestal dispatched: {stones:?}, actor={actor}");
            let prompt: Value=serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            assert!(prompt["plan_validation_errors"][0]["reason"].as_str().unwrap().contains("fountain_spout_without_pedestal"),"{prompt}");
        }
    }
}
#[test]
fn spout_after_two_stone_courses_in_order_still_dispatches() {
    for actor in [false,true] {
        let h=run(&[78,79],actor);
        assert!(h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")));
    }
}
