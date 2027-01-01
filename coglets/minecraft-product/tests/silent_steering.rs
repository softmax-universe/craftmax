//! Offline contract: a mid-job follow-up is never left without speech.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "11111111111111111111111111111111";

fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
fn spoken(h: &MemoryHost, from: usize) -> Vec<String> {
    h.actions[from..].iter().filter(|a| a.capability == "face.say")
        .filter_map(|a| a.args["text"].as_text().map(str::to_owned)).collect()
}
/// A dig is still in flight when the owner speaks again.
fn digging() -> MemoryHost {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(&req, json!({"skill":"dig","args_json":json!({"x":1,"y":64,"z":1}).to_string()}));
    assert_eq!(state(&h)["active"]["flight"]["op"], "mc.dig");
    h
}
fn steer(h: &mut MemoryHost, text: &str, mut payload: Value) -> Vec<String> {
    h.event(USER, "user.steer", json!({"text":text,"fast_concierge":true}), CORR).unwrap();
    payload["request_id"] = json!(h.models.last().unwrap().id);
    let from = h.actions.len();
    h.event(PLANNER, "model.result", payload, CORR).unwrap();
    spoken(h, from)
}
fn decision(kind: &str, reply: Value) -> Value {
    json!({"decision_json":json!({"steer_kind":kind,"concierge_reply":reply}).to_string()})
}

// behavior: product.spoken-steering
#[test]
fn silent_or_failed_classification_is_still_answered_without_interrupting() {
    for (text, result, expected) in [
        ("Why is it taking so long?", decision("question", Value::Null), "Still working on it."),
        ("Why is it taking so long?", decision("question", json!("Question:")), "Still working on it."),
        ("Make it a bit wider", decision("refine", Value::Null), "Got it."),
        ("Yes", decision("confirm", Value::Null), "Got it."),
        ("Toward the hill", decision("refine", json!("")), "Got it."),
        ("Toward the hill", json!({"decision_json":"not json"}), "Got it."),
        ("Toward the hill", json!({"error":"timeout"}), "Got it."),
    ] {
        let mut h = digging();
        let before = state(&h)["active"]["flight"].clone();
        assert_eq!(steer(&mut h, text, result.clone()), [expected], "{text}: {result}");
        assert_eq!(state(&h)["active"]["flight"], before, "{text}: {result}");
    }
}

#[test]
fn silent_replacement_is_acknowledged_and_retires_the_old_dig() {
    let mut h = digging();
    assert_eq!(steer(&mut h, "Dig over there instead", decision("replace", Value::Null)), ["On it."]);
    assert_eq!(state(&h)["active"]["flight"]["superseded"], true);
    assert_eq!(state(&h)["active"]["concierge_reply"], "On it.");
}

#[test]
fn spoken_classification_is_not_acknowledged_twice() {
    let mut h = digging();
    assert_eq!(steer(&mut h, "Make it wider", decision("refine", json!("Widening it."))), ["Widening it."]);
}
