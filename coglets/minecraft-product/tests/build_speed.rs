//! Authored planner outputs: regression checks, not live-model build quality evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn start(intent: &str) -> (MemoryHost, String) {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(USER, "user.request", json!({"intent":intent,"play_profile":"creative-sandbox"}), &corr).unwrap();
    (h, corr)
}
fn decide(h: &mut MemoryHost, corr: &str, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), corr).unwrap();
}
fn place() -> Value { json!({"skill":"place","args_json":json!({"x":0,"y":70,"z":0,"block":"minecraft:stone"}).to_string()}) }
fn acts(h: &MemoryHost) -> usize { h.actions.iter().filter(|a| a.capability == "minecraft.act").count() }

#[test]
fn edits_repairs_and_story_extensions_need_no_planning_round() {
    for intent in ["Replace this block", "Repair the doorway", "Add another story"] {
        let (mut h, corr) = start(intent);
        let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        let guidance = p["architecture_guidance"].as_str().unwrap();
        assert!(guidance.contains("do not force expand_build_brief"));
        assert!(!guidance.contains("round 1 must"));
        let instruction = p["instruction"].as_str().unwrap();
        for rule in ["up to 32", "NEVER emit manual mc.goto before mc.fill_area or mc.place",
            "auto-approach handles positioning", "serpentine order", "finish one contiguous zone"] {
            assert!(instruction.contains(rule), "missing build guidance: {rule}");
        }
        decide(&mut h, &corr, json!({"action":place()}));
        assert_eq!(acts(&h), 1);
        assert_eq!(h.models.len(), 1);
    }
}
#[test]
fn gaze_grounding_distinguishes_surface_from_above_ground_construction() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"pos":{"x":244.5,"y":77,"z":8.5},
        "looking_at":{"x":248,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a wooden park bench with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &"6".repeat(32)).unwrap();
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(p["command_owner_snapshot"], snapshot);
    let instruction = p["instruction"].as_str().unwrap();
    for rule in ["looking_at.y is the hit block", "confirmed top surface", "surface_y + 1", "surface_y + 2",
        "surface_y + 3", "Do not bury supports", "Query missing support and clearance",
        "gaze alone does not establish the whole footprint"] {
        assert!(instruction.contains(rule), "missing surface-height guidance: {rule}");
    }
}
#[test]
fn fountain_guidance_requires_sealed_floor_rim_and_source_water() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["exact authenticated owner gaze target", "solid sealed stone basin floor",
        "closed stone rim", "central stone pedestal and spout", "water source blocks",
        "water last", "interrupted or refused water placement is not done"] {
        assert!(guidance.contains(rule), "missing fountain guidance: {rule}");
    }
}
#[test]
fn expanded_brief_can_be_followed_by_a_full_cohesive_batch() {
    let (mut h, corr) = start("Build a house");
    decide(&mut h, &corr, json!({"action":{"skill":"expand_build_brief","args_json":"{}"}}));
    assert_eq!(h.models.len(), 2);
    decide(&mut h, &corr, json!({"actions":vec![place();32]}));
    for i in 0..32 {
        assert_eq!(acts(&h), i+1);
        assert_eq!(h.models.len(), 2);
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&corr).unwrap();
    }
    assert_eq!(h.models.len(), 3);
}
#[test]
fn malformed_inline_briefs_or_batches_are_rejected_before_any_effect() {
    for d in [json!({"build_brief":"x".repeat(2049),"actions":[place()]}),
        json!({"build_brief":" ","action":place()}),
        json!({"build_brief":"bad\u{0000}","action":place()}),
        json!({"build_brief":"Draft only","actions":[place(),{"skill":"place","args_json":"{}"}]})] {
        let (mut h, corr) = start("Build a house");
        decide(&mut h,&corr,d);
        assert_eq!(acts(&h),0);
    }
}
