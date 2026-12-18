//! Planner prompt contract for #917; not a claim about live inference reliability.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

#[test]
fn bench_prompt_keeps_the_rear_seat_row_in_a_separate_layer() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"looking_at":{"x":248,"y":76,"z":8,"face":"up","block":"minecraft:stone"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a wooden park bench here with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &"9".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["command_owner_snapshot"], snapshot);
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    // The failing #917 scan had 4 legs + 6 seat + 3 back. Existing prose
    // already required a rear row; the planner needs an explicit layer/count
    // example, including a whole-footprint observation before completion.
    for rule in [
        "relative coordinates, not world authority",
        "(X,S+1,Z), (X+2,S+1,Z), (X,S+1,Z+2), (X+2,S+1,Z+2)",
        "from (X,S+2,Z) through (X+2,S+2,Z+2), inclusive: 9 planks",
        "including all 3 planks at Z+2",
        "from (X,S+3,Z+2) through (X+2,S+3,Z+2)",
        "16 blocks = 4 legs + 9 seat + 3 back",
        "Never shorten the seat to Z+1",
        "Adapt width, depth, orientation and materials to the request",
        "establish support and clearance for the full footprint",
        "query the whole footprint and compare every planned layer to observed blocks",
        "repair missing cells before completion",
    ] {
        assert!(guidance.contains(rule), "missing bench layer guidance: {rule}");
    }
}
