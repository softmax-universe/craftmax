//! #1242: prompt-contract replay of the extension request whose structure query returned
//! found:false. The before scan had no cottage; later broad clears left no enclosed rooms.
//! This checks source guidance delivered to the planner, not live inference/Fabric acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{json, Value};

#[test]
fn extension_prompt_requires_observed_base_and_localized_clearing() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({
        "intent":"Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.",
        "play_profile":"creative-sandbox",
        "owner_snapshot_json":json!({"pos":{"x":388.5,"y":77,"z":8.5},
            "looking_at":{"x":392,"y":76,"z":8,"block":"minecraft:stone","face":"up"}}).to_string()
    }), &"a".repeat(32)).unwrap();
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for rule in [
        "Observe the existing building before extending it",
        "found:false is not an existing cottage",
        "report the missing base as unfinished",
        "Never apply new-site clear/level preparation to an extension",
        "Preserve lower-story walls, doors, windows, furniture and floors",
        "only the measured stair opening",
        "inspect all three floors",
    ] {
        assert!(
            guidance.contains(rule),
            "missing extension guidance: {rule}"
        );
    }
    assert!(
        !h.actions.iter().any(|a| a.capability == "minecraft.act"),
        "guidance does not grant construction authority"
    );
}
