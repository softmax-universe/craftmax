//! Offline regression tests from cold review; not physical-world proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
fn install(h: &mut MemoryHost, policy: Value) {
    h.event(
        USER,
        "fast_policy.install",
        json!({"policy_json":policy.to_string()}),
        CORR,
    )
    .unwrap();
}
#[test]
fn forbidden_outcome_escalates_and_blocks_repeat() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[],
        "not_expected":[{"predicate":"Equals","pointer":"/result/evidence/unsafe","value":true}]}),
    );
    h.request();
    let req = h.models[0].id.clone();
    h.event(craftmax_minecraft_product::PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":[{"skill":"query","args_json":"{\"what\":\"inventory\"}"},{"skill":"query","args_json":"{\"what\":\"ground\"}"}]}).to_string()}),CORR).unwrap();
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"unsafe":true}}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(), 2);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(!state["fast_policy"]["surface"]["last_surprise"]["not_expected"].is_null());
    let req = h.models[1].id.clone();
    h.plan(
        &req,
        json!({"skill":"query","args_json":"{\"what\":\"inventory\"}"}),
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
}
#[test]
fn actor_done_without_expected_evidence_returns_to_slow() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{"actor.assign_program":{"predicate":"Present","pointer":"/result/evidence/answer"}}},"slow_required":[],"set_aside":[]}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),
        CORR,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    h.plan(
        &req,
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    );
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(), 2);
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(!state["active"].is_null());
}

fn cancelled_follow(h: &mut MemoryHost) {
    install(
        h,
        json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[]}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Follow me","advertised_ops":["mc.follow","mc.place"]}),
        CORR,
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(
        &req,
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    );
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"cancelled"}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(), 2, "cancelled receipt escalates to Slow");
}
fn fresh_plan(h: &mut MemoryHost, action: Value) {
    let req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"reply":"On it.","action":action}).to_string()}),
        &"2".repeat(32),
    )
    .unwrap();
}
fn fresh_request(h: &mut MemoryHost, intent: &str) {
    h.event(USER, "host.cancel", json!({}), CORR).unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":intent,"advertised_ops":["mc.follow","mc.place"]}),
        &"2".repeat(32),
    )
    .unwrap();
}
#[test]
fn cancelled_follow_does_not_block_identical_follow_on_fresh_turn() {
    let mut h = MemoryHost::default();
    cancelled_follow(&mut h);
    fresh_request(&mut h, "Follow me here");
    fresh_plan(
        &mut h,
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "actor.assign_program")
            .count(),
        2
    );
    assert_eq!(
        h.models.len(),
        3,
        "no guard-blocked Slow retry on fresh turn"
    );
}
#[test]
fn cancelled_follow_does_not_block_build_plan_on_fresh_turn() {
    let mut h = MemoryHost::default();
    cancelled_follow(&mut h);
    fresh_request(&mut h, "Build a stone block");
    fresh_plan(
        &mut h,
        json!({"skill":"build_plan","args_json":json!({"steps":[{"skill":"place","args_json":json!({"x":1,"y":64,"z":1,"block":"minecraft:stone"}).to_string()}]}).to_string()}),
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "actor.assign_program")
            .count(),
        2,
        "{}",
        String::from_utf8_lossy(&h.files["/data/minecraft-product.json"])
    );
    assert_eq!(h.models.len(), 3);
}
#[test]
fn explicit_actor_set_aside_survives_fresh_turn_and_bounds_slow_retries() {
    for rule in ["actor.assign_program", "actor.assign_program:follow_owner"] {
        let mut h = MemoryHost::default();
        install(
            &mut h,
            json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[rule]}),
        );
        h.event(
            USER,
            "user.request",
            json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),
            CORR,
        )
        .unwrap();
        for round in 0..3 {
            let req = h.models.last().unwrap().id.clone();
            h.plan(
                &req,
                json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
            );
            assert_eq!(h.models.len(), (round + 2).min(3));
        }
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "actor.assign_program")
        );
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(state["active"].is_null());
        assert_eq!(
            state["settled"]["validation_errors"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()["code"],
            "SetAsideBounded"
        );
        assert!(
            state["settled"]["validation_errors"][0]["reason"]
                .as_str()
                .is_some_and(|r| !r.is_empty())
        );
        fresh_request(&mut h, "Follow me again");
        fresh_plan(
            &mut h,
            json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
        );
        assert_eq!(
            h.models.len(),
            5,
            "fresh turn was really blocked by explicit control"
        );
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "actor.assign_program")
        );
    }
}
#[test]
fn factory_success_must_verify_before_settlement_and_cannot_repeat() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{"factory.request":{"predicate":"Present","pointer":"/result/evidence/verified_ticket"}}},"slow_required":[],"set_aside":[]}),
    );
    let req = h.request();
    let action = json!({"skill":"request_capability","args_json":json!({"title":"Dance","requested_capability":"dance","user_intent":"dance","why_missing":"no dance skill","target_coglet":"product"}).to_string()});
    h.plan(&req, action.clone());
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "factory.request")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"factory","result":{"status":"done","evidence":{"ticket_id":"11111111111111111111111111111111","requested_capability":"dance"}}}).to_string()}),CORR).unwrap();
    assert_eq!(
        h.models.len(),
        2,
        "unverified Factory success must escalate to Slow"
    );
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(
        state["fast_policy"]["surface"]["last_surprise"]["action"]["kind"],
        "factory.request"
    );
    assert!(!state["active"].is_null());
    assert!(!h.actions.iter().any(|a| a.capability == "product.report"
        && a.args["status"].as_text() == Some("waiting_for_factory")));
    let req = h.models[1].id.clone();
    h.plan(&req, action);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "factory.request")
            .count(),
        1,
        "Slow cannot repeat the unverified ticket request"
    );
}
#[test]
fn control_events_are_subscribed() {
    let manifest: Value = serde_json::from_str(include_str!("../manifest.json")).unwrap();
    for kind in ["fast_policy.install", "fast_policy.rollback"] {
        assert!(
            manifest["subscriptions"]
                .as_array()
                .unwrap()
                .contains(&json!(kind))
        );
    }
}
#[test]
fn program_specific_control_does_not_block_build_in_same_turn() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":["actor.assign_program:follow_owner"]}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Help here","advertised_ops":["mc.follow","mc.place"]}),
        CORR,
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(
        &req,
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    );
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req,json!({"skill":"build_plan","args_json":json!({"steps":[{"skill":"place","args_json":"{\"x\":1,\"y\":64,\"z\":1,\"block\":\"minecraft:stone\"}"}]}).to_string()}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "actor.assign_program")
            .count(),
        1
    );
    assert_eq!(h.models.len(), 2);
}
#[test]
fn alternating_blocked_operations_settle_without_exhaustion_error() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":["actor.assign_program","mc.query"]}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Help here","advertised_ops":["mc.follow","mc.query"]}),
        CORR,
    )
    .unwrap();
    for action in [
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
        json!({"skill":"query","args_json":"{\"what\":\"inventory\"}"}),
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    ] {
        let req = h.models.last().unwrap().id.clone();
        h.plan(&req, action);
    }
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_null());
    assert_eq!(h.models.len(), 3);
    assert_eq!(
        state["settled"]["validation_errors"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["code"],
        "SetAsideBounded"
    );
}
#[test]
fn cancelled_follow_allows_build_in_same_turn_without_clearing_history() {
    let mut h = MemoryHost::default();
    cancelled_follow(&mut h);
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req,json!({"skill":"build_plan","args_json":json!({"steps":[{"skill":"place","args_json":"{\"x\":1,\"y\":64,\"z\":1,\"block\":\"minecraft:stone\"}"}]}).to_string()}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "actor.assign_program")
            .count(),
        2
    );
    assert_eq!(h.models.len(), 2);
}
#[test]
fn staged_blocked_dispatch_counts_toward_recovery_budget() {
    let mut h = MemoryHost::default();
    install(
        &mut h,
        json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":["mc.query"]}),
    );
    let req = h.request();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":json!({"actions":[
        {"skill":"goto","args_json":"{\"x\":1,\"y\":64,\"z\":1}"},
        {"skill":"query","args_json":"{\"what\":\"inventory\"}"}]}).to_string()}),
        CORR,
    )
    .unwrap();
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),CORR).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["guard_blocked_rounds"], 1);
    for _ in 0..2 {
        let req = h.models.last().unwrap().id.clone();
        h.plan(
            &req,
            json!({"skill":"query","args_json":"{\"what\":\"inventory\"}"}),
        );
    }
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_null());
    assert_eq!(h.models.len(), 3);
    assert_eq!(
        state["settled"]["validation_errors"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["code"],
        "SetAsideBounded"
    );
}
