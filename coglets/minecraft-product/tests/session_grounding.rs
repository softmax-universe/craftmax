//! Live-observation projection only: no authored model claim is flight proof.
use craftmax_minecraft_product::WORLD;
use serde_json::{Value, json};
mod common;
use common::MemoryHost;
#[test]
fn planner_explicitly_surfaces_live_body_kind_and_moves() {
    for (kind, moves) in [("allay", "fly"), ("silicon_golem", "walk")] {
        let mut h = MemoryHost::default();
        let wire = json!({"method":"mc.state","params":{"body":"h_pip","data":{"kind":kind,"capabilities":{"moves":moves}}}});
        h.event(
            WORLD,
            "world.observation",
            json!({"wire_json":wire.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        h.request();
        let prompt: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        assert_eq!(prompt["body_kind"], kind);
        assert_eq!(prompt["moves"], moves);
    }
    let mut h = MemoryHost::default();
    h.request();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(prompt["body_kind"].is_null());
    assert!(prompt["moves"].is_null());
}
