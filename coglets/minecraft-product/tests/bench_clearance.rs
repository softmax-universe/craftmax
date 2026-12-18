//! Regression for #958: the independent bench audit refuses any solid cell on
//! the outer face of its window around the grounded gaze ("bench exceeds audit
//! clearance"), so the planner must be told to build inside that window.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

#[test]
fn bench_prompt_keeps_the_whole_footprint_inside_the_audit_window() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"looking_at":{"x":248,"y":76,"z":8,"face":"up","block":"minecraft:stone"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a wooden park bench here with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &"a".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for rule in [
        "inside the owner's grounded audit window",
        "from 2 blocks west/north of looking_at.x,z to 6 blocks east and 5 blocks south of it",
        "never centre a wide bench on the gaze or let it reach the edge",
        "facing north so it extends toward +x/+z, width at most 6",
    ] {
        assert!(guidance.contains(rule), "missing bench clearance guidance: {rule}");
    }
}
