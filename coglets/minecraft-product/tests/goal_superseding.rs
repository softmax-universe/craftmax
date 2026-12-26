//! Offline guest policy: real wake/checkpoints, authored decisions, no live inference.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn receipt(h: &mut MemoryHost, status: &str) {
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":status}}).to_string()}), CORR).unwrap();
}
fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":decision.to_string()}),
        CORR,
    )
    .unwrap();
}
fn query(what: &str) -> Value {
    json!({"skill":"query","args_json":json!({"what":what}).to_string()})
}
fn requested_host() -> MemoryHost {
    let mut h = MemoryHost::default();
    h.request();
    h
}
#[test]
fn additive_steering_keeps_unfinished_goal_through_inflight_receipt() {
    for addition in [
        "Add some trees and animals as well.",
        "Also add trees",
        "and add animals",
        "Add trees too",
    ] {
        let mut h = MemoryHost::default();
        let original = "Now add a beach. Instead of having the island be square, make it more organic looking.";
        h.event(USER, "user.request", json!({"intent":original}), CORR)
            .unwrap();
        plan(
            &mut h,
            json!({"action":{"skill":"dig","args_json":"{\"x\":0,\"y\":70,\"z\":0}"}}),
        );
        h.event(USER, "user.steer", json!({"text":addition}), CORR)
            .unwrap();
        receipt(&mut h, "done");
        let p = prompt(&h);
        let goal = p["active_request"].as_str().unwrap();
        assert!(goal.starts_with(original));
        assert!(goal.contains("keep all earlier unfinished work"));
        assert!(goal.ends_with(addition));
        assert!(!goal.contains("supersedes conflicting"));
        assert_eq!(p["owner_request"], p["active_request"]);
        assert!(p["adapter_receipts_json"].to_string().contains("mc.dig"));
    }
}
#[test]
fn house_refinement_preserves_active_build_goal() {
    for adjustment in [
        "The house needs to be empty inside and I want furniture",
        "The house needs to be empty inside and I went furniture",
        "Make it taller",
    ] {
        let mut h = MemoryHost::default();
        let original = "Build a house right here";
        h.event(USER, "user.request", json!({"intent":original}), CORR)
            .unwrap();
        plan(
            &mut h,
            json!({"build_brief":"A hollow house with walls, floor, roof and an empty room.",
            "action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:oak_planks\"}"}}),
        );
        let before: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(!before["active"]["build_plan"].is_null());
        h.event(
            USER,
            "user.steer",
            json!({"text":adjustment,"fast_concierge":true}),
            CORR,
        )
        .unwrap();
        assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
        let fast = prompt(&h);
        assert_eq!(fast["active_request"], original);
        assert_eq!(fast["steering_text"], adjustment);
        assert!(fast["goal_ledger"].is_object());
        plan(
            &mut h,
            json!({"steer_kind":"refine","concierge_reply":"Updating the house."}),
        );
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert_eq!(state["active"]["flight"]["superseded"], false);
        assert_eq!(
            state["active"]["build_plan"],
            before["active"]["build_plan"]
        );
        assert_eq!(state["active"]["goal_uid"], before["active"]["goal_uid"]);
        assert_eq!(state["active"]["construction_required"], true);
        assert_eq!(state["goal_stack"], before["goal_stack"]);
        receipt(&mut h, "done");
        let p = prompt(&h);
        let goal = p["active_request"].as_str().unwrap();
        assert!(goal.starts_with(original));
        assert!(goal.contains("keep all earlier unfinished work"));
        assert!(goal.ends_with(adjustment));
        assert!(!goal.contains("supersedes conflicting"));
        assert_eq!(p["owner_request"], p["active_request"]);
        assert_eq!(p["steering_text"], adjustment);
        assert!(p["recent_user_requests"].to_string().contains(adjustment));
        assert!(p["adapter_receipts_json"].to_string().contains("mc.place"));
    }
}
#[test]
fn fast_receipt_race_retains_classifier_and_question_keeps_flight() {
    for kind in [
        "refine", "question", "confirm", "replace", "cancel", "invalid",
    ] {
        let mut h = requested_host();
        plan(
            &mut h,
            json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
        );
        h.event(
            USER,
            "user.steer",
            json!({"text":"What about the inside?","fast_concierge":true}),
            CORR,
        )
        .unwrap();
        let fast_id = h.models.last().unwrap().id.clone();
        let model_count = h.models.len();
        receipt(&mut h, "done");
        assert_eq!(
            h.models.len(),
            model_count,
            "receipt must not replace Fast: {kind}"
        );
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert_eq!(state["active"]["model"], fast_id);
        plan(&mut h, json!({"steer_kind":kind,"concierge_reply":null}));
        if kind != "cancel" {
            assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
            assert_eq!(prompt(&h)["steering_text"], "What about the inside?");
        }
    }
}
#[test]
fn fast_pending_survives_third_unsuccessful_actor_receipt() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Clear this area","advertised_ops":["mc.clear_area"]}),
        CORR,
    )
    .unwrap();
    {
        plan(
            &mut h,
            json!({"action":{"skill":"clear_area","args_json":"{\"x\":0,\"y\":1,\"z\":0,\"x2\":1,\"y2\":4,\"z2\":1,\"floor_y\":0}"}}),
        );
        let id = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        // Seed the two prior failed attempts in the durable checkpoint.
        let mut saved: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        saved["goals"][0]["failed_attempts"] = json!(2);
        h.files.insert(
            "/data/minecraft-product.json".into(),
            serde_json::to_vec(&saved).unwrap(),
        );
        h.event(
            USER,
            "user.steer",
            json!({"text":"Make it wider","fast_concierge":true}),
            CORR,
        )
        .unwrap();
        let model_id = h.models.last().unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":"{\"source\":\"actor\",\"result\":{\"status\":\"failed\"}}"}),CORR).unwrap();
        {
            let state: Value =
                serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
            assert_eq!(state["goals"][0]["failed_attempts"], 3);
            assert_eq!(state["active"]["model"], model_id);
            plan(
                &mut h,
                json!({"steer_kind":"refine","concierge_reply":null}),
            );
            assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
            assert_eq!(prompt(&h)["steering_text"], "Make it wider");
        }
    }
}
#[test]
fn fast_question_does_not_interrupt_or_ack_twice() {
    let mut h = requested_host();
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
    );
    let before: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Are you building?","fast_concierge":true}),
        CORR,
    )
    .unwrap();
    plan(
        &mut h,
        json!({"steer_kind":"question","concierge_reply":"Yes, the house is underway."}),
    );
    let after: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(before["active"]["flight"], after["active"]["flight"]);
    assert_eq!(
        before["active"]["active_request"],
        after["active"]["active_request"]
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
}
#[test]
fn explicit_supersede_beats_additive_language() {
    let mut h = requested_host();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Also build a tower", "supersede":true}),
        CORR,
    )
    .unwrap();
    assert_eq!(prompt(&h)["active_request"], "Also build a tower");
}
#[test]
fn replacement_cues_keep_existing_override_semantics() {
    for adjustment in [
        "Instead add trees too",
        "Stop and also add trees",
        "Cancel the beach",
        "Never mind, add trees as well",
        "instead build a tower",
        "stop",
        "start over",
        "scratch that",
    ] {
        let mut h = requested_host();
        h.event(
            USER,
            "user.steer",
            json!({"text":adjustment,"fast_concierge":true}),
            CORR,
        )
        .unwrap();
        plan(
            &mut h,
            json!({"steer_kind":if adjustment == "stop" {"cancel"} else {"replace"},"concierge_reply":"Changing the plan."}),
        );
        if adjustment == "stop" {
            let state: Value =
                serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
            assert!(state["active"].is_null());
            assert!(state["goal"].is_null());
        } else {
            assert_eq!(prompt(&h)["active_request"], adjustment);
        }
    }
}
#[test]
fn build_supersedes_active_and_queued_follow_and_confirmation_keeps_build() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Follow me"}), CORR)
        .unwrap();
    let follow = json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"});
    plan(&mut h, json!({"actions":[follow,follow]}));
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap();
    let args: Value = serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(args["seconds"], 5);
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a house with spacious rooms and tall ceilings", "supersede":true}),
        CORR,
    )
    .unwrap();
    receipt(&mut h, "cancelled");
    let p = prompt(&h);
    assert_eq!(
        p["active_request"],
        "Build a house with spacious rooms and tall ceilings"
    );
    assert_eq!(p["owner_request"], p["active_request"]);
    assert_eq!(
        p["adapter_receipts_json"],
        json!([]),
        "retired follow receipt stays out of the new prompt"
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1,
        "queued follow was purged"
    );
    plan(&mut h, json!({"action":null,"disposition":"needs_help"}));
    h.event(
        USER,
        "user.request",
        json!({"intent":"Yes"}),
        &"2".repeat(32),
    )
    .unwrap();
    assert_eq!(prompt(&h)["active_request"], p["active_request"]);
}
#[test]
fn superseded_mutation_retains_uncertain_world_evidence() {
    let mut h = requested_host();
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
    );
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a different house", "supersede":true}),
        CORR,
    )
    .unwrap();
    receipt(&mut h, "uncertain");
    let p = prompt(&h);
    assert_eq!(p["active_request"], "Build a different house");
    assert!(p["adapter_receipts_json"].to_string().contains("uncertain"));
}
#[test]
fn already_received_uncertain_mutation_survives_replacement() {
    let mut h = requested_host();
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
    );
    receipt(&mut h, "uncertain");
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a different house", "supersede":true}),
        CORR,
    )
    .unwrap();
    let p = prompt(&h);
    assert_eq!(p["active_request"], "Build a different house");
    assert!(p["adapter_receipts_json"].to_string().contains("uncertain"));
}
#[test]
fn late_superseded_build_receipt_does_not_block_explicit_follow() {
    let mut h = requested_host();
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
    );
    h.event(
        USER,
        "user.steer",
        json!({"text":"Follow me now instead", "supersede":true}),
        CORR,
    )
    .unwrap();
    receipt(&mut h, "done");
    assert!(
        prompt(&h)["adapter_receipts_json"]
            .to_string()
            .contains("mc.place")
    );
    plan(
        &mut h,
        json!({"action":{"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"}}),
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        2
    );
}
#[test]
fn fresh_query_spin_is_rejected_but_world_work_allows_verification() {
    let mut h = requested_host();
    plan(&mut h, json!({"action":query("nearest_blocks")}));
    receipt(&mut h, "done");
    plan(&mut h, json!({"action":query("nearest_blocks")}));
    assert!(
        prompt(&h)["plan_validation_errors"]
            .to_string()
            .contains("duplicate_fresh_query")
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    plan(&mut h, json!({"action":{"skill":"come","args_json":"{}"}}));
    receipt(&mut h, "uncertain");
    plan(&mut h, json!({"action":query("nearest_blocks")}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        3
    );
}
#[test]
fn duplicate_queries_in_one_batch_send_nothing_and_repeated_invalid_plans_stop() {
    let mut h = requested_host();
    for _ in 0..3 {
        plan(
            &mut h,
            json!({"actions":[query("nearest_blocks"),query("inventory"),query("nearest_blocks")]}),
        );
    }
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("refused"))
    );
}
#[test]
fn stale_follow_cannot_resume_after_build_work_but_new_owner_follow_can() {
    let mut h = requested_host();
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}),
    );
    receipt(&mut h, "done");
    let follow = json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"});
    plan(&mut h, json!({"action":follow}));
    assert!(
        prompt(&h)["plan_validation_errors"]
            .to_string()
            .contains("follow_superseded_by_build")
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    h.event(
        USER,
        "user.steer",
        json!({"text":"Follow me now instead", "supersede":true}),
        CORR,
    )
    .unwrap();
    plan(&mut h, json!({"action":follow}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        2
    );
}
#[test]
fn non_additive_steer_during_follow_owner_supersedes_reports_new_goal_and_speaks_admission_reply() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Follow me.","advertised_ops":["mc.follow","mc.stop","mc.place","mc.clear_area"]}),CORR).unwrap();
    plan(
        &mut h,
        json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}),
    );
    let follow_id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a large farmhouse.","admission_reply":"On it now."}),
        CORR,
    )
    .unwrap();
    let say = h
        .actions
        .iter()
        .rfind(|a| a.capability == "face.say")
        .unwrap();
    assert_eq!(say.args["text"].as_text(), Some("On it now."));
    let report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(
        report.args["intent"].as_text(),
        Some("Build a large farmhouse.")
    );
    assert_eq!(report.args["status"].as_text(), Some("steering"));
    assert_eq!(
        craftmax_minecraft_product::intent_status("steering"),
        ("working", "steering")
    );
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["flight"]["superseded"], true);
    h.event(BODY,"body.receipt",json!({"action_id":follow_id,"outcome_json":"{\"source\":\"actor\",\"result\":{\"status\":\"cancelled\"}}"}),CORR).unwrap();
    let resumed_report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(
        resumed_report.args["intent"].as_text(),
        Some("Build a large farmhouse.")
    );
    assert_eq!(resumed_report.args["status"].as_text(), Some("planning"));
    let p = prompt(&h);
    assert_eq!(p["active_request"], "Build a large farmhouse.");
    assert_eq!(p["owner_request"], "Build a large farmhouse.");
    assert_eq!(
        p["adapter_receipts_json"],
        json!([]),
        "retired follow_owner receipt must stay out of replacement prompt"
    );
}
#[test]
fn fast_build_steer_retires_follow_owner_even_when_classified_refine() {
    for kind in ["refine", "replace"] {
        let mut h = MemoryHost::default();
        h.event(USER,"user.request",json!({"intent":"Follow","advertised_ops":["mc.follow","mc.stop","mc.place","mc.clear_area"]}),CORR).unwrap();
        plan(
            &mut h,
            json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}),
        );
        let follow_id = h
            .actions
            .iter()
            .rfind(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        h.event(
            USER,
            "user.steer",
            json!({"text":"Build a 10 x 20 cabin","fast_concierge":true}),
            CORR,
        )
        .unwrap();
        assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
        plan(&mut h, json!({"steer_kind":kind,"concierge_reply":null}));
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert_eq!(state["active"]["active_request"], "Build a 10 x 20 cabin");
        assert_eq!(state["active"]["flight"]["superseded"], true);
        assert_eq!(
            state["goal_stack"],
            json!([]),
            "follow must not resume after the cabin"
        );
        h.event(BODY,"body.receipt",json!({"action_id":follow_id,"outcome_json":"{\"source\":\"actor\",\"result\":{\"status\":\"cancelled\"}}"}),CORR).unwrap();
        let p = prompt(&h);
        assert_eq!(p["active_request"], "Build a 10 x 20 cabin");
        assert_eq!(p["owner_request"], p["active_request"]);
        assert_eq!(p["adapter_receipts_json"], json!([]));
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "actor.assign_program")
                .count(),
            1
        );
    }
}
#[test]
fn follow_fast_questions_confirmations_and_invalid_output_keep_flight() {
    for (kind, text, reply) in [
        ("question", "Are you following me?", json!(null)),
        ("confirm", "Yes", json!(null)),
        ("invalid", "Build a 10 x 20 cabin", json!(null)),
        ("unclassified", "Build a 10 x 20 cabin", json!(null)),
        ("refine", "Build a 10 x 20 cabin", json!({"bad":true})),
        ("replace", "Build a 10 x 20 cabin", json!("")),
        ("cancel", "Stop", json!(42)),
    ] {
        let mut h = MemoryHost::default();
        h.event(
            USER,
            "user.request",
            json!({"intent":"Follow","advertised_ops":["mc.follow","mc.stop"]}),
            CORR,
        )
        .unwrap();
        plan(
            &mut h,
            json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}),
        );
        let before: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        h.event(
            USER,
            "user.steer",
            json!({"text":text,"fast_concierge":true}),
            CORR,
        )
        .unwrap();
        plan(&mut h, json!({"steer_kind":kind,"concierge_reply":reply}));
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert_eq!(
            state["active"]["flight"], before["active"]["flight"],
            "{kind}"
        );
        assert_eq!(
            state["active"]["intent"], before["active"]["intent"],
            "Actor authorization must keep the captured intent"
        );
        assert_eq!(
            state["active"]["active_request"],
            before["active"]["active_request"]
        );
        assert_eq!(state["active"]["goal_uid"], before["active"]["goal_uid"]);
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "actor.cancel_program")
        );
    }
}
#[test]
fn follow_distance_refinement_replans_instead_of_leaving_old_actor_running() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Follow","advertised_ops":["mc.follow","mc.stop"]}),
        CORR,
    )
    .unwrap();
    plan(
        &mut h,
        json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}),
    );
    h.event(
        USER,
        "user.steer",
        json!({"text":"Follow at a distance of 5 blocks","fast_concierge":true}),
        CORR,
    )
    .unwrap();
    plan(
        &mut h,
        json!({"steer_kind":"refine","concierge_reply":null}),
    );
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["flight"]["superseded"], true);
    assert_eq!(
        prompt(&h)["active_request"],
        "Follow at a distance of 5 blocks"
    );
}
#[test]
fn superseded_cancelled_non_follow_receipt_does_not_block_done() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Cut down five trees.","advertised_ops":["mc.dig","mc.place","mc.stop"]}),
        CORR,
    )
    .unwrap();
    plan(
        &mut h,
        json!({"action":{"skill":"dig","args_json":"{\"x\":0,\"y\":70,\"z\":0}"}}),
    );
    let dig_id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a farmhouse.","admission_reply":"On it now."}),
        CORR,
    )
    .unwrap();
    let report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(report.args["intent"].as_text(), Some("Build a farmhouse."));
    h.event(BODY,"body.receipt",json!({"action_id":dig_id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"cancelled\"}}"}),CORR).unwrap();
    let retired_report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(retired_report.args["status"].as_text(), Some("planning"));
    assert_eq!(
        prompt(&h)["adapter_receipts_json"],
        json!([]),
        "superseded cancelled action stays out of replacement prompt"
    );
    plan(
        &mut h,
        json!({"action":{"skill":"place","args_json":"{\"x\":2,\"y\":70,\"z\":2,\"block\":\"minecraft:oak_planks\"}"}}),
    );
    let id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"changed":[{"pos":{"x":2,"y":70,"z":2}}]}}}).to_string()}),CORR).unwrap();
    plan(
        &mut h,
        json!({"action":null,"reply":"Built the farmhouse.","disposition":"done","completion_requirements":[]}),
    );
    let final_report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(final_report.args["status"].as_text(), Some("answered"));
}
#[test]
fn report_uses_latest_segment_across_steer_replace() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Make a park"}), CORR)
        .unwrap();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Build a stone bench"}),
        CORR,
    )
    .unwrap();
    let report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(report.args["intent"].as_text(), Some("Build a stone bench"));
    assert!(
        prompt(&h)["active_request"]
            .as_str()
            .unwrap()
            .contains("supersedes conflicting")
    );
}
#[test]
fn incomplete_nudges_preserve_replacement_goal_and_wake_after_inflight_actor() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"old request","advertised_ops":["mc.clear_area"]}),
        CORR,
    )
    .unwrap();
    h.event(USER,"user.steer",json!({"text":"Clear this tree instead","supersede":true,"owner_snapshot_json":json!({"looking_at":{"x":0,"y":1,"z":0}}).to_string()}),CORR).unwrap();
    plan(
        &mut h,
        json!({"action":{"skill":"clear_area","args_json":"{\"x\":0,\"y\":1,\"z\":0,\"x2\":1,\"y2\":4,\"z2\":1,\"floor_y\":0}"}}),
    );
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    let before = h.models.len();
    for cue in ["You're not done", "You missed a spot"] {
        h.event(USER,"user.steer",json!({"text":cue,"supersede":true,"owner_snapshot_json":json!({"looking_at":null}).to_string()}),CORR).unwrap();
    }
    assert_eq!(h.models.len(), before);
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "actor.cancel_program")
    );
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"completed_cells":4}}}).to_string()}),CORR).unwrap();
    let p = prompt(&h);
    assert_eq!(h.models.len(), before + 1);
    assert_eq!(
        p["active_request"],
        "Clear this tree instead — owner follow-up: You missed a spot"
    );
    assert_eq!(p["command_owner_snapshot"]["looking_at"]["y"], 1);
    assert!(
        !p["adapter_receipts_json"]
            .to_string()
            .contains("superseded\":true")
    );
}
#[test]
fn replacement_goal_gets_a_fresh_query_budget() {
    for explicit in [false, true] {
        let mut h = requested_host();
        let probe = |i: i64| json!({"skill":"query","args_json":json!({"what":"can_reach","to":{"x":i,"y":70,"z":0}}).to_string()});
        for i in 0..6 {
            plan(&mut h, json!({"action":probe(i)}));
            receipt(&mut h, "done");
        }
        h.event(
            USER,
            "user.steer",
            json!({"text":"Instead inspect the new location", "supersede":explicit}),
            CORR,
        )
        .unwrap();
        plan(&mut h, json!({"action":probe(10)}));
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "minecraft.act")
                .count(),
            7,
            "replacement may inspect, supersede={explicit}"
        );
        receipt(&mut h, "done");
        assert!(
            !prompt(&h)["plan_validation_errors"]
                .to_string()
                .contains("query_loop")
        );
    }
}
#[test]
fn consecutive_distinct_query_only_rounds_are_bounded() {
    let mut h = requested_host();
    let probe = |i: i64| json!({"skill":"query","args_json":json!({"what":"can_reach","to":{"x":i,"y":70,"z":0}}).to_string()});
    for i in 0..6 {
        plan(&mut h, json!({"action":probe(i)}));
        receipt(&mut h, "done");
    }
    let sent = h
        .actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count();
    assert_eq!(sent, 6);
    plan(&mut h, json!({"action":probe(6)}));
    assert!(
        prompt(&h)["plan_validation_errors"]
            .to_string()
            .contains("query_loop")
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        6,
        "seventh query is not dispatched"
    );
    // Acting resets the bound.
    plan(&mut h, json!({"action":{"skill":"come","args_json":"{}"}}));
    receipt(&mut h, "done");
    plan(&mut h, json!({"action":probe(7)}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        8
    );
}
