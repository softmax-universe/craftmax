//! `build_plan.steps[]` accepts the canonical `{skill, args_json}` and the wire alias `{op, args}`.
use craftmax_minecraft_product::{Step, skill};
use serde_json::{Value, json};

fn plan(steps: Value) -> Result<(&'static str, Value), impl std::fmt::Debug> {
    skill(&Step {
        skill: "build_plan".into(),
        args_json: json!({"steps": steps}).to_string(),
    })
}
fn fill() -> Value {
    json!({"x":0,"y":65,"z":0,"x2":3,"y2":65,"z2":3,"block":"minecraft:stone"})
}
fn dig() -> Value {
    json!({"x":1,"y":64,"z":1})
}

#[test]
fn canonical_and_alias_forms_compile_identically() {
    let canonical = plan(json!([{"skill":"dig","args_json":dig()},{"skill":"fill_area","args_json":fill().to_string()}])).unwrap();
    let alias =
        plan(json!([{"op":"mc.dig","args":dig()},{"op":"mc.fill_area","args":fill().to_string()}]))
            .unwrap();
    assert_eq!(canonical, alias);
    let bare = plan(json!([{"op":"dig","args":dig()},{"op":"fill_area","args":fill()}])).unwrap();
    assert_eq!(canonical, bare);
}

#[test]
fn alias_accepts_object_and_string_args_and_part_id() {
    assert!(plan(json!([{"op":"mc.dig","args":dig()}])).is_ok());
    assert!(
        plan(json!([{"op":"mc.fill_area","args":fill().to_string(),"part_id":"floor"}])).is_ok()
    );
    assert!(plan(json!([{"skill":"dig","args_json":dig(),"part_id":"pit"}])).is_ok());
}

#[test]
fn malformed_or_unknown_field_steps_are_rejected() {
    for bad in [
        json!({"op":"mc.dig","args":dig(),"extra":1}),
        json!({"skill":"dig","args_json":dig(),"extra":1}),
        json!({"op":"mc.dig"}),
        json!({"skill":"dig"}),
        json!({"op":"mc.dig","args":5}),
        json!({"op":"mc.","args":dig()}),
        json!({"op":"mc.nope","args":dig()}),
        json!({"skill":"dig","args":dig()}),
        json!({"op":"mc.dig","args_json":dig()}),
        json!({"skill":"dig","args_json":dig(),"op":"mc.dig","args":dig()}),
    ] {
        assert!(plan(json!([bad.clone()])).is_err(), "must reject {bad}");
    }
}
