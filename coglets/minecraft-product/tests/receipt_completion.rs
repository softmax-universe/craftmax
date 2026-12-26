//! Lossy prompt summaries must not erase completion/retry verifier facts.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn plan(h: &mut MemoryHost, corr: &str, mut decision: Value) {
    decision["completion_requirements"] = json!([]);
    let req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        corr,
    )
    .unwrap();
}
fn act(h: &mut MemoryHost, corr: &str, x: i64, result: Value) {
    plan(
        h,
        corr,
        json!({"action":{"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()}}),
    );
    let action = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
}

#[test]
fn compacted_failure_blocks_completion_and_blind_retry() {
    for retry in [false, true] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"Fly a little dance."}),
            &corr,
        )
        .unwrap();
        act(&mut h, &corr, 0, json!({"status":"failed"}));
        for x in 1..5 {
            act(&mut h, &corr, x, json!({"status":"done"}));
        }
        if retry {
            act(&mut h, &corr, 0, json!({"status":"done"}));
        }
        plan(
            &mut h,
            &corr,
            json!({"reply":"Done.","action":null,"disposition":"done","construction_required":false}),
        );
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(report.args["status"].as_text(), Some("needs_help"));
    }
}

#[test]
fn compacted_partial_or_truncated_area_never_becomes_complete() {
    for evidence in [
        json!({"skipped":[{"code":"not_in_claim"}]}),
        json!({"skipped":[]}),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build and dance.","advertised_ops":["mc.fill_area","mc.goto"]}),
            &corr,
        )
        .unwrap();
        plan(
            &mut h,
            &corr,
            json!({"action":{"skill":"fill_area","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"x2\":1,\"y2\":70,\"z2\":1,\"block\":\"minecraft:stone\"}"}}),
        );
        let action = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let outcome = if evidence["skipped"].as_array().unwrap().is_empty() {
            json!({"source":"adapter","truncated":true,"result":{"status":"done"}})
        } else {
            json!({"source":"adapter","result":{"status":"done","evidence":evidence}})
        };
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":outcome.to_string()}),
            &corr,
        )
        .unwrap();
        for x in 1..5 {
            act(&mut h, &corr, x, json!({"status":"done"}));
        }
        plan(
            &mut h,
            &corr,
            json!({"reply":"Done.","action":null,"disposition":"done","construction_required":false}),
        );
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(report.args["status"].as_text(), Some("needs_help"));
    }
}

/// The host's stand-in for a rejected receipt is accepted and stays incomplete.
#[test]
fn fallback_receipt_of_a_skipped_actor_program_never_becomes_complete() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a wall.","advertised_ops":["mc.place","mc.fill_area"]}),
        &corr,
    )
    .unwrap();
    let steps = json!({"steps":[{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}]});
    plan(
        &mut h,
        &corr,
        json!({"action":{"skill":"build_plan","args_json":steps.to_string()}}),
    );
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    let outcome = json!({"source":"actor","truncated":true,"result":{"status":"done","code":null,"note":"",
        "evidence":{"truncated":true,"skipped":[{"code":"truncated"}]}}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":id,"outcome_json":outcome.to_string()}),
        &corr,
    )
    .unwrap();
    plan(
        &mut h,
        &corr,
        json!({"reply":"Done.","action":null,"disposition":"done","construction_required":true}),
    );
    let report = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(report.args["status"].as_text(), Some("needs_help"));
}

#[test]
fn compacted_actor_program_preserves_failed_identity_and_forbids_blind_retry() {
    for retry in [false, true] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(USER, "user.request", json!({"intent":"Build a large house.","advertised_ops":["mc.goto","mc.place","mc.clear_area","mc.fill_area"]}), &corr).unwrap();
        let big_steps: Vec<Value> = (0..12)
            .map(|i| json!({"skill":"place","args_json":json!({"x":i,"y":70,"z":0,"block":"minecraft:stone_bricks"}).to_string()}))
            .collect();
        let build_args = json!({"steps": big_steps}).to_string();
        assert!(build_args.len() > 512);
        plan(
            &mut h,
            &corr,
            json!({"action":{"skill":"build_plan","args_json":build_args}}),
        );
        let first_id = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        h.event(BODY, "body.receipt", json!({"action_id":first_id,"outcome_json":json!({"source":"actor","result":{"status":"needs_help","code":"occupied"}}).to_string()}), &corr).unwrap();
        // Push past FULL_RECEIPTS (3) so the >512-byte actor row compacts multiple times.
        for x in 1..5 {
            act(&mut h, &corr, x, json!({"status":"done"}));
        }
        if retry {
            // Replanning the same failed program cannot bypass the Surprise ban,
            // even after lossy receipt compaction.
            let count = h
                .actions
                .iter()
                .filter(|a| a.capability == "actor.assign_program")
                .count();
            plan(
                &mut h,
                &corr,
                json!({"action":{"skill":"build_plan","args_json":build_args}}),
            );
            assert_eq!(
                h.actions
                    .iter()
                    .filter(|a| a.capability == "actor.assign_program")
                    .count(),
                count
            );
        }
        plan(
            &mut h,
            &corr,
            json!({"reply":"House built.","action":null,"disposition":"done","construction_required":true}),
        );
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(report.args["status"].as_text(), Some("needs_help"));
    }
}
