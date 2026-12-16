//! Offline guest admission proof, not live-model latency or physical delivery.
use craftmax_minecraft_product::USER;
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn dance_ack_is_emitted_without_waiting_for_planner_and_is_not_replayed() {
    let mut h = MemoryHost::default();
    let corr = "a".repeat(32);
    let request = json!({"intent":"do a little dance","acknowledge":true});
    h.event(USER, "user.request", request.clone(), &corr).unwrap();
    // The provider has not responded: admission must already contain speech.
    let speech: Vec<_> = h.actions.iter().filter(|a| a.capability == "face.say").collect();
    assert_eq!(speech.len(), 1);
    assert_eq!(speech[0].args["text"].as_text(), Some("On it."));
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"], true);
    assert_eq!(prompt["concierge_reply"], "On it.");
    let before = (h.actions.len(), h.models.len());
    h.event(USER, "user.request", request, &corr).unwrap();
    assert_eq!((h.actions.len(), h.models.len()), before);
    assert!(h.event(USER, "user.request", json!({"intent":"come here"}), &"b".repeat(32)).is_err());
    assert_eq!((h.actions.len(), h.models.len()), before, "busy request cannot acknowledge");
}

#[test]
fn external_concierge_ack_is_not_duplicated() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"dance", "acknowledge":true,
        "concierge_reply":"Let’s dance."}), &"d".repeat(32)).unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_reply"], "Let’s dance.");
}

#[test]
fn invalid_request_cannot_acknowledge() {
    for intent in ["", "\u{0001}"] {
        let mut h = MemoryHost::default();
        assert!(h.event(USER, "user.request", json!({"intent":intent,"acknowledge":true}), &"c".repeat(32)).is_err());
        assert!(h.actions.is_empty());
        assert!(h.models.is_empty());
    }
}
