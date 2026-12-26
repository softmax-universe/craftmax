//! Offline planner/receipt contract tests, not live build or independent verifier acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
fn state(host: &MemoryHost) -> Value {
    serde_json::from_slice(&host.files["/data/minecraft-product.json"]).unwrap()
}
fn prompt(host: &MemoryHost) -> Value {
    serde_json::from_str(
        host.models.last().unwrap().input["prompt"]
            .as_text()
            .unwrap(),
    )
    .unwrap()
}
fn plan(host: &mut MemoryHost, decision: Value) {
    let request = host.models.last().unwrap().id.clone();
    host.event(
        PLANNER,
        "model.result",
        json!({"request_id":request,"decision_json":decision.to_string()}),
        CORR,
    )
    .unwrap();
}
fn begin() -> MemoryHost {
    let mut host = MemoryHost::default();
    host.event(USER, "user.request", json!({"intent":"Make an entrance; omit sleeping furniture.","advertised_ops":["mc.place"]}), CORR).unwrap();
    host
}
fn entrance() -> Value {
    json!({"name":"entrance","any_of":["minecraft:spruce_door"]})
}
fn action() -> Value {
    json!({"action":{"skill":"place","args_json":"{\"x\":1,\"y\":70,\"z\":0,\"block\":\"minecraft:spruce_door\"}"},
        "construction_required":true,"completion_requirements":[entrance()]})
}
fn done() -> Value {
    json!({"reply":"Done.","disposition":"done"})
}
fn receipt(host: &mut MemoryHost, evidence: Value) {
    let action = host
        .actions
        .iter()
        .rfind(|action| action.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    host.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","evidence":evidence}}).to_string()}),
        CORR,
    )
    .unwrap();
}
fn status(host: &MemoryHost) -> &str {
    host.actions
        .iter()
        .rfind(|action| action.capability == "product.report")
        .unwrap()
        .args["status"]
        .as_text()
        .unwrap()
}

#[test]
fn semantic_requirements_come_from_planner_not_keywords_or_argument_strings() {
    for (evidence, expected) in [
        (
            json!({"changed":[{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:spruce_door"}]}),
            "answered",
        ),
        (
            json!({"changed":[{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:spruce_trapdoor"}]}),
            "needs_help",
        ),
        (
            json!({"changed":[],"note":"minecraft:spruce_door"}),
            "needs_help",
        ),
        (
            json!({"changed":[{"pos":{"x":1,"y":70,"z":0}}]}),
            "needs_help",
        ),
    ] {
        let mut host = begin();
        plan(&mut host, action());
        receipt(&mut host, evidence);
        for _ in 0..3 {
            plan(&mut host, done());
        }
        assert_eq!(status(&host), expected);
    }
}

#[test]
fn missing_declaration_is_unknown_and_cannot_complete_construction() {
    let mut host = begin();
    let mut decision = action();
    decision
        .as_object_mut()
        .unwrap()
        .remove("completion_requirements");
    plan(&mut host, decision);
    receipt(
        &mut host,
        json!({"changed":[{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:spruce_door"}]}),
    );
    for _ in 0..3 {
        plan(&mut host, done());
    }
    assert_eq!(status(&host), "needs_help");
    assert!(
        prompt(&host)["plan_validation_errors"]
            .to_string()
            .contains("declaration")
    );
}

#[test]
fn requirements_cannot_be_erased_or_redefined_by_later_decisions() {
    let mut host = begin();
    plan(&mut host, action());
    receipt(&mut host, json!({"changed":[]}));
    let mut claim = done();
    claim["completion_requirements"] = json!([]);
    plan(&mut host, claim);
    assert_eq!(
        state(&host)["active"]["completion_requirements"],
        json!([entrance()])
    );
    plan(
        &mut host,
        json!({"completion_requirements":[{"name":"entrance","any_of":["minecraft:stone"]}],"disposition":"done"}),
    );
    assert!(
        prompt(&host)["plan_validation_errors"]
            .to_string()
            .contains("cannot be weakened")
    );
    assert_eq!(
        state(&host)["active"]["completion_requirements"],
        json!([entrance()])
    );
}

#[test]
fn malformed_or_oversized_requirements_dispatch_nothing() {
    for requirements in [
        json!([{"name":"","any_of":["minecraft:stone"]}]),
        json!([{"name":"entrance","any_of":[]}]),
        json!([{"name":"entrance","any_of":["_door"]}]),
        json!([{"name":"entrance","any_of":["minecraft:air"]}]),
        json!([{"name":"entrance","any_of":vec!["minecraft:stone"; 17]}]),
        json!(
            (0..33)
                .map(
                    |index| json!({"name":format!("feature-{index}"),"any_of":["minecraft:stone"]})
                )
                .collect::<Vec<_>>()
        ),
    ] {
        let mut host = begin();
        let mut decision = action();
        decision["completion_requirements"] = requirements;
        plan(&mut host, decision);
        assert!(
            !host
                .actions
                .iter()
                .any(|action| action.capability == "minecraft.act")
        );
        assert!(
            prompt(&host)["plan_validation_errors"]
                .to_string()
                .contains("completion_requirements")
        );
    }
}

#[test]
fn additive_steering_retains_requirements_and_replacement_resets_them() {
    let mut host = begin();
    plan(
        &mut host,
        json!({"construction_required":true,"completion_requirements":[entrance()],"disposition":"needs_help"}),
    );
    host.event(
        USER,
        "user.steer",
        json!({"text":"Also add a window."}),
        CORR,
    )
    .unwrap();
    plan(
        &mut host,
        json!({"completion_requirements":[{"name":"window","any_of":["minecraft:glass_pane"]}],"disposition":"needs_help"}),
    );
    assert_eq!(
        state(&host)["settled"]["completion_requirements"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    host.event(
        USER,
        "user.steer",
        json!({"text":"Move here instead.","supersede":true}),
        CORR,
    )
    .unwrap();
    assert!(state(&host)["active"]["completion_requirements"].is_null());
    plan(
        &mut host,
        json!({"construction_required":false,"disposition":"needs_help"}),
    );
    host.event(
        USER,
        "user.request",
        json!({"intent":"What time is it?"}),
        &"c".repeat(32),
    )
    .unwrap();
    assert!(state(&host)["active"]["completion_requirements"].is_null());
}
