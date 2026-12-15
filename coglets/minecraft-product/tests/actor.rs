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
#[test]
fn messy_voice_actor_contract_routes_one_assignment() {
    for (intent, name, args) in [
        ("pip clear 50 x 50 area, make a flat spot", "level_area", json!({"x":0,"y":60,"z":0,"x2":49,"y2":80,"z2":49,"floor_y":64})),
        ("clear a 20x20 area", "clear_area", json!({"x":0,"y":65,"z":0,"x2":19,"y2":80,"z2":19,"floor_y":64})),
        ("follow me", "follow_owner", json!({"dist":2})),
    ] {
        let mut h=MemoryHost::default(); let corr="1".repeat(32);
        h.event(USER,"user.request",json!({"intent":intent,"advertised_ops":["mc.clear_area","mc.fill_area","mc.follow"]}),&corr).unwrap();
        let prompt:Value=serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(prompt["active_request"],intent);
        assert!(prompt["instruction"].as_str().unwrap().contains("never 10-strip"));
        let catalog=prompt["catalog"]["skills"].as_array().unwrap();
        assert!(catalog.iter().any(|s|s["id"]==name&&s["op"]=="actor.assign_program"));
        // Authored model decision tests the live prompt/schema dispatch contract;
        // it is not evidence that a live model selected the correct program.
        let req=h.models[0].id.clone(); h.plan(&req,json!({"skill":name,"args_json":args.to_string()}));
        let a=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap();
        let wire:Value=serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
        assert_eq!(wire["program"],name); assert_eq!(wire["params"],args);
        assert_eq!(h.models.len(),1);
        assert!(!h.actions.iter().any(|a|a.capability=="minecraft.act"));
    }
}
#[test]
fn level_area_requires_both_primitives_and_valid_fill_bounds() {
    let args=json!({"x":0,"y":60,"z":0,"x2":19,"y2":80,"z2":19,"floor_y":64});
    for extra in [json!({"floor_y":90}),json!({"y":-2048}),json!({"fill_block":"minecraft:water"}),json!({"blocks":["minecraft:stone"]}),json!({"x2":30000000})] {
        let mut invalid=args.clone(); invalid.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        assert!(skill(&Step{skill:"level_area".into(),args_json:invalid.to_string()}).is_err());
    }
    let mut h=MemoryHost::default();let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"level this pad","advertised_ops":["mc.clear_area"]}),&corr).unwrap();
    let prompt:Value=serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert!(!prompt["catalog"]["skills"].as_array().unwrap().iter().any(|s|s["id"]=="level_area"));
    let req=h.models[0].id.clone();h.plan(&req,json!({"skill":"level_area","args_json":args.to_string()}));
    assert!(!h.actions.iter().any(|a|a.capability=="actor.assign_program"));
}
#[test]
fn level_admission_counts_drain_and_fill_before_effects() {
    let step = |z2| Step{skill:"level_area".into(),args_json:json!({"x":0,"y":1,"z":0,"x2":0,"y2":2,"z2":z2,"floor_y":2}).to_string()};
    assert!(skill(&step(50000)).is_err());
    assert!(skill(&step(25000)).is_err());
    assert!(skill(&step(24999)).is_ok());
    let mixed = |y2| Step{skill:"level_area".into(),args_json:json!({"x":1,"y":y2,"z":9999,"x2":0,"y2":1,"z2":0,"floor_y":2}).to_string()};
    assert!(skill(&mixed(6)).is_ok());
    assert!(skill(&mixed(7)).is_err());
}
#[test]
fn blueprint_dispatch_uses_actor_build_program() {
    let mut h=MemoryHost::default();let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"build a pillar","advertised_ops":["mc.blueprint"]}),&corr).unwrap();
    let req=h.models[0].id.clone();let args=json!({"x":0,"y":65,"z":0,"shape":"pillar","block":"minecraft:stone","size":{"x":1,"y":3,"z":1}});
    h.plan(&req,json!({"skill":"blueprint","args_json":args.to_string()}));
    let a=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap();
    let wire:Value=serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire,json!({"program":"build_plan","params":{"steps":[{"op":"mc.blueprint","args":args}]}}));
}
