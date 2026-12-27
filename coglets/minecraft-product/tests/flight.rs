//! Authored policy completions, not live-model or physical flight evidence.
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn dance_guidance_requires_visible_horizontal_reversals_not_tolerance_sized_waypoints() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"do a little dance", "advertised_ops":["mc.goto"]}), &"1".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    for rule in ["six alternating left/right waypoints", "two blocks either side", "helper's observed starting position", "return to that starting position", "arrival tolerance", "not proof of visible motion"] {
        assert!(instruction.contains(rule), "missing dance grounding: {rule}");
    }
    let catalog: Value = serde_json::from_str(include_str!("../catalog.json")).unwrap();
    let goto = catalog["skills"].as_array().unwrap().iter().find(|s| s["id"] == "goto").unwrap();
    assert!(goto["description"].as_str().unwrap().contains("arrival regions"));
}

#[test]
fn waypoint_goto_requires_a_target_while_come_keeps_owner_default() {
    use craftmax_minecraft_product::{skill, Step};
    for args in [json!({}), json!({"r":1})] {
        assert!(skill(&Step { skill: "goto".into(), args_json: args.to_string() }).is_err(),
            "targetless waypoint must not silently move to owner: {args}");
    }
    for args in [json!({"x":10,"y":74,"z":10,"r":1}), json!({"entity":"h_dot"}), json!({"player":"p_owner"})] {
        assert!(skill(&Step { skill: "goto".into(), args_json: args.to_string() }).is_ok());
    }
    assert!(skill(&Step { skill: "come".into(), args_json: "{}".into() }).is_ok());
}

#[test]
fn targetless_bounce_batch_is_replanned_without_dispatch_then_grounded_steps_run() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"fly away and bounce 5 times","advertised_ops":["mc.goto"]}), &corr).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"actions":[
        {"skill":"goto","args_json":"{\"x\":10,\"y\":74,\"z\":10}"},
        {"skill":"goto","args_json":"{}"}
    ]}).to_string()}), &corr).unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"), "invalid batch must be rejected atomically");
    assert_eq!(h.models.len(), 2, "invalid waypoint returns to planner, not owner-directed flight");
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"action":
        {"skill":"goto","args_json":"{\"x\":10,\"y\":74,\"z\":10}"}
    }).to_string()}), &corr).unwrap();
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
}

#[test]
fn flight_guidance_and_twenty_bounces_continue_across_batches() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Fly away from me, then come back, then do 20 bounces up and down.","advertised_ops":["mc.goto"]}), &corr).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    for required in ["flying allay", "arbitrary 3D flight", "do not refuse or file request_capability", "mc.goto(x,y+3,z)", "three-block rise", "five receipt-confirmed up/down pairs", "batch size is not a total request limit"] {
        assert!(instruction.contains(required), "missing guidance: {required}");
    }
    let mut points = vec![json!({"x":16,"y":72,"z":10}),json!({"x":10,"y":70,"z":10})];
    for _ in 0..20 { points.extend([json!({"x":10,"y":74,"z":10}),json!({"x":10,"y":70,"z":10})]); }
    for batch in points.chunks(8) {
        let req = h.models.last().unwrap().id.clone();
        let actions: Vec<_> = batch.iter().map(|p|json!({"skill":"goto","args_json":p.to_string()})).collect();
        h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":actions}).to_string()}),&corr).unwrap();
        for pos in batch {
            let action = h.actions.iter().rev().find(|a|a.capability=="minecraft.act").unwrap().clone();
            assert_eq!(action.args["op"].as_text(),Some("mc.goto"));
            let args: Value = serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
            assert_eq!(&args,pos);
            h.event(BODY,"body.receipt",json!({"action_id":action.id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&corr).unwrap();
        }
    }
    assert_eq!(h.actions.iter().filter(|a|a.capability=="minecraft.act").count(),42);
    assert!(!h.actions.iter().any(|a|a.capability=="factory.request"));
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"20 bounces complete.\",\"disposition\":\"done\",\"construction_required\":false}"}),&corr).unwrap();
    let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("answered"));
}

#[test]
fn completed_dance_counts_summarized_receipts_and_finishes_without_replaying() {
    let mut h = MemoryHost::default();
    let corr = "2".repeat(32);
    h.event(USER, "user.request", json!({"intent":"do a little dance", "advertised_ops":["mc.goto"]}), &corr).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(instruction.contains("Count both [summary] and full done/arrived receipts toward completed steps"));
    assert!(instruction.contains("Once all requested steps (by default six alternating waypoints and return, or five up/down bounce pairs) have done/arrived receipts, immediately finish with action: null and disposition: done"));
    let steps = [(-10, 78, 9), (-14, 78, 9), (-10, 78, 9), (-14, 78, 9), (-10, 78, 9), (-14, 78, 9), (-12, 78, 9)];
    let actions: Vec<_> = steps.iter().map(|(x, y, z)| json!({"skill":"goto","args_json":json!({"x":x,"y":y,"z":z}).to_string()})).collect();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"actions":actions}).to_string()}), &corr).unwrap();
    for (x, y, z) in steps {
        let action = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().clone();
        h.event(BODY, "body.receipt", json!({"action_id":action.id,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"arrived","evidence":{"pos":{"x":x-1,"y":y,"z":z}}}}).to_string()}), &corr).unwrap();
    }
    let prompt2: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let receipts = prompt2["adapter_receipts_json"].as_array().unwrap();
    assert_eq!(receipts.len(), 7);
    assert!(receipts[..4].iter().all(|r| r.as_str().is_some_and(|s| s.starts_with("[summary]"))));
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"Dance complete.\",\"disposition\":\"done\",\"construction_required\":false}"}), &corr).unwrap();
    let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("answered"));
}

fn state(x: f64, z: f64) -> Value {
    json!({"wire_json": json!({"method":"mc.state","params":{"body":"h_pip","data":{"kind":"allay","pos":{"x":x,"y":78,"z":z}}}}).to_string()})
}

/// Starts a dance at x=-5.5, moves the helper to x=-3.5, then steers.
fn steer_after_movement(steer: Value) -> MemoryHost {
    use craftmax_minecraft_product::WORLD;
    let mut h = MemoryHost::default();
    let corr = "4".repeat(32);
    h.event(WORLD, "world.observation", state(-5.5, -1.5), &corr).unwrap();
    h.event(USER, "user.request", json!({"intent":"do a little dance", "advertised_ops":["mc.goto"]}), &corr).unwrap();
    h.event(WORLD, "world.observation", state(-3.5, -1.5), &corr).unwrap();
    h.event(USER, "user.steer", steer, &corr).unwrap();
    h
}

fn planner_origin_x(h: &MemoryHost) -> Value {
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    prompt["helper_start_position"]["x"].clone()
}

#[test]
fn replacement_steer_moves_the_origin_and_additive_steer_keeps_it() {
    // Both replacement forms: explicit supersede and a plain new instruction.
    for steer in [json!({"text":"bounce instead","supersede":true}), json!({"text":"bounce instead"})] {
        assert_eq!(planner_origin_x(&steer_after_movement(steer)), json!(-3.5));
    }
    assert_eq!(planner_origin_x(&steer_after_movement(json!({"text":"also spin"}))), json!(-5.5));
}

#[test]
fn resumed_goal_gets_its_own_origin_back_after_an_interruption() {
    let mut h = steer_after_movement(json!({"text":"where are you?"}));
    assert_eq!(planner_origin_x(&h), json!(-3.5));
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"By the pond.\",\"disposition\":\"done\",\"construction_required\":false}"}), &"4".repeat(32)).unwrap();
    assert_ne!(h.models.last().unwrap().id, req, "the suspended dance is replanned");
    assert_eq!(planner_origin_x(&h), json!(-5.5));
}

#[test]
fn dance_origin_is_pinned_at_admission_and_survives_helper_drift_across_rounds() {
    use craftmax_minecraft_product::WORLD;
    let mut h = MemoryHost::default();
    let corr = "3".repeat(32);
    h.event(WORLD, "world.observation", state(-5.5, -1.5), &corr).unwrap();
    h.event(USER, "user.request", json!({"intent":"do a little dance", "advertised_ops":["mc.goto"]}), &corr).unwrap();
    let first: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(first["helper_start_position"], json!({"x":-5.5,"y":78,"z":-1.5}));
    assert!(first["instruction"].as_str().unwrap().contains("helper_start_position is that fixed origin"));
    let req = h.models.last().unwrap().id.clone();
    let actions = json!([{"skill":"goto","args_json":"{\"x\":-4,\"y\":78,\"z\":-2,\"r\":1}"}]);
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"actions":actions}).to_string()}), &corr).unwrap();
    h.event(WORLD, "world.observation", state(-3.5, -1.5), &corr).unwrap();
    let action = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().clone();
    h.event(BODY, "body.receipt", json!({"action_id":action.id,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string()}), &corr).unwrap();
    let second: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    // Live state drifted, but the planner still sees the original origin.
    assert_eq!(second["helper_start_position"], json!({"x":-5.5,"y":78,"z":-1.5}));
}
