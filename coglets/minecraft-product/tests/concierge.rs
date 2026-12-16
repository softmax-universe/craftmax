//! Authored policy completions test prompt contract and receipt-backed completion,
//! not live-model adherence or physical flight.
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn concierge_ack_context_suppresses_preamble_guidance_but_preserves_completion() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Jump up and down five times","concierge_reply":"Sure, five jumps!","advertised_ops":["mc.goto"]}),&corr).unwrap();
    let prompt: Value=serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"],true);
    assert_eq!(prompt["concierge_reply"],"Sure, five jumps!");
    let instruction=prompt["instruction"].as_str().unwrap();
    assert!(instruction.contains("do NOT repeat a preamble"));
    assert!(instruction.contains("receipt-confirmed completion, real questions or blockers"));
    for word in ["jump","hop","bounce","bob","spin","circle","orbit","dance"] {assert!(instruction.contains(word));}
    let actions:Vec<_>=(0..10).map(|i|json!({"skill":"goto","args_json":json!({"x":10,"y":if i%2==0 {72}else{70},"z":10,"r":1}).to_string()})).collect();
    let req=h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"reply":null,"actions":actions}).to_string()}),&corr).unwrap();
    for _ in 0..10 {
        assert!(!h.actions.iter().any(|a|a.capability=="face.say" || a.capability=="factory.request"));
        let a=h.actions.iter().rev().find(|a|a.capability=="minecraft.act").unwrap().clone();
        assert_eq!(a.args["op"].as_text(),Some("mc.goto"));
        h.event(BODY,"body.receipt",json!({"action_id":a.id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"done\"}}"}),&corr).unwrap();
    }
    let req=h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"Five jumps complete.\",\"disposition\":\"done\"}"}),&corr).unwrap();
    let replies:Vec<_>=h.actions.iter().filter(|a|a.capability=="face.say").collect();
    assert_eq!(replies.len(),1);
    assert_eq!(replies[0].args["text"].as_text(),Some("Five jumps complete."));
    h.event(USER,"user.request",json!({"intent":"Come here"}),&"2".repeat(32)).unwrap();
    let prompt:Value=serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_reply"],"On it now.","a new admission gets its own acknowledgement");
}

#[test]
fn resident_bounce_acknowledges_before_any_planner_completion() {
    let mut h = MemoryHost::default();
    let corr = "3".repeat(32);
    let payload = json!({"intent":"fly away and bounce 5 times","advertised_ops":["mc.goto"]});
    h.event(USER, "user.request", payload.clone(), &corr).unwrap();
    let replies: Vec<_> = h.actions.iter().filter(|a| a.capability == "face.say").collect();
    assert_eq!(replies.len(), 1, "admission must not wait for the slow model");
    assert_eq!(replies[0].args["text"].as_text(), Some("On it now."));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"), "ack is not world authority");
    assert_eq!(h.models.len(), 1, "planning still happens exactly once");
    assert_eq!(h.calls[0], coglet_guest_rust::Operation::Emit, "ack precedes even model submission");
    assert_eq!(h.calls[1], coglet_guest_rust::Operation::Llm);
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"], true);
    assert_eq!(prompt["concierge_reply"], "On it now.");
    assert_eq!(prompt["active_request"], "fly away and bounce 5 times");
    // Duplicate admission and subsequent observations cannot replay the ACK.
    let count = h.actions.len();
    h.event(USER, "user.request", payload, &corr).unwrap();
    assert_eq!(h.actions.len(), count);
    assert_eq!(h.models.len(), 1);
}
