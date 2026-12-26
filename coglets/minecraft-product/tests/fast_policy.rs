//! Offline host tests; authored adapter receipts are not physical-world proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
fn control(h: &mut MemoryHost, version: u64, expected: Value, aside: Vec<&str>) {
    h.event(
        USER,
        "fast_policy.install",
        json!({"policy_json":json!({"version":version,
        "policy":{"expected":expected},"slow_required":[],"set_aside":aside}).to_string()}),
        CORR,
    )
    .unwrap();
}
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(h.files.get("/data/minecraft-product.json").unwrap()).unwrap()
}
fn acts(h: &MemoryHost) -> usize {
    h.actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count()
}
fn receipt(h: &mut MemoryHost, evidence: Value) {
    let id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":evidence}}).to_string()}),CORR).unwrap();
}
fn plan(h: &mut MemoryHost, steps: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":json!({"actions":steps}).to_string()}),
        CORR,
    )
    .unwrap();
}
fn query(what: &str) -> Value {
    json!({"skill":"query","args_json":json!({"what":what}).to_string()})
}
#[test]
fn verified_fast_actions_make_zero_additional_slow_calls() {
    let mut h = MemoryHost::default();
    control(
        &mut h,
        1,
        json!({"mc.query":{"predicate":"Present","pointer":"/result/evidence/answer"}}),
        vec![],
    );
    h.request();
    plan(&mut h, json!([query("inventory"), query("ground")]));
    receipt(&mut h, json!({"answer":[]}));
    assert_eq!(acts(&h), 2);
    assert_eq!(
        h.models.len(),
        1,
        "initial planning only; fast continuation is offline"
    );
}
#[test]
fn missing_expected_result_surprises_and_cannot_repeat_or_claim_done() {
    let mut h = MemoryHost::default();
    control(
        &mut h,
        1,
        json!({"mc.query":{"predicate":"Present","pointer":"/result/evidence/answer"}}),
        vec![],
    );
    h.request();
    plan(&mut h, json!([query("inventory"), query("ground")]));
    receipt(&mut h, json!({}));
    assert_eq!(acts(&h), 1);
    assert_eq!(h.models.len(), 2);
    assert_eq!(
        state(&h)["fast_policy"]["surface"]["last_surprise"]["action"]["kind"],
        "mc.query"
    );
    plan(&mut h, json!([query("inventory")]));
    assert_eq!(
        acts(&h),
        1,
        "Slow cannot blindly repeat the failed operation"
    );
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"reply":"done","disposition":"done","construction_required":false}).to_string()}),CORR).unwrap();
    let report = h
        .actions
        .iter()
        .rfind(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(report.args["status"].as_text(), Some("needs_help"));
}
#[test]
fn set_aside_abstains_and_controls_are_authorized() {
    let mut h = MemoryHost::default();
    control(&mut h, 1, json!({}), vec!["mc.query"]);
    assert!(
        h.event(PLANNER, "fast_policy.rollback", json!({}), CORR)
            .is_err()
    );
    h.request();
    plan(&mut h, json!([query("inventory")]));
    assert_eq!(acts(&h), 0);
    assert_eq!(h.models.len(), 2);
    assert!(
        h.event(USER, "fast_policy.rollback", json!({}), CORR)
            .is_err(),
        "busy policy cannot change predictions"
    );
}
#[test]
fn rollback_restores_previous_offline_and_does_not_oscillate() {
    let mut h = MemoryHost::default();
    control(&mut h, 1, json!({}), vec![]);
    control(&mut h, 2, json!({}), vec!["mc.query"]);
    h.event(USER, "fast_policy.rollback", json!({}), CORR)
        .unwrap();
    assert_eq!(h.models.len(), 0);
    assert_eq!(acts(&h), 0);
    assert_eq!(state(&h)["fast_policy"]["policy"]["current"]["version"], 1);
    assert!(state(&h)["fast_policy"]["policy"]["previous"].is_null());
    h.event(USER, "fast_policy.rollback", json!({}), CORR)
        .unwrap();
    assert_eq!(state(&h)["fast_policy"]["policy"]["current"]["version"], 1);
    h.request();
    plan(&mut h, json!([query("inventory")]));
    assert_eq!(acts(&h), 1);
}
