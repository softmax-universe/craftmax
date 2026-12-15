//! Offline Brain/Actor protocol tests; not live-model or Paper proof.
use craftmax_minecraft_product::{BODY, USER, Step, skill};
use serde_json::{Value,json};
mod common;
use common::MemoryHost;

#[test]
fn one_slow_decision_assigns_whole_volume_and_completion_never_replans() {
    let mut h=MemoryHost::default(); let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Clear the whole site","advertised_ops":["mc.clear_area"]}),&corr).unwrap();
    let req=h.models[0].id.clone();
    let params=json!({"x":0,"y":1,"z":0,"x2":31,"y2":4,"z2":31,"floor_y":0});
    h.plan(&req,json!({"skill":"clear_area","args_json":params.to_string()}));
    let a=h.actions.iter().find(|a| a.capability=="actor.assign_program").unwrap();
    let wire:Value=serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire,json!({"program":"clear_area","params":params}));
    let id=a.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","completed":1024}}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.len(),1,"no mid-task or completion Slow call");
    assert!(!h.actions.iter().any(|a| a.capability=="minecraft.act"));
    let state:Value=serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_null());
}

#[test]
fn build_plan_validates_every_primitive_and_preserves_order() {
    let steps:Vec<_>=(0..20).map(|x|json!({"skill":"place","args_json":json!({"x":x,"y":1,"z":0,"block":"minecraft:stone"}).to_string()})).collect();
    let (op,args)=skill(&Step{skill:"build_plan".into(),args_json:json!({"steps":steps}).to_string()}).unwrap();
    assert_eq!(op,"actor.assign_program"); assert_eq!(args["params"]["steps"].as_array().unwrap().len(),20);
    assert_eq!(args["params"]["steps"][19]["args"]["x"],19);
    assert!(skill(&Step{skill:"build_plan".into(),args_json:json!({"steps":[{"skill":"stop","args_json":"{}"}]}).to_string()}).is_err());
}

#[test]
fn actor_refusal_returns_to_brain_instead_of_claiming_done() {
    let mut h=MemoryHost::default();let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),&corr).unwrap();
    let req=h.models[0].id.clone();h.plan(&req,json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}));
    let id=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"needs_help","code":"refused"}}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.len(),2);
}
#[test]
fn factory_recipe_is_one_continuous_actor_assignment() {
    let mut h = MemoryHost::default(); let corr = "1".repeat(32);
    let steps: Vec<_> = (0..20).map(|x| json!({"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()})).collect();
    h.event(USER,"factory.patch",json!({"recipe_json":json!({"id":"learned_dance","description":"Twenty grounded waypoints","steps":steps}).to_string()}),&corr).unwrap();
    h.event(USER,"user.request",json!({"intent":"Dance","advertised_ops":["mc.goto"]}),&corr).unwrap();
    let req=h.models[0].id.clone(); h.plan(&req,json!({"skill":"learned_dance","args_json":"{}"}));
    let a=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap();
    let wire:Value=serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire["program"],"learned_dance");
    assert_eq!(wire["params"]["steps"].as_array().unwrap().len(),20);
    assert_eq!(wire["params"]["steps"][19]["args"]["x"],19);
    assert!(!h.actions.iter().any(|a|a.capability=="minecraft.act"));
}

#[test]
fn clear_area_blocks_reject_duplicates_without_hashset() {
    let args = |blocks| json!({"x":0,"y":1,"z":0,"x2":1,"y2":1,"z2":1,"floor_y":0,"blocks":blocks}).to_string();
    let step = |blocks| Step{skill:"clear_area".into(),args_json:args(blocks)};
    assert!(skill(&step(json!(["minecraft:dirt","minecraft:stone"]))).is_ok());
    assert!(skill(&step(json!(["minecraft:dirt","minecraft:dirt"]))).is_err());
    let src = include_str!("../src/actor.rs");
    assert!(!src.contains("std::collections::HashSet"), "HashSet pulls WASI random_get into the product guest");
}
