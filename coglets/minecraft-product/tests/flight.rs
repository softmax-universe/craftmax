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
fn flight_guidance_and_twenty_bounces_continue_across_batches() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Fly away from me, then come back, then do 20 bounces up and down.","advertised_ops":["mc.goto"]}), &corr).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    for required in ["flying allay", "arbitrary 3D flight", "do not refuse or file request_capability", "five receipt-confirmed up/down pairs", "batch size is not a total request limit"] {
        assert!(instruction.contains(required), "missing guidance: {required}");
    }
    for rule in ["mc.goto(x,y+4,z,r:1)", "fixed observed safe low waypoint", "at least 4 blocks apart", ">=2 blocks of vertical travel", "do not count no-op arrivals", "above confirmed floor"] {
        assert!(instruction.contains(rule), "missing bounce grounding: {rule}");
    }
    assert!(!instruction.contains("mc.goto(x,y+2,z)"));
    let catalog: Value = serde_json::from_str(include_str!("../catalog.json")).unwrap();
    let goto = catalog["skills"].as_array().unwrap().iter().find(|s| s["id"] == "goto").unwrap();
    let description = goto["description"].as_str().unwrap();
    for rule in ["at least 4 blocks apart", ">=2 blocks vertical travel per leg", "sum of arrival radii", "above confirmed floor"] {
        assert!(description.contains(rule), "missing catalog bounce grounding: {rule}");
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
