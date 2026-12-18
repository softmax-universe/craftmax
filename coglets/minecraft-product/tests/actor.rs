//! Offline Brain/Actor protocol tests; not live-model or Paper proof.
use craftmax_minecraft_product::{BODY, PLANNER, USER, WORLD, Step, skill};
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
#[test]
fn build_plan_admits_clear_area_and_large_fill_area_with_advertised_ops_gating() {
    let clear = json!({"x":-4,"y":65,"z":10,"x2":12,"y2":76,"z2":22,"floor_y":64});
    let slab = json!({"x":-3,"y":65,"z":11,"x2":11,"y2":65,"z2":21,"block":"minecraft:stone_bricks"});
    let steps = json!([
        {"skill":"clear_area","args_json":clear.to_string()},
        {"skill":"fill_area","args_json":slab.to_string()}
    ]);
    let (op, wire) = skill(&Step{skill:"build_plan".into(),args_json:json!({"steps":steps}).to_string()}).unwrap();
    assert_eq!(op, "actor.assign_program");
    assert_eq!(wire, json!({"program":"build_plan","params":{"steps":[
        {"op":"mc.clear_area","args":clear},
        {"op":"mc.fill_area","args":slab}
    ]}}));

    let mut h = MemoryHost::default(); let corr = "1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Build a farmhouse","advertised_ops":["mc.fill_area","mc.place"]}),&corr).unwrap();
    let req = h.models[0].id.clone();
    h.plan(&req, json!({"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}));
    assert!(!h.actions.iter().any(|a| a.capability == "actor.assign_program"));
    let prompt_err: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(prompt_err["plan_validation_errors"].to_string().contains("unadvertised"));

    // A 4097..=8192-byte build_plan surfaces the real schema error rather than a false byte-limit error.
    let invalid_steps: Vec<Value> = (0..64).map(|i| json!({"skill":"place","args_json":json!({"x":i,"y":65,"z":0,"block":"minecraft:stone"}).to_string()}))
        .chain(std::iter::once(json!({"skill":"stop","args_json":"{}"})))
        .collect();
    let invalid_payload = json!({"steps":invalid_steps}).to_string();
    assert!(invalid_payload.len() > 4096 && invalid_payload.len() <= 8192);
    let mut h2 = MemoryHost::default();
    h2.event(USER,"user.request",json!({"intent":"Build","advertised_ops":["mc.place","mc.stop"]}),&corr).unwrap();
    let req2 = h2.models[0].id.clone();
    h2.plan(&req2, json!({"skill":"build_plan","args_json":invalid_payload}));
    let prompt_err2: Value = serde_json::from_str(h2.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = prompt_err2["plan_validation_errors"][0]["reason"].as_str().unwrap().to_owned();
    assert!(!reason.contains("exceeds byte limit"), "{reason}");
}
#[test]
fn clear_area_rejects_floor_at_pointed_tree_log_height() {
    let mut h = MemoryHost::default(); let corr = "1".repeat(32);
    let snap = json!({"looking_at":{"block":"minecraft:birch_log","x":-32,"y":89,"z":24},"under_feet":{"block":"minecraft:grass_block","x":-31,"y":87,"z":27}});
    h.event(USER,"user.request",json!({"intent":"Clear this tree","advertised_ops":["mc.clear_area","mc.query"],"owner_snapshot_json":snap.to_string()}),&corr).unwrap();
    let req = h.models[0].id.clone();
    h.plan(&req, json!({"skill":"clear_area","args_json":"{\"x\":-34,\"y\":90,\"z\":22,\"x2\":-30,\"y2\":100,\"z2\":26,\"floor_y\":89}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "actor.assign_program"));
    let err: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(err["plan_validation_errors"].to_string().contains("clear_floor_excludes_target"));
    // Even with floor_y < ly, y > ly still excludes the stump and must be rejected.
    let req_bypass = h.models.last().unwrap().id.clone();
    h.plan(&req_bypass, json!({"skill":"clear_area","args_json":"{\"x\":-34,\"y\":90,\"z\":22,\"x2\":-30,\"y2\":100,\"z2\":26,\"floor_y\":87}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "actor.assign_program"));
    // Upper-story clear well above a ground-level log (ly=89, clearing 95..102) is allowed.
    let req2 = h.models.last().unwrap().id.clone();
    h.plan(&req2, json!({"skill":"clear_area","args_json":"{\"x\":-34,\"y\":88,\"z\":22,\"x2\":-30,\"y2\":100,\"z2\":26,\"floor_y\":87}"}));
    assert!(h.actions.iter().any(|a| a.capability == "actor.assign_program"));
}
#[test]
fn gaze_guard_allows_clear_area_float_coords_relative_that_and_explicit_coords() {
    // 1. Fractional start_pos near looking_at + clear_area at looking_at (even 0 completed_cells) allows done.
    let mut h = MemoryHost::default(); let corr = "1".repeat(32);
    let snap = json!({"looking_at":{"block":"minecraft:rose_bush","x":-15,"y":87,"z":4}});
    let obs = json!({"jsonrpc":"2.0","method":"mc.state","params":{"at":1,"body":"h_1","data":{"pos":{"x":-15.5,"y":88.25,"z":4.5}}}});
    h.event(WORLD, "world.observation", json!({"wire_json":obs.to_string()}), &corr).unwrap();
    h.event(USER,"user.request",json!({"intent":"Pick these flowers","advertised_ops":["mc.clear_area","mc.query"],"owner_snapshot_json":snap.to_string()}),&corr).unwrap();
    let req1 = h.models.last().unwrap().id.clone();
    h.plan(&req1, json!({"skill":"clear_area","args_json":"{\"x\":-18,\"y\":87,\"z\":1,\"x2\":-12,\"y2\":91,\"z2\":7,\"floor_y\":86}"}));
    let cid = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":cid,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"completed_cells":0}}}).to_string()}),&corr).unwrap();
    let req2 = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req2,"decision_json":json!({"action":null,"disposition":"done","reply":"No matching flowers in range"}).to_string()}),&corr).unwrap();
    assert_eq!(h.actions.iter().rfind(|a| a.capability == "product.report").unwrap().args["status"].as_text(), Some("done"));

    // 2. Relative "that has", question "What is in this chest?", and explicit coords are never blocked by gaze guard.
    for intent in ["Build a house that has a red roof", "What is in this chest?", "Build this house at 100 70 20"] {
        let mut h2 = MemoryHost::default();
        let obs2 = json!({"jsonrpc":"2.0","method":"mc.state","params":{"at":1,"body":"h_1","data":{"pos":{"x":-40,"y":88,"z":30}}}});
        h2.event(WORLD, "world.observation", json!({"wire_json":obs2.to_string()}), &corr).unwrap();
        h2.event(USER,"user.request",json!({"intent":intent,"advertised_ops":["mc.query","mc.dig"],"owner_snapshot_json":snap.to_string()}),&corr).unwrap();
        let r1 = h2.models.last().unwrap().id.clone();
        h2.plan(&r1, json!({"skill":"query","args_json":"{\"what\":\"nearest_blocks\"}"}));
        let qid = h2.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h2.event(BODY,"body.receipt",json!({"action_id":qid,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"nearest_blocks","blocks":[]}}}).to_string()}),&corr).unwrap();
        let r2 = h2.models.last().unwrap().id.clone();
        h2.event(PLANNER,"model.result",json!({"request_id":r2,"decision_json":json!({"action":null,"disposition":"done","reply":"Checked"}).to_string()}),&corr).unwrap();
        assert_eq!(h2.actions.iter().rfind(|a| a.capability == "product.report").unwrap().args["status"].as_text(), Some("answered"), "{intent}");
    }
}
#[test]
fn deictic_flower_request_requires_moving_to_distant_gaze_target_before_nearest_query_or_done() {
    let mut h = MemoryHost::default(); let corr = "1".repeat(32);
    let snap = json!({"looking_at":{"block":"minecraft:rose_bush","x":-15,"y":87,"z":4}});
    let obs = json!({"jsonrpc":"2.0","method":"mc.state","params":{"at":1,"body":"h_1","data":{"pos":{"x":-32,"y":92,"z":23}}}});
    h.event(WORLD, "world.observation", json!({"wire_json":obs.to_string()}), &corr).unwrap_or_default();
    h.event(USER,"user.request",json!({"intent":"Pick all these flowers.","advertised_ops":["mc.query","mc.goto","mc.dig"],"owner_snapshot_json":snap.to_string()}),&corr).unwrap();
    // Premature nearest_blocks while 25 blocks away from looking_at is rejected.
    let req1 = h.models.last().unwrap().id.clone();
    h.plan(&req1, json!({"skill":"query","args_json":"{\"what\":\"nearest_blocks\"}"}));
    let err: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(err["plan_validation_errors"].to_string().contains("gaze_target_beyond_range"));

    // Move to looking_at first, then claim done without querying/acting there -> also rejected.
    let req2 = h.models.last().unwrap().id.clone();
    h.plan(&req2, json!({"skill":"goto","args_json":"{\"x\":-15,\"y\":87,\"z\":4,\"r\":2}"}));
    let aid = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":aid,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"arrived","evidence":{"pos":{"x":-15,"y":88,"z":4}}}}).to_string()}),&corr).unwrap();
    let req3 = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req3,"decision_json":json!({"action":null,"disposition":"done","reply":"Done"}).to_string()}),&corr).unwrap();
    let err2: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(err2["plan_validation_errors"].to_string().contains("gaze_target_untouched"));

    // Querying nearest_blocks AT looking_at succeeds and unlocks digging/done.
    let req4 = h.models.last().unwrap().id.clone();
    h.plan(&req4, json!({"skill":"query","args_json":"{\"what\":\"nearest_blocks\"}"}));
    let qid = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":qid,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"nearest_blocks","blocks":[]}}}).to_string()}),&corr).unwrap();
    let req5 = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req5,"decision_json":json!({"action":null,"disposition":"done","reply":"None left"}).to_string()}),&corr).unwrap();
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("answered"));
}
