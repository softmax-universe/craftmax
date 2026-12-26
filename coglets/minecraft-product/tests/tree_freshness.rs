//! #967: real planner prompt/receipt continuation, not live inference or world proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}

/// #1010: independent verification refused "build must be fresh construction" after the planner
/// claimed done on a Stop/Query-only prefix. Such a claim must continue planning, not settle.
#[test]
fn tree_done_claim_after_stop_and_query_only_continues_planning() {
    let mut h = MemoryHost::default();
    let corr = "9".repeat(32);
    h.event(USER, "user.request", json!({
        "intent":"Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.",
        "play_profile":"creative-sandbox"
    }), &corr).unwrap();
    for (skill, args, code) in [
        ("stop", "{}", "stopped"),
        ("query", "{\"what\":\"ground\"}", "queried"),
    ] {
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({
            "construction_required":true,"completion_requirements":[],"action":{"skill":skill,"args_json":args}}).to_string()}), &corr).unwrap();
        let id = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":code}}).to_string()}), &corr).unwrap();
    }
    let reports = |h: &MemoryHost| {
        h.actions
            .iter()
            .filter(|a| a.capability == "product.report")
            .count()
    };
    let before = (h.models.len(), reports(&h));
    let done = json!({"reply":"The tree is already there.","action":null,"disposition":"done","construction_required":true,"completion_requirements":[]});
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":done.to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(
        h.models.len(),
        before.0 + 1,
        "a no-construction done claim must re-plan"
    );
    let p = prompt(&h);
    assert!(
        p["plan_validation_errors"]
            .to_string()
            .contains("construction_missing"),
        "{}",
        p["plan_validation_errors"]
    );
    assert!(
        !h.actions.iter().any(|a| a.capability == "face.say"
            && a.args["text"].as_text() == Some("The tree is already there.")),
        "a bounced completion claim must not be spoken to the owner"
    );
    // The planner now builds; the placement dispatches.
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({
        "action":{"skill":"place","args_json":"{\"x\":344,\"y\":77,\"z\":8,\"block\":\"minecraft:spruce_log\"}"}}).to_string()}), &corr).unwrap();
    assert_eq!(
        h.actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .args["op"]
            .as_text(),
        Some("mc.place")
    );
    // Persistent refusal is bounded: after the nudges, the claim settles as needs_help.
    for _ in 0..3 {
        let id = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":"placed","evidence":{"changed":[]}}}).to_string()}), &corr).unwrap();
        let id = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":id,"decision_json":done.to_string()}),
            &corr,
        )
        .unwrap();
        if h.actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .is_some_and(|a| a.args["status"].as_text() != Some("planning"))
        {
            break;
        }
    }
    let last = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "product.report")
        .unwrap();
    assert!(
        matches!(
            last.args["status"].as_text(),
            Some("needs_help" | "refused")
        ),
        "unbuilt claim must never settle answered"
    );
    assert!(reports(&h) > before.1);
}
