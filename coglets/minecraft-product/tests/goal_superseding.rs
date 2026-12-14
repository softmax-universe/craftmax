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
    let mut h = MemoryHost::default();
    h.request();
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
    let mut h = MemoryHost::default();
    h.request();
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
    let mut h = MemoryHost::default();
    h.request();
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
    let mut h = MemoryHost::default();
    h.request();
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
    let mut h = MemoryHost::default();
    h.request();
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
    let mut h = MemoryHost::default();
    h.request();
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
