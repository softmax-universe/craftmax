//! Factory recipes remain installed data, not arbitrary JS from memory metadata.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{USER, PLANNER};
use serde_json::{Value, json};

#[test]
fn installed_factory_recipe_is_discoverable_and_expands_to_adapter_primitives() {
    let mut h = MemoryHost::default();
    let corr = "4".repeat(32);
    let recipe = json!({"id":"learned_dance","description":"Two grounded waypoints","steps":[
        {"skill":"goto","args_json":"{\"x\":1,\"y\":64,\"z\":0}"},
        {"skill":"goto","args_json":"{\"x\":2,\"y\":64,\"z\":0}"}
    ]});
    h.event(USER,"factory.patch",json!({"recipe_json":recipe.to_string()}),&corr).unwrap();
    h.event(USER,"user.request",json!({"intent":"Dance","advertised_ops":["mc.goto"]}),&corr).unwrap();
    let prompt:Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert!(prompt.to_string().contains("learned_dance"));
    let req = h.models[0].id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"action":{"skill":"learned_dance","args_json":"{}"}}).to_string()}),&corr).unwrap();
    let act = h.actions.iter().find(|a|a.capability=="minecraft.act").unwrap();
    assert_eq!(act.args["op"].as_text().unwrap(),"mc.goto");
}

#[test]
fn factory_recipe_cannot_embed_unbounded_macro_or_program() {
    let mut h = MemoryHost::default();
    let recipe = json!({"id":"learned_unsafe","description":"No nested macros","steps":[
        {"skill":"run_skill","args_json":"{\"skill\":\"gather-wood\",\"params\":{}}"}
    ]});
    assert!(h.event(USER,"factory.patch",json!({"recipe_json":recipe.to_string()}),&"5".repeat(32)).is_err());
}
