//! Prompt-contract regression for #878's omitted rear seat row.
//! Authored inputs inspect planner guidance, not live-model or world acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

#[test]
fn bench_prompt_requires_complete_seat_beneath_raised_back() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"pos":{"x":244.5,"y":77,"z":8.5},
        "looking_at":{"x":248,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a wooden park bench here with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &"6".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["command_owner_snapshot"], snapshot);
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for rule in ["four distinct corner log supports", "complete rectangular plank seat",
        "rear seat row directly beneath the raised backrest", "backrest is an additional layer",
        "successful placement receipts and inspect the complete seat"] {
        assert!(guidance.contains(rule), "missing bench guidance: {rule}");
    }
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"),
        "advisory guidance must not dispatch construction");
}
