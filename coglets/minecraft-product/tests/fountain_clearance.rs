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
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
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
