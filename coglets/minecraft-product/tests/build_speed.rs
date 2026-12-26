//! Authored planner outputs: regression checks, not live-model build quality evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn start(intent: &str) -> (MemoryHost, String) {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":intent,"play_profile":"creative-sandbox"}),
        &corr,
    )
    .unwrap();
    (h, corr)
}
fn decide(h: &mut MemoryHost, corr: &str, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":d.to_string()}),
        corr,
    )
    .unwrap();
}
fn place() -> Value {
    json!({"skill":"place","args_json":json!({"x":0,"y":70,"z":0,"block":"minecraft:stone"}).to_string()})
}
fn acts(h: &MemoryHost) -> usize {
    h.actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count()
}

#[test]
fn edits_repairs_and_story_extensions_need_no_planning_round() {
    for intent in [
        "Replace this block",
        "Repair the doorway",
        "Add another story",
    ] {
        let (mut h, corr) = start(intent);
        let p: Value =
            serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        let guidance = p["architecture_guidance"].as_str().unwrap();
        assert!(guidance.contains("do not force expand_build_brief"));
        assert!(!guidance.contains("round 1 must"));
        let instruction = p["instruction"].as_str().unwrap();
        for rule in [
            "up to 32",
            "NEVER emit manual mc.goto before mc.fill_area or mc.place",
            "auto-approach handles positioning",
            "for single-block mc.dig more than 4 blocks from the helper, emit mc.goto with r:2 first",
            "serpentine order",
            "finish one contiguous zone",
        ] {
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
    h.event(
        USER,
        "user.request",
        json!({
            "intent":"Build a small raised platform with a plank deck and a stone railing.",
            "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
        }),
        &"6".repeat(32),
    )
    .unwrap();
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(p["command_owner_snapshot"], snapshot);
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "looking_at.y is the hit block",
        "confirmed top surface",
        "surface_y + 1",
        "Do not bury supports",
        "Query missing support and clearance",
        "gaze alone does not establish the whole footprint",
    ] {
        assert!(
            instruction.contains(rule),
            "missing surface-height guidance: {rule}"
        );
    }
}
#[test]
fn gaze_grounded_small_builds_skip_planning_before_first_action() {
    let (h, _) = start("Build a small stone statue here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in [
        "first world action within 20 seconds",
        "do not select a planning skill first",
        "dispatch an action",
        "Reserve planning skills for multi-object sites",
    ] {
        assert!(guidance.contains(rule), "missing latency guidance: {rule}");
    }
}
// #988: the L2 furnished cottage missed the 20s first-action budget because the
// whole building was serialized before the first dispatch. Prompt-contract
// coverage only (not live inference timing).
#[test]
fn furnished_cottage_first_response_is_a_bounded_batch() {
    let (h, _) =
        start("Build a furnished cottage here with windows, a door, a bed, a table and chairs.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in [
        "first world action within 20 seconds",
        "multi-room or furnished building such as a cottage or house",
        "at most 8 steps covering only the site clear, floor/foundation and first wall course",
        "emit the remaining walls, windows, door, roof and furniture",
        "never one whole-building batch before the first dispatch",
    ] {
        assert!(
            guidance.contains(rule),
            "missing cottage first-batch rule: {rule}"
        );
    }
}
#[test]
fn fresh_construction_keeps_explicit_and_open_location_target_rules() {
    for intent in [
        "Build a Christmas tree at x=100 y=77 z=20, not where I am looking.",
        "Build a Christmas tree somewhere suitable near me; figure out the location.",
    ] {
        let (h, _) = start(intent);
        let p: Value =
            serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        let instruction = p["instruction"].as_str().unwrap();
        assert!(instruction.contains("For gaze-dependent requests such as build here"));
        assert!(instruction.contains("Honor explicit target coordinates over gaze"));
        assert!(
            instruction.contains("for an open-location request choose an observed suitable spot")
        );
        assert!(instruction.contains("If the owner left the location open or said figure it out"));
    }
}
#[test]
fn expanded_brief_can_be_followed_by_a_full_cohesive_batch() {
    let (mut h, corr) = start("Build a house");
    decide(
        &mut h,
        &corr,
        json!({"action":{"skill":"expand_build_brief","args_json":"{}"}}),
    );
    assert_eq!(h.models.len(), 2);
    decide(&mut h, &corr, json!({"actions":vec![place();32]}));
    for i in 0..32 {
        assert_eq!(acts(&h), i + 1);
        assert_eq!(h.models.len(), 2);
        let id = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&corr).unwrap();
    }
    assert_eq!(h.models.len(), 3);
}
#[test]
fn malformed_inline_briefs_or_batches_are_rejected_before_any_effect() {
    for d in [
        json!({"build_brief":"x".repeat(2049),"actions":[place()]}),
        json!({"build_brief":" ","action":place()}),
        json!({"build_brief":"bad\u{0000}","action":place()}),
        json!({"build_brief":"Draft only","actions":[place(),{"skill":"place","args_json":"{}"}]}),
    ] {
        let (mut h, corr) = start("Build a house");
        decide(&mut h, &corr, d);
        assert_eq!(acts(&h), 0);
    }
}
fn receipt_with(h: &mut MemoryHost, corr: &str, result: Value) {
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":id,
        "outcome_json":json!({"source":"adapter","result":result}).to_string()}),
        corr,
    )
    .unwrap();
}
fn tree_place(x: i64, y: i64, block: &str) -> Value {
    json!({"skill":"place","args_json":json!({"x":x,"y":y,"z":8,"block":format!("minecraft:{block}")}).to_string()})
}
fn last_prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
#[test]
fn christmas_tree_never_resends_a_placement_the_adapter_rejected_as_occupied() {
    let (mut h, corr) =
        start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 77, "spruce_log")}),
    );
    assert_eq!(acts(&h), 1);
    receipt_with(
        &mut h,
        &corr,
        json!({"status":"rejected","code":"occupied"}),
    );
    // The identical cell is refused locally: no adapter action, planner told why.
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 77, "spruce_log")}),
    );
    assert_eq!(acts(&h), 1, "an occupied placement must not be replayed");
    assert!(
        last_prompt(&h)["plan_validation_errors"]
            .to_string()
            .contains("repeated_occupied_place")
    );
    // A different cell (or block at a different location) is still allowed.
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 78, "spruce_log")}),
    );
    assert_eq!(acts(&h), 2);
    // The refusal survives receipt compaction (older receipts keep op/args/code only).
    for y in 79..84 {
        receipt_with(&mut h, &corr, json!({"status":"done","code":"placed"}));
        decide(
            &mut h,
            &corr,
            json!({"action":tree_place(344, y, "spruce_leaves")}),
        );
    }
    // Clearing world work between attempts forgets the local occupied refusal. The SDK fast
    // policy still set the failed identical action aside, so the retry is routed to the planner
    // (never replayed blindly) instead of being refused as a repeated occupied placement.
    receipt_with(&mut h, &corr, json!({"status":"done","code":"placed"}));
    decide(
        &mut h,
        &corr,
        json!({"action":{"skill":"dig","args_json":json!({"x":344,"y":77,"z":8}).to_string()}}),
    );
    receipt_with(&mut h, &corr, json!({"status":"done","code":"dug"}));
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 77, "spruce_log")}),
    );
    assert!(
        !last_prompt(&h)["plan_validation_errors"]
            .to_string()
            .contains("repeated_occupied_place"),
        "a cleared cell must not be refused as occupied: {}",
        last_prompt(&h)["plan_validation_errors"]
    );
}
#[test]
fn repeated_occupied_placements_end_in_a_terminal_report_not_an_endless_loop() {
    let (mut h, corr) = start("Build a Christmas tree here.");
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 77, "spruce_log")}),
    );
    receipt_with(
        &mut h,
        &corr,
        json!({"status":"rejected","code":"occupied"}),
    );
    for _ in 0..3 {
        decide(
            &mut h,
            &corr,
            json!({"action":tree_place(344, 77, "spruce_log")}),
        );
    }
    assert_eq!(acts(&h), 1);
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("refused"))
    );
}

// #1190: L1 christmas-tree replayed the identical interrupted spruce_log placement until the
// observation deadline expired ("Observation timed out; action not retried").
#[test]
fn christmas_tree_gets_actionable_feedback_when_an_interrupted_placement_is_replayed() {
    let (mut h, corr) =
        start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    let cell = || json!({"action":tree_place(344, 78, "spruce_log")});
    decide(&mut h, &corr, cell());
    assert_eq!(acts(&h), 1);
    receipt_with(
        &mut h,
        &corr,
        json!({"status":"failed","code":"interrupted"}),
    );
    // Replaying the identical interrupted placement must not dispatch, and the planner must be
    // told why (not just an opaque fast-policy SetAside).
    decide(&mut h, &corr, cell());
    assert_eq!(acts(&h), 1, "an interrupted placement must not be replayed");
    let errors = last_prompt(&h)["plan_validation_errors"].to_string();
    assert!(errors.contains("repeated_interrupted_place"), "{errors}");
    assert!(!errors.contains("SetAside"), "{errors}");
    // A different cell is still accepted.
    decide(
        &mut h,
        &corr,
        json!({"action":tree_place(344, 79, "spruce_log")}),
    );
    assert_eq!(acts(&h), 2);
}
