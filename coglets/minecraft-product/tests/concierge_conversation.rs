//! Authored routes exercise protocol behavior, not live-model adherence.
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn activity_questions_can_be_answered_without_keyword_override() {
    for intent in [
        "what is a dance?",
        "how do I build a fountain?",
        "can pigs fly?",
        "my name is Bob",
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":intent,"fast_concierge":true}),
            &corr,
        )
        .unwrap();
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"answer","concierge_reply":"An informational answer."}).to_string()}), &corr).unwrap();
        assert_eq!(
            h.models.len(),
            1,
            "{intent}: do not override semantic routing"
        );
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "face.say")
                .count(),
            1
        );
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(state["active"].is_null());
    }
}
