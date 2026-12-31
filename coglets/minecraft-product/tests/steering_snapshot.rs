//! Offline checkpoint/prompt contract, not live model or Minecraft proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "11111111111111111111111111111111";
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
fn classify(h: &mut MemoryHost, kind: &str) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,
        "decision_json":json!({"steer_kind":kind,"concierge_reply":null}).to_string()}), CORR).unwrap();
}
fn start() -> (MemoryHost, Value) {
    let mut h = MemoryHost::default();
    let anchor = json!({"captured_at":1,"looking_at":{"x":0,"y":64,"z":0,"block":"minecraft:grass_block"},
        "pos":{"x":1,"y":65,"z":1}});
    h.event(USER, "user.request", json!({"intent":"Build a house here",
        "owner_snapshot_json":anchor.to_string()}), CORR).unwrap();
    assert!(prompt(&h)["steering_owner_snapshot"].is_null());
    (h, anchor)
}

// behavior: product.steering-edit-grounding
#[test]
fn latest_steering_grounding_survives_checkpoints_without_shifting_anchor() {
    for fast in [false, true] {
        let (mut h, anchor) = start();
        for (i, text) in ["You're not done", "You missed a spot"].into_iter().enumerate() {
            let snapshot = json!({"captured_at":i+2,
                "looking_at":{"x":i+3,"y":67,"z":4,"block":"minecraft:glass"},
                "owner_pos":{"x":i+6,"y":65,"z":8}});
            h.event(USER, "user.steer", json!({"text":text,"fast_concierge":fast,
                "owner_snapshot_json":snapshot.to_string()}), CORR).unwrap();
            assert_eq!(state(&h)["active"]["steering_owner_snapshot"], snapshot);
            if fast { classify(&mut h, "refine"); }
            assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
            let p = prompt(&h);
            assert_eq!(p["command_owner_snapshot"], anchor);
            assert_eq!(p["steering_owner_snapshot"], snapshot);
            assert_eq!(p["steering_text"], text);
            assert_eq!(state(&h)["goal_snapshot"], anchor);
            let instruction = p["instruction"].as_str().unwrap();
            for rule in ["steering_owner_snapshot.looking_at", "steering_owner_snapshot.owner_pos",
                "command_owner_snapshot for initial build placement", "do not relocate the build anchor"] {
                assert!(instruction.contains(rule), "missing: {rule}");
            }
        }
        // Retire the active mission through the real stop path before a new request.
        h.event(USER, "user.steer", json!({"text":"stop"}), CORR).unwrap();
        // A new top-level mission has its own anchor and no stale edit observation.
        let next = json!({"looking_at":{"x":40,"y":70,"z":40}});
        h.event(USER, "user.request", json!({"intent":"Build a tower",
            "owner_snapshot_json":next.to_string()}), &"2".repeat(32)).unwrap();
        assert_eq!(prompt(&h)["command_owner_snapshot"], next);
        assert!(prompt(&h)["steering_owner_snapshot"].is_null());
        assert!(state(&h)["active"]["steering_owner_snapshot"].is_null());
    }
}

#[test]
fn fast_question_and_missing_snapshot_do_not_reuse_stale_edit_targets() {
    let (mut h, anchor) = start();
    let snapshot = json!({"looking_at":{"x":4,"y":67,"z":5},"pos":{"x":6,"y":65,"z":7}});
    h.event(USER, "user.steer", json!({"text":"Are these windows in the wrong place?",
        "fast_concierge":true,"owner_snapshot_json":snapshot.to_string()}), CORR).unwrap();
    classify(&mut h, "question");
    assert_eq!(prompt(&h)["steering_owner_snapshot"], snapshot);
    assert_eq!(prompt(&h)["command_owner_snapshot"], anchor);
    h.event(USER, "user.steer", json!({"text":"You're not done"}), CORR).unwrap();
    assert!(prompt(&h)["steering_owner_snapshot"].is_null());
    assert_eq!(prompt(&h)["command_owner_snapshot"], anchor);
}

#[test]
fn invalid_or_oversize_steering_snapshot_leaves_checkpoint_unchanged() {
    let (mut h, _) = start();
    for raw in ["[]".to_owned(), "{".to_owned(), json!({"pad":"x".repeat(4096)}).to_string()] {
        let before = h.files["/data/minecraft-product.json"].clone();
        assert!(h.event(USER, "user.steer", json!({"text":"You're not done",
            "owner_snapshot_json":raw}), CORR).is_err());
        assert_eq!(h.files["/data/minecraft-product.json"], before);
    }
}

#[test]
fn old_checkpoint_without_steering_snapshot_remains_readable() {
    let (mut h, anchor) = start();
    let mut saved = state(&h);
    saved["active"].as_object_mut().unwrap().remove("steering_owner_snapshot");
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&saved).unwrap());
    h.event(USER, "user.steer", json!({"text":"You're not done"}), CORR).unwrap();
    assert_eq!(prompt(&h)["command_owner_snapshot"], anchor);
    assert!(prompt(&h)["steering_owner_snapshot"].is_null());
}
