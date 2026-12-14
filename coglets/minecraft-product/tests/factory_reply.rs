//! Real product receipt -> real Node OwnerTextGate regression (no mocked filter).
use craftmax_minecraft_product::BODY;
use serde_json::json;
use std::process::Command;
mod common;
use common::MemoryHost;

#[test]
fn factory_receipt_speech_survives_real_owner_text_gate() {
    let ticket = "dd38d9be524d6070123456789abcdef0";
    for missing in [
        "perform a short in-world dance".to_string(),
        format!("perform dance {}", "a1B2".repeat(16)),
    ] {
        let mut h = MemoryHost::default();
        let req = h.request();
        let details = json!({"title":"Dance", "requested_capability":missing,
            "user_intent":"Do a little dance", "why_missing":"no dance skill", "target_coglet":"product"});
        h.plan(
            &req,
            json!({"skill":"request_capability","args_json":details.to_string()}),
        );
        let id = h
            .actions
            .iter()
            .find(|a| a.capability == "factory.request")
            .unwrap()
            .id
            .clone();
        assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":id,
            "outcome_json":json!({"source":"factory","result":{"status":"done","evidence":{
                "ticket_id":ticket,"requested_capability":missing}}}).to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        let speech = h
            .actions
            .iter()
            .find(|a| a.capability == "face.say")
            .unwrap()
            .args["text"]
            .as_text()
            .unwrap();
        assert_eq!(
            speech,
            "I don't know how to do that yet. I filed a Factory ticket to add it."
        );
        assert!(!speech.contains(ticket));
        let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../examples/flightdeck/test-support/check-factory-reply.mjs");
        let result = Command::new("node")
            .arg(script)
            .arg(speech)
            .output()
            .expect("Node gate regression must run");
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
    }
}
