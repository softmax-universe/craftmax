//! Offline regression tests from cold review; not physical-world proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, USER};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
fn install(h: &mut MemoryHost, policy: Value) {
    h.event(USER,"fast_policy.install",json!({"policy_json":policy.to_string()}),CORR).unwrap();
}
#[test]
fn forbidden_outcome_escalates_and_blocks_repeat() {
    let mut h=MemoryHost::default();
    install(&mut h,json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[],
        "not_expected":[{"predicate":"Equals","pointer":"/result/evidence/unsafe","value":true}]}));
    h.request(); let req=h.models[0].id.clone();
    h.event(craftmax_minecraft_product::PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":[{"skill":"query","args_json":"{\"what\":\"inventory\"}"},{"skill":"query","args_json":"{\"what\":\"ground\"}"}]}).to_string()}),CORR).unwrap();
    let id=h.actions.iter().find(|a|a.capability=="minecraft.act").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"unsafe":true}}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(),2);
    assert_eq!(h.actions.iter().filter(|a|a.capability=="minecraft.act").count(),1);
    let state:Value=serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(!state["fast_policy"]["surface"]["last_surprise"]["not_expected"].is_null());
    let req=h.models[1].id.clone(); h.plan(&req,json!({"skill":"query","args_json":"{\"what\":\"inventory\"}"}));
    assert_eq!(h.actions.iter().filter(|a|a.capability=="minecraft.act").count(),1);
}
#[test]
fn actor_done_without_expected_evidence_returns_to_slow() {
    let mut h=MemoryHost::default();
    install(&mut h,json!({"version":1,"policy":{"expected":{"actor.assign_program":{"predicate":"Present","pointer":"/result/evidence/answer"}}},"slow_required":[],"set_aside":[]}));
    h.event(USER,"user.request",json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),CORR).unwrap();
    let req=h.models[0].id.clone(); h.plan(&req,json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}));
    let id=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(),2);
    let state:Value=serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(!state["active"].is_null());
}

#[test]
fn actor_program_surprise_is_scoped_to_program_and_fresh_turns_keep_working() {
    let mut h=MemoryHost::default();
    install(&mut h,json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[],
        "not_expected":[{"predicate":"Equals","pointer":"/result/status","value":"cancelled"}]}));

    h.event(USER,"user.request",json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),CORR).unwrap();
    let req=h.models[0].id.clone();
    h.plan(&req,json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}));
    let first=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":first,"outcome_json":json!({"source":"actor","result":{"status":"cancelled"}}).to_string()}),CORR).unwrap();
    assert!(h.models.len() >= 2, "a cancelled receipt must escalate, not disappear");

    // A new user turn must not inherit a global actor.assign_program SetAside.
    h.event(USER,"user.request",json!({"intent":"Follow me here","advertised_ops":["mc.follow"]}),CORR).unwrap();
    let req=h.models.last().unwrap().id.clone();
    h.plan(&req,json!({"skill":"follow_owner","args_json":"{\"dist\":3}"}));
    assert_eq!(h.actions.iter().filter(|a|a.capability=="actor.assign_program").count(),2,
        "fresh follow_owner must be admitted after an unrelated cancelled program");

    // The fresh turn was admitted and did not enter a repeated SetAside loop.
    // Its second planner response is bounded by the normal request lifecycle.
    assert!(h.models.len() <= 3, "fresh turn must not spin Slow Planner indefinitely");
}
#[test]
fn factory_success_must_verify_before_settlement_and_cannot_repeat() {
    let mut h=MemoryHost::default();
    install(&mut h,json!({"version":1,"policy":{"expected":{"factory.request":{"predicate":"Present","pointer":"/result/evidence/verified_ticket"}}},"slow_required":[],"set_aside":[]}));
    let req=h.request();
    let action=json!({"skill":"request_capability","args_json":json!({"title":"Dance","requested_capability":"dance","user_intent":"dance","why_missing":"no dance skill","target_coglet":"product"}).to_string()});
    h.plan(&req,action.clone());
    let id=h.actions.iter().find(|a|a.capability=="factory.request").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"factory","result":{"status":"done","evidence":{"ticket_id":"11111111111111111111111111111111","requested_capability":"dance"}}}).to_string()}),CORR).unwrap();
    assert_eq!(h.models.len(),2,"unverified Factory success must escalate to Slow");
    let state:Value=serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["fast_policy"]["surface"]["last_surprise"]["action"]["kind"],"factory.request");
    assert!(!state["active"].is_null());
    assert!(!h.actions.iter().any(|a|a.capability=="product.report" && a.args["status"].as_text()==Some("waiting_for_factory")));
    let req=h.models[1].id.clone(); h.plan(&req,action);
    assert_eq!(h.actions.iter().filter(|a|a.capability=="factory.request").count(),1,"Slow cannot repeat the unverified ticket request");
}
#[test]
fn control_events_are_subscribed() {
    let manifest:Value=serde_json::from_str(include_str!("../manifest.json")).unwrap();
    for kind in ["fast_policy.install","fast_policy.rollback"] {
        assert!(manifest["subscriptions"].as_array().unwrap().contains(&json!(kind)));
    }
}
