//! #1163: compact tree geometry, scripted receipts; not live Fabric/model proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{skill, Step, BODY, PLANNER, USER};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn recipe(args: Value) -> Result<(&'static str, Value), coglet_guest_rust::HostError> {
    skill(&Step { skill: "build_plan".into(), args_json: args.to_string() })
}
#[test]
fn tree_recipe_never_overwrites_trunk_and_has_three_complete_narrowing_tiers() {
    let (op, wire) = recipe(json!({"tree":{"x":344,"y":77,"z":8}})).unwrap();
    assert_eq!(op, "actor.assign_program");
    let steps = wire["params"]["steps"].as_array().unwrap();
    assert_eq!(steps.len(), 14);
    assert_eq!(steps[0]["args"]["block"], "minecraft:spruce_log");
    assert_eq!(steps[1]["args"]["block"], "minecraft:glowstone");
    let mut cells = BTreeMap::new();
    for step in steps {
        assert_eq!(step["op"], "mc.fill_area");
        let a = &step["args"];
        for x in a["x"].as_i64().unwrap()..=a["x2"].as_i64().unwrap() {
            for y in a["y"].as_i64().unwrap()..=a["y2"].as_i64().unwrap() {
                for z in a["z"].as_i64().unwrap()..=a["z2"].as_i64().unwrap() {
                    assert!(cells.insert((x,y,z), a["block"].as_str().unwrap()).is_none(), "overlap at {x},{y},{z}");
                }
            }
        }
    }
    for y in 77..=80 { assert_eq!(cells[&(344,y,8)], "minecraft:spruce_log"); }
    assert_eq!(cells[&(344,81,8)], "minecraft:glowstone");
    for (y,r) in [(78,2),(79,2),(80,1)] {
        for dx in -r..=r { for dz in -r..=r {
            if (dx,dz) != (0,0) { assert_eq!(cells[&(344+dx,y,8+dz)], "minecraft:spruce_leaves"); }
        }}
        assert_eq!(cells.iter().filter(|((_,cy,_),b)| *cy==y && **b=="minecraft:spruce_leaves").count() as i64, (2*r+1)*(2*r+1)-1);
    }
}
#[test]
fn tree_recipe_rejects_unbounded_or_mixed_arguments() {
    for a in [json!({"x":344,"y":2044,"z":8}), json!({"x":30000000,"y":77,"z":8}),
        json!({"x":344,"y":77,"z":-30000000}), json!({"x":344,"y":77}),
        json!({"x":344,"y":77,"z":8,"radius":50})] {
        assert!(recipe(json!({"tree":a})).is_err());
    }
    assert!(recipe(json!({"tree":{"x":344,"y":77,"z":8},"steps":[]})).is_err());
    for x in [-29_999_998, 29_999_998] {
        assert!(recipe(json!({"tree":{"x":x,"y":2043,"z":x}})).is_ok());
    }
}
#[test]
fn compact_tree_dispatches_and_confirmed_geometry_passes_completion_gate() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree here.",
        "advertised_ops":["mc.fill_area"],
        "owner_snapshot_json":json!({"looking_at":{"x":344,"y":76,"z":8}}).to_string()}), &corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    h.plan(&id, json!({"skill":"build_plan","args_json":json!({"tree":{"x":344,"y":77,"z":8}}).to_string()}));
    let action = h.actions.iter().find(|a| a.capability=="actor.assign_program").expect("compact recipe dispatch");
    let id = action.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{
        "status":"done","evidence":{"changed":[{"pos":{"x":344,"y":77,"z":8}}]}}}).to_string()}),&corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"construction_required":true,"completion_requirements":[],
        "reply":"Done.","disposition":"done"}).to_string()}),&corr).unwrap();
    assert!(h.actions.iter().any(|a| a.capability=="product.report" && a.args["status"].as_text()==Some("answered")), "{}", String::from_utf8_lossy(&h.files["/data/minecraft-product.json"]));
}
