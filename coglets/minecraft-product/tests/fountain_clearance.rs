//! Regression for #966: the independent small-build audit refuses any solid cell
//! on the outer face of its window around the grounded gaze (x/z from gaze-4 to
//! gaze+11, "build exceeds audit clearance"), so the planner must be told to
//! build the fountain, rim included, strictly inside that window.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

#[test]
fn fountain_prompt_keeps_the_whole_footprint_inside_the_audit_window() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"looking_at":{"x":289,"y":76,"z":8,"face":"up","block":"minecraft:stone"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone-brick fountain here with a water basin, a central pedestal and a spout on top.",
        "play_profile":"creative-sandbox", "advertised_ops":["mc.fill_area","mc.place","mc.query","mc.clear_area","mc.blueprint"], "owner_snapshot_json":snapshot.to_string()
    }), &"b".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for rule in [
        "Keep the whole fountain, rim included, inside the owner's grounded audit window",
        "from 3 blocks west/north of looking_at.x,z to 10 blocks east/south of it",
        "never centre a wide rim on the gaze or let it reach the edge",
        "outer width at most 9",
    ] {
        assert!(guidance.contains(rule), "missing fountain clearance guidance: {rule}");
    }
}

fn fountain_job(h: &mut MemoryHost) -> String {
    // Gaze from the failing #983 run: looking_at 295,76,7 -> window x 292..305, y 77..87, z 4..17.
    let snapshot = json!({"looking_at":{"x":295,"y":76,"z":7,"face":"up","block":"minecraft:stone"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone-brick fountain here with a water basin, a central pedestal and a spout on top.",
        "play_profile":"creative-sandbox", "advertised_ops":["mc.fill_area","mc.place","mc.query","mc.clear_area","mc.blueprint"], "owner_snapshot_json":snapshot.to_string()
    }), &"c".repeat(32)).unwrap();
    h.models.last().unwrap().id.clone()
}
fn decide(h: &mut MemoryHost, req: &str, steps: Value) {
    h.event(craftmax_minecraft_product::PLANNER, "model.result", json!({"request_id":req,
        "decision_json":json!({"actions":steps}).to_string()}), &"c".repeat(32)).unwrap();
}
fn fill(x: i64, y: i64, z: i64, x2: i64, y2: i64, z2: i64, block: &str) -> Value {
    json!({"skill":"fill_area","args_json":json!({"x":x,"y":y,"z":z,"x2":x2,"y2":y2,"z2":z2,"block":block}).to_string()})
}

#[test]
fn fountain_placements_on_the_audit_window_edge_are_rejected_before_dispatch() {
    // Rims reaching gaze-4 / gaze+11 (x or z) or the top face each fail the independent audit.
    for outside in [fill(291, 77, 4, 297, 77, 10, "minecraft:stone_bricks"),
        fill(299, 77, 4, 306, 77, 10, "minecraft:stone_bricks"),
        fill(295, 77, 18, 301, 77, 18, "minecraft:stone_bricks"),
        fill(295, 88, 7, 295, 88, 7, "minecraft:stone_bricks")] {
        let mut h = MemoryHost::default();
        let req = fountain_job(&mut h);
        decide(&mut h, &req, json!([outside]));
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"), "edge placement must not dispatch");
        assert_eq!(h.models.len(), 2, "planner must get corrective feedback");
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["plan_validation_errors"][0]["reason"].as_str().unwrap().contains("fountain_outside_audit_window"), "{prompt}");
    }
}

#[test]
fn fountain_placements_inside_the_audit_window_still_dispatch() {
    let mut h = MemoryHost::default();
    let req = fountain_job(&mut h);
    decide(&mut h, &req, json!([fill(295, 77, 7, 301, 77, 13, "minecraft:stone_bricks"),
        fill(295, 78, 7, 301, 78, 7, "minecraft:stone_bricks"),
        fill(295, 78, 13, 301, 78, 13, "minecraft:stone_bricks"),
        fill(295, 78, 8, 295, 78, 12, "minecraft:stone_bricks"),
        fill(301, 78, 8, 301, 78, 12, "minecraft:stone_bricks"),
        json!({"skill":"place","args_json":json!({"x":298,"y":79,"z":10,"block":"minecraft:water"}).to_string()})]));
    let acts: Vec<_> = h.actions.iter().map(|a| a.capability.clone()).collect();
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"), "in-window fountain must dispatch: {acts:?} {}", prompt["plan_validation_errors"]);
}
#[test]
fn fountain_blueprint_extents_must_fit_even_when_the_anchor_is_inside() {
    for (x, y, z, size) in [
        (304, 77, 7, json!({"x":3,"y":1,"z":3})),
        (295, 77, 16, json!({"x":3,"y":1,"z":3})),
        (295, 86, 7, json!({"x":1,"y":3,"z":1})),
    ] {
        for actor in [false, true] {
            let mut h = MemoryHost::default();
            let req = fountain_job(&mut h);
            let blueprint = json!({"skill":"blueprint","args_json":json!({
                "x":x,"y":y,"z":z,"size":size,"shape":"hut","block":"minecraft:stone_bricks"
            }).to_string()});
            let action = if actor { json!({"skill":"build_plan","args_json":json!({"steps":[blueprint]}).to_string()}) }
                else { blueprint };
            decide(&mut h, &req, json!([action]));
            assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act" || a.capability == "actor.assign_program"),
                "out-of-window blueprint must not dispatch (actor={actor})");
            let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            assert!(prompt["plan_validation_errors"][0]["reason"].as_str().unwrap().contains("fountain_outside_audit_window"), "{prompt}");
        }
    }
}
#[test]
fn fountain_blueprints_may_reach_the_last_interior_cell() {
    for actor in [false, true] {
        let mut h = MemoryHost::default();
        let req = fountain_job(&mut h);
        let blueprint = json!({"skill":"blueprint","args_json":json!({
            "x":303,"y":85,"z":15,"size":{"x":3,"y":3,"z":3},
            "shape":"hut","block":"minecraft:stone_bricks"
        }).to_string()});
        let action = if actor { json!({"skill":"build_plan","args_json":json!({"steps":[blueprint]}).to_string()}) }
            else { blueprint };
        decide(&mut h, &req, json!([action]));
        assert!(h.actions.iter().any(|a| a.capability == "minecraft.act" || a.capability == "actor.assign_program"),
            "blueprint ending at 305,87,17 must dispatch (actor={actor})");
    }
}

// #1056: the live run stacked solid 7x7 platforms at y+2..y+4 (gaze y 76 -> floors at
// 78/79/80) leaving the ground layer (y 77) as air; the spout water fell and spread
// across all of y 77 to the audit window's outer face ("build exceeds audit clearance").
#[test]
fn fountain_floor_lifted_off_the_ground_layer_is_rejected_before_dispatch() {
    for bad in [fill(297, 78, 9, 303, 78, 15, "minecraft:stone_bricks"),
        fill(297, 79, 9, 303, 79, 15, "minecraft:stone_bricks"),
        json!({"skill":"place","args_json":json!({"x":300,"y":77,"z":12,"block":"minecraft:water"}).to_string()})] {
        let mut h = MemoryHost::default();
        let req = fountain_job(&mut h);
        decide(&mut h, &req, json!([bad]));
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"), "ground-flooding fountain must not dispatch");
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        let reason = prompt["plan_validation_errors"][0]["reason"].as_str().unwrap();
        assert!(reason.contains("fountain_floor_not_on_ground") || reason.contains("fountain_water_on_ground"), "{reason}");
    }
}

#[test]
fn fountain_floor_on_the_first_layer_above_ground_still_dispatches() {
    let mut h = MemoryHost::default();
    let req = fountain_job(&mut h);
    decide(&mut h, &req, json!([fill(296, 77, 8, 302, 77, 14, "minecraft:stone_bricks"),
        fill(299, 78, 11, 299, 78, 11, "minecraft:stone_bricks")]));
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"), "floor at gaze y + 1 must dispatch");
}

// #1156: the live run put basin water at gaze_y+2 (y 78) before any receipt-confirmed rim;
// the unsealed water spread across the floor edge to the audit window's outer face
// ("build exceeds audit clearance"). Water at the basin layer needs a rim first.
#[test]
fn fountain_basin_water_before_a_sealed_rim_is_rejected_before_dispatch() {
    let water = |x, x2| fill(x, 78, 11, x2, 78, 11, "minecraft:water");
    for steps in [json!([water(300, 301)]),
        json!([fill(296, 77, 8, 302, 77, 14, "minecraft:stone_bricks"), water(300, 301)])] {
        let mut h = MemoryHost::default();
        let req = fountain_job(&mut h);
        decide(&mut h, &req, steps);
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"), "unsealed water must not dispatch");
        let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["plan_validation_errors"][0]["reason"].as_str().unwrap().contains("fountain_water_before_sealed_rim"), "{prompt}");
    }
}

#[test]
fn fountain_basin_water_after_the_rim_in_the_same_plan_still_dispatches() {
    let mut h = MemoryHost::default();
    let req = fountain_job(&mut h);
    decide(&mut h, &req, json!([fill(296, 77, 8, 302, 77, 14, "minecraft:stone_bricks"),
        fill(296, 78, 8, 302, 78, 8, "minecraft:stone_bricks"),
        fill(296, 78, 14, 302, 78, 14, "minecraft:stone_bricks"),
        fill(296, 78, 9, 296, 78, 13, "minecraft:stone_bricks"),
        fill(302, 78, 9, 302, 78, 13, "minecraft:stone_bricks"),
        fill(300, 78, 11, 301, 78, 11, "minecraft:water")]));
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"), "rim then water must dispatch");
}
