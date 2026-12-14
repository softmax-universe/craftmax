//! Lossy prompt summaries must not erase completion/retry verifier facts.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn plan(h: &mut MemoryHost, corr: &str, decision: Value) {
    let req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        corr,
    )
    .unwrap();
}
fn act(h: &mut MemoryHost, corr: &str, x: i64, result: Value) {
    plan(
        h,
        corr,
        json!({"action":{"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()}}),
    );
    let action = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
}

#[test]
fn compacted_failure_blocks_completion_until_exact_action_is_retried() {
    for retry in [false, true] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"Fly a little dance."}),
            &corr,
        )
        .unwrap();
        act(&mut h, &corr, 0, json!({"status":"failed"}));
        for x in 1..5 {
            act(&mut h, &corr, x, json!({"status":"done"}));
        }
        if retry {
            act(&mut h, &corr, 0, json!({"status":"done"}));
        }
        plan(
            &mut h,
            &corr,
            json!({"reply":"Done.","action":null,"disposition":"done"}),
        );
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(
            report.args["status"].as_text(),
            Some(if retry { "answered" } else { "needs_help" })
        );
    }
}

#[test]
fn compacted_partial_or_truncated_area_never_becomes_complete() {
    for evidence in [
        json!({"skipped":[{"code":"not_in_claim"}]}),
        json!({"skipped":[]}),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build and dance.","advertised_ops":["mc.fill_area","mc.goto"]}),
            &corr,
        )
        .unwrap();
        plan(
            &mut h,
            &corr,
            json!({"action":{"skill":"fill_area","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"x2\":1,\"y2\":70,\"z2\":1,\"block\":\"minecraft:stone\"}"}}),
        );
        let action = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let outcome = if evidence["skipped"].as_array().unwrap().is_empty() {
            json!({"source":"adapter","truncated":true,"result":{"status":"done"}})
        } else {
            json!({"source":"adapter","result":{"status":"done","evidence":evidence}})
        };
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":outcome.to_string()}),
            &corr,
        )
        .unwrap();
        for x in 1..5 {
            act(&mut h, &corr, x, json!({"status":"done"}));
        }
        plan(
            &mut h,
            &corr,
            json!({"reply":"Done.","action":null,"disposition":"done"}),
        );
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(report.args["status"].as_text(), Some("needs_help"));
    }
}
