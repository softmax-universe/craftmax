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
    for required in ["flying allay", "arbitrary 3D flight", "do not refuse or file request_capability", "five receipt-confirmed up/down pairs", "batch size is not a total request limit"] {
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
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"20 bounces complete.\",\"disposition\":\"done\"}"}),&corr).unwrap();
    let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("answered"));
}
