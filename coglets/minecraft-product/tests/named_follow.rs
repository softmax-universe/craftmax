//! Offline planner-contract regression; authored plans are not live-model/world evidence.
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn named_follow_prompt_uses_installed_primitive_instead_of_factory_refusal() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"follow Dot",
        "advertised_ops":["mc.query","mc.follow","mc.stop"]}), &"1".repeat(32)).unwrap();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(!instruction.contains("including sustained following of a mob/helper instead of the owner"),
        "the instruction must not contradict the installed entity-follow primitive");
    assert!(instruction.contains("For a named helper such as Dot"));
    assert!(instruction.contains("query entities"));
    assert!(instruction.contains("observed entity ID"));
    assert!(instruction.contains("at most 5 seconds"));
    assert!(instruction.contains("Never substitute owner follow"));
}

#[test]
fn entities_receipt_can_ground_dot_follow_without_owner_substitution() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"follow Dot",
        "advertised_ops":["mc.query","mc.follow","mc.stop"]}), &corr).unwrap();
    let req = h.models[0].id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({
        "reply":null,"action":{"skill":"query","args_json":"{\"what\":\"entities\"}"}}).to_string()}),&corr).unwrap();
    let query = h.actions.iter().find(|a|a.capability=="minecraft.act").unwrap();
    assert_eq!(query.args["op"].as_text(),Some("mc.query"));
    let id = query.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"ok","evidence":{"entities":[
            {"id":"h_dot","name":"[AI] Dot","pos":{"x":10,"y":77,"z":14}}]}}}).to_string()}),&corr).unwrap();
    let prompt = h.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(prompt.contains("h_dot") && prompt.contains("[AI] Dot"));
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"reply":null,
        "action":{"skill":"follow","args_json":"{\"entity\":\"h_dot\",\"dist\":2,\"seconds\":60}"}}).to_string()}),&corr).unwrap();
    let calls: Vec<_> = h.actions.iter().filter(|a|a.capability=="minecraft.act").collect();
    assert_eq!(calls.len(),2);
    assert_eq!(calls[1].args["op"].as_text(),Some("mc.follow"));
    let args: Value = serde_json::from_str(calls[1].args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(args,json!({"entity":"h_dot","dist":2,"seconds":5}));
    assert!(!h.actions.iter().any(|a|a.capability.starts_with("factory.")));
}
