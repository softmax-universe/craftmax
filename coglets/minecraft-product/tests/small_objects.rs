//! Offline prompt-contract regression for the undersized bench in train issue #611.
//! This exercises the shipped planner input, not live inference or world acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};

#[test]
fn small_object_guidance_reaches_the_native_planner_without_an_extra_planning_round() {
    let mut h = MemoryHost::default();
    let request = "Build a wooden park bench with four log legs, a plank seat and a raised backrest.";
    h.event(USER, "user.request", json!({
        "intent": request,
        "advertised_ops": ["mc.place", "mc.query"],
        "play_profile": "creative-sandbox"
    }), &"1".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(
        h.models.last().unwrap().input["prompt"].as_text().unwrap()
    ).unwrap();
    assert_eq!(prompt["active_request"], request);
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for requirement in [
        "small objects",
        "at least three blocks long and two blocks deep",
        "four distinct corner log legs",
        "continuous plank seat one block above the legs",
        "raised plank backrest along one long edge",
        "2x2 stool is not a park bench",
        "Explicit owner dimensions override",
        "bounded footprint",
        "query the intended footprint before placing",
        "verified empty cells above observed supporting ground",
        "do not count pre-existing blocks as newly built",
        "Verify every requested part",
        "fresh before/after observations",
        "not permission",
    ] {
        assert!(guidance.contains(requirement), "missing small-object guidance: {requirement}");
    }
    // Guidance is advisory, available even when the model skips local.plan.
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert!(prompt["build_plan"].is_null());
}
