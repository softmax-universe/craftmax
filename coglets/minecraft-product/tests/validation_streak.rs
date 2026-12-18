mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER};
use serde_json::{Value, json};

fn decide(h: &mut MemoryHost, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), &"1".repeat(32)).unwrap();
}
#[test]
fn successful_round_resets_validation_streak_but_consecutive_errors_still_abort() {
    let mut h = MemoryHost::default(); h.request();
    for x in 0..4 {
        let before = h.models.len();
        decide(&mut h, json!({"action":{"skill":"unknown","args_json":"{}"}}));
        assert_eq!(h.models.len(), before+1);
        decide(&mut h, json!({"action":{"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()}}));
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&"1".repeat(32)).unwrap();
        assert_eq!(h.models.len(), before+2);
    }
    for i in 0..3 {
        let before = h.models.len();
        decide(&mut h, json!({"action":{"skill":"unknown","args_json":"{}"}}));
        assert_eq!(h.models.len(), before + usize::from(i < 2));
    }
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("refused"));
}
#[test]
fn manifest_binds_every_handled_event() {
    let manifest: Value = serde_json::from_str(include_str!("../manifest.json")).unwrap();
    let source = include_str!("../src/lib.rs");
    for event in ["user.steer", "factory.commit", "body.not_dispatched"] {
        assert!(source.contains(&format!("\"{event}\"")));
        assert!(manifest["subscriptions"].as_array().unwrap().contains(&json!(event)));
    }
}
