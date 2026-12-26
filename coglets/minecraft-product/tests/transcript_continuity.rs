//! Regression tests for canonical structured `recent_turns`, multi-turn deictic
//! grounding, legacy checkpoint migration, and post-completion confirmation guards.
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

fn prompt_json(h: &MemoryHost, i: usize) -> Value {
    serde_json::from_str(h.models[i].input["prompt"].as_text().unwrap()).unwrap()
}

#[test]
fn multi_turn_deictic_road_preserves_question_and_both_coordinates_in_recent_turns() {
    let mut h = MemoryHost::default();
    let c1 = "1".repeat(32);
    let start_snap = json!({
        "looking_at": {"x": -29, "y": 86, "z": 6, "block": "minecraft:grass_block"},
        "pos": {"x": -28.5, "y": 87.2, "z": 5.8}
    });
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Build a road that goes from",
            "fast_concierge": true,
            "owner_snapshot_json": start_snap.to_string()
        }),
        &c1,
    )
    .unwrap();
    let req1 = h.models.last().unwrap().id.clone();
    assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
    // Fast Concierge asks for the missing destination directly via route: "answer".
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": req1,
            "decision_json": json!({"route": "answer", "concierge_reply": "Where should the road go?"}).to_string()
        }),
        &c1,
    )
    .unwrap();
    // route: "answer" must mark the goal Completed (not leave it Active in goal_ledger).
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["goals"][0]["status"], "completed");

    let c2 = "2".repeat(32);
    let end_snap = json!({
        "looking_at": {"x": 0, "y": 94, "z": 16, "block": "minecraft:grass_block"},
        "pos": {"x": 0.2, "y": 95.0, "z": 16.9}
    });
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "All the way to here",
            "fast_concierge": true,
            "owner_snapshot_json": end_snap.to_string()
        }),
        &c2,
    )
    .unwrap();
    // Fast Concierge sees the full dialogue including Pip's question and both float-safe coords.
    let fast_prompt = prompt_json(&h, h.models.len() - 1);
    let turns = fast_prompt["recent_turns"].as_array().unwrap();
    assert_eq!(turns.len(), 3);
    assert_eq!(turns[0]["role"], "user");
    assert_eq!(turns[0]["text"], "Build a road that goes from");
    assert_eq!(turns[0]["target_pos"], json!([-29, 86, 6]));
    assert_eq!(turns[0]["owner_pos"], json!([-29, 87, 5]));
    assert_eq!(turns[1]["role"], "assistant");
    assert_eq!(turns[1]["text"], "Where should the road go?");
    assert_eq!(turns[2]["role"], "user");
    assert_eq!(turns[2]["text"], "All the way to here");
    assert_eq!(turns[2]["target_pos"], json!([0, 94, 16]));
    assert_eq!(turns[2]["owner_pos"], json!([0, 95, 16]));

    // Fast routes to plan; Slow Planner also sees the full structured recent_turns.
    let req2 = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": req2,
            "decision_json": json!({"route": "plan", "concierge_reply": "Building the road there."}).to_string()
        }),
        &c2,
    )
    .unwrap();
    let slow_prompt = prompt_json(&h, h.models.len() - 1);
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    let slow_turns = slow_prompt["recent_turns"].as_array().unwrap();
    assert_eq!(slow_turns.len(), 4);
    assert_eq!(slow_turns[3]["role"], "assistant");
    assert_eq!(slow_turns[3]["text"], "Building the road there.");
}

#[test]
fn bare_confirmation_after_clean_completion_does_not_resurrect_completed_goal() {
    let mut h = MemoryHost::default();
    let c1 = "a".repeat(32);
    let tree_snap = json!({"looking_at": {"x": -37, "y": 88, "z": 4}});
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Clear this tree",
            "owner_snapshot_json": tree_snap.to_string()
        }),
        &c1,
    )
    .unwrap();
    let req1 = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": req1,
            "decision_json": json!({"action": {"skill": "come", "args_json": "{}"}}).to_string()
        }),
        &c1,
    )
    .unwrap();
    let act = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(
        BODY,
        "body.receipt",
        json!({
            "action_id": act,
            "outcome_json": json!({"source": "adapter", "result": {"status": "done", "code": "arrived"}}).to_string()
        }),
        &c1,
    )
    .unwrap();
    let req2 = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": req2,
            "decision_json": json!({"action": null, "construction_required": false, "disposition": "done", "reply": "Done."}).to_string()
        }),
        &c1,
    )
    .unwrap();

    // Bare "Yeah" after clean completion must not resurrect "Clear this tree", must not inherit
    // its stale receipts/gaze, and must not wipe s.goal / s.goal_receipts for a later nudge.
    let c2 = "b".repeat(32);
    let later_snap = json!({"looking_at": {"x": 5, "y": 90, "z": 5}});
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Yeah",
            "fast_concierge": true,
            "owner_snapshot_json": later_snap.to_string()
        }),
        &c2,
    )
    .unwrap();
    let fast_prompt = prompt_json(&h, h.models.len() - 1);
    assert_eq!(fast_prompt["active_request"], "Yeah");
    assert_eq!(fast_prompt["adapter_receipts_json"], json!([]));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["goal"], "Clear this tree");
    assert_eq!(state["goal_snapshot"], tree_snap);
    assert_eq!(state["goal_receipts"].as_array().unwrap().len(), 1);
    assert_eq!(state["active"]["concierge_follow_up"], false);
    assert_eq!(state["active"]["command_owner_snapshot"], later_snap);

    let req3 = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": req3,
            "decision_json": json!({"route": "answer", "concierge_reply": "Let me know what's next."}).to_string()
        }),
        &c2,
    )
    .unwrap();
    // A subsequent real nudge ("You're not done") still recovers the completed goal + receipts.
    let c3 = "c".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent": "You're not done"}),
        &c3,
    )
    .unwrap();
    let nudge_prompt = prompt_json(&h, h.models.len() - 1);
    assert!(
        nudge_prompt["active_request"]
            .as_str()
            .unwrap()
            .contains("Clear this tree")
    );
    assert_eq!(
        nudge_prompt["adapter_receipts_json"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn legacy_checkpoint_with_recent_requests_and_job_recent_user_requests_migrates_cleanly() {
    let mut h = MemoryHost::default();
    let legacy = json!({
        "seen": {},
        "requests": [],
        "observation": null,
        "active": null,
        "settled": {
            "correlation": "1".repeat(32),
            "intent": "Build a house",
            "active_request": "Build a house",
            "recent_user_requests": ["Come here"],
            "command_owner_snapshot": null,
            "play_profile": null,
            "advertised_ops": null,
            "rounds": 1,
            "model_errors": 0,
            "model": null,
            "flight": null,
            "receipts": [],
            "last_done": null,
            "last_reply": null
        },
        "recent_requests": ["Come here", "Build a house"]
    });
    h.files.insert(
        "/data/minecraft-product.json".into(),
        serde_json::to_vec(&legacy).unwrap(),
    );
    let c2 = "2".repeat(32);
    h.event(USER, "user.request", json!({"intent": "Add a roof"}), &c2)
        .unwrap();
    let p = prompt_json(&h, 0);
    assert_eq!(
        p["recent_user_requests"],
        json!(["Come here", "Build a house"])
    );
    let turns = p["recent_turns"].as_array().unwrap();
    assert_eq!(turns.len(), 3);
    assert_eq!(turns[0]["text"], "Come here");
    assert_eq!(turns[2]["text"], "Add a roof");

    // host.cancel clears recent_turns.
    h.event(USER, "host.cancel", json!({}), &c2).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["recent_turns"], json!([]));
}
