//! Scripted Minecraft completion enforcement; not live world or model proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "66666666666666666666666666666666";
fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":decision.to_string()}),
        CORR,
    )
    .unwrap();
}
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap()
}
#[test]
fn actor_build_success_requires_actual_changes_and_infers_obligation() {
    for (evidence, expected) in [
        (json!({}), "needs_help"),
        (json!({"changed":[]}), "needs_help"),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}]}),
            "answered",
        ),
    ] {
        let mut h = MemoryHost::default();
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build here.","advertised_ops":["mc.place"]}),
            CORR,
        )
        .unwrap();
        plan(
            &mut h,
            json!({"construction_required":false,"action":{"skill":"build_plan","args_json":json!({"steps":[
            {"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}
        ]}).to_string()}}),
        );
        assert_eq!(state(&h)["active"]["construction_required"], true);
        let id = h
            .actions
            .iter()
            .rfind(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{
            "status":"done","evidence":evidence}}).to_string()}),
            CORR,
        )
        .unwrap();
        plan(
            &mut h,
            json!({"construction_required":false,"completion_requirements":[],"reply":"Done.","disposition":"done"}),
        );
        assert_eq!(
            h.actions
                .iter()
                .rfind(|a| a.capability == "product.report")
                .unwrap()
                .args["status"]
                .as_text(),
            Some(expected)
        );
    }
}
#[test]
fn obligation_persists_and_resets_with_task_lifecycle() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build here."}), CORR)
        .unwrap();
    plan(
        &mut h,
        json!({"construction_required":true,"reply":"Not finished.","disposition":"needs_help"}),
    );
    assert_eq!(state(&h)["settled"]["construction_required"], true);
    h.event(
        USER,
        "user.steer",
        json!({"text":"Also add a spout."}),
        CORR,
    )
    .unwrap();
    assert_eq!(state(&h)["active"]["construction_required"], true);
    plan(
        &mut h,
        json!({"construction_required":false,"completion_requirements":[],"reply":"Done.","disposition":"done"}),
    );
    assert_eq!(state(&h)["settled"]["construction_required"], true);
    h.event(
        USER,
        "user.steer",
        json!({"text":"Move here instead.","supersede":true}),
        CORR,
    )
    .unwrap();
    assert!(state(&h)["active"]["construction_required"].is_null());
    plan(
        &mut h,
        json!({"construction_required":false,"reply":"Waiting.","disposition":"needs_help"}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"What is nearby?"}),
        &"7".repeat(32),
    )
    .unwrap();
    assert!(state(&h)["active"]["construction_required"].is_null());
}

#[test]
fn confirmation_continuation_retains_obligation_without_model_error() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build here."}), CORR)
        .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        prompt["output"]["construction_required"]
            .as_str()
            .unwrap()
            .contains("independently of build_brief")
    );
    assert!(prompt["output_example"]["construction_required"].is_null());
    assert!(
        prompt["output_example_guidance"]
            .as_str()
            .unwrap()
            .contains("build request must classify true")
    );
    plan(
        &mut h,
        json!({"construction_required":true,"reply":"Need more work.","disposition":"needs_help"}),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Continue."}),
        &"7".repeat(32),
    )
    .unwrap();
    assert_eq!(state(&h)["active"]["construction_required"], true);
}
