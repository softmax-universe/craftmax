//! Prompt contract regression from the train trace: action is an object, but
//! args_json is an encoded object string. Offline proof, not live latency proof.
use craftmax_minecraft_product::{Decision, PLANNER, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn planner_example_is_a_dispatchable_decision_without_format_retries() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"follow Dot",
        "advertised_ops":["mc.query","mc.follow","mc.stop"]}),
        &corr,
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let example = prompt["output_example"].clone();
    let decision: Decision = serde_json::from_value(example.clone())
        .expect("the literal model example must deserialize as the strict Decision");
    assert!(
        serde_json::from_value::<Decision>(json!({"action":example["action"].to_string()}))
            .is_err(),
        "the string-valued action seen in the live trace must remain invalid"
    );
    let mut malformed = example.clone();
    malformed["action"]["args_json"] = json!(["entities"]);
    assert!(
        serde_json::from_value::<Decision>(malformed).is_err(),
        "non-object/non-string args must stay invalid"
    );
    let step = decision
        .action
        .expect("example must demonstrate a single action object");
    assert_eq!(step.skill, "query");
    assert_eq!(
        serde_json::from_str::<Value>(&step.args_json).unwrap(),
        json!({"what":"entities"})
    );
    let id = h.models[0].id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,
        "decision_json":example.to_string()}),
        &corr,
    )
    .unwrap();
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap();
    assert_eq!(action.args["op"].as_text(), Some("mc.query"));
    assert_eq!(
        h.models.len(),
        1,
        "a valid copied example needs no format-repair model call"
    );
}

#[test]
fn build_brief_accepts_string_null_and_echoed_inline_object() {
    let base = |b: Value| {
        serde_json::from_value::<Decision>(json!({"thought":null,"reply":null,"build_brief":b}))
    };
    assert_eq!(
        base(json!("a cozy fireplace"))
            .unwrap()
            .build_brief
            .as_deref(),
        Some("a cozy fireplace")
    );
    assert_eq!(base(Value::Null).unwrap().build_brief, None);
    let echoed = json!({"kind":"inline_build_brief","advisory":true,"summary":"stone hearth"});
    assert_eq!(
        base(echoed).unwrap().build_brief.as_deref(),
        Some("stone hearth")
    );
    let absent: Decision = serde_json::from_value(json!({"thought":null,"reply":null})).unwrap();
    assert_eq!(absent.build_brief, None);
}

#[test]
fn build_brief_rejects_malformed_objects_with_field_named_error() {
    for bad in [
        json!({"kind":"inline_build_brief"}),
        json!({"summary":7}),
        json!({"summary":null}),
        json!(7),
        json!([1]),
    ] {
        let err = serde_json::from_value::<Decision>(
            json!({"thought":null,"reply":null,"build_brief":bad}),
        )
        .expect_err("malformed build_brief must be rejected")
        .to_string();
        assert!(
            err.contains("build_brief"),
            "error must name build_brief: {err}"
        );
    }
}

#[test]
fn step_args_json_accepts_object_or_legacy_string() {
    let object: Decision =
        serde_json::from_value(json!({"action":{"skill":"query","args_json":{"what":"entities"}}}))
            .unwrap();
    let legacy: Decision = serde_json::from_value(
        json!({"action":{"skill":"query","args_json":r#"{"what":"entities"}"#}}),
    )
    .unwrap();
    let (o, l) = (object.action.unwrap(), legacy.action.unwrap());
    assert_eq!(
        serde_json::from_str::<Value>(&o.args_json).unwrap(),
        json!({"what":"entities"})
    );
    assert_eq!(
        serde_json::from_str::<Value>(&l.args_json).unwrap(),
        json!({"what":"entities"})
    );
    // Strings are preserved verbatim, objects are re-serialized.
    let raw = r#"{ "what": "entities" }"#;
    let kept: Decision =
        serde_json::from_value(json!({"action":{"skill":"query","args_json":raw}})).unwrap();
    assert_eq!(kept.action.unwrap().args_json, raw);
}

#[test]
fn step_args_json_object_carries_nested_build_plan_steps() {
    let place = r#"{"x":0,"y":65,"z":0,"block":"minecraft:stone"}"#;
    let args = json!({"steps":[
        {"skill":"fill_area","args_json":{"x":0,"y":64,"z":0,"x2":3,"y2":64,"z2":3,"block":"minecraft:stone"},"part_id":"floor"},
        {"skill":"place","args_json":place,"part_id":"floor"}]});
    let d: Decision =
        serde_json::from_value(json!({"actions":[{"skill":"build_plan","args_json":args}]}))
            .unwrap();
    let step = &d.actions.unwrap()[0];
    assert_eq!(step.skill, "build_plan");
    assert_eq!(
        serde_json::from_str::<Value>(&step.args_json).unwrap(),
        args
    );
    // The same Decision as raw model text (no double-escaping) parses too.
    let raw = json!({"action":{"skill":"build_plan","args_json":args}}).to_string();
    assert!(serde_json::from_str::<Decision>(&raw).is_ok());
}

#[test]
fn step_args_json_rejects_non_object_non_string() {
    for bad in [json!(null), json!(7), json!(true), json!(["x"]), json!(1.5)] {
        let err = serde_json::from_value::<Decision>(
            json!({"action":{"skill":"query","args_json":bad.clone()}}),
        )
        .expect_err(&format!("{bad} must be rejected"))
        .to_string();
        assert!(err.contains("args_json"), "{err}");
    }
    assert!(serde_json::from_value::<Decision>(json!({"action":{"skill":"query"}})).is_err());
}
