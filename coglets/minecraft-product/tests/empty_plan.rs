//! Offline planner-contract regression, not live inference or Fabric latency proof.
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
fn result(h: &mut MemoryHost, decision: Value) {
    let req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":decision.to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
}
#[test]
fn silent_empty_plans_replan_then_dispatch_instead_of_settling() {
    for empty in [
        json!({}),
        json!({"action":null}),
        json!({"actions":[]}),
        json!({"thought":"I will build the fountain"}),
        json!({"reply":" "}),
    ] {
        let mut h = MemoryHost::default();
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build a stone fountain"}),
            &"1".repeat(32),
        )
        .unwrap();
        result(&mut h, empty);
        assert_eq!(
            h.models.len(),
            2,
            "silent plan must receive corrective feedback"
        );
        assert!(
            state(&h)["active"]["validation_errors"][0]["reason"]
                .as_str()
                .unwrap()
                .contains("empty_plan")
        );
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
        result(&mut h, json!({"action":{"skill":"come","args_json":"{}"}}));
        assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
        assert_eq!(state(&h)["active"]["validation_errors"], json!([]));
    }
}
#[test]
fn repeated_empty_plans_are_bounded_and_explicit_terminals_still_settle() {
    let mut h = MemoryHost::default();
    h.request();
    for _ in 0..3 {
        result(&mut h, json!({}));
    }
    assert_eq!(h.models.len(), 3);
    assert!(state(&h)["active"].is_null());
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    for terminal in [
        json!({"reply":"What size should the fountain be?"}),
        json!({"disposition":"needs_help"}),
        json!({"disposition":"done"}),
    ] {
        let mut h = MemoryHost::default();
        h.request();
        result(&mut h, terminal);
        assert_eq!(h.models.len(), 1);
        assert!(state(&h)["settled"].is_object());
    }
}
