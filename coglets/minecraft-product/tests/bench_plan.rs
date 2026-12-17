//! Product plan generation, not live-model or world-completion evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{Step, skill, USER};
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn args(width: i64, depth: i64, facing: &str) -> Value {
    json!({"bench":{"x":247,"y":77,"z":7,"width":width,"depth":depth,
        "facing":facing,"log":"minecraft:oak_log","planks":"minecraft:oak_planks"}})
}
fn plan(args: Value) -> Result<(&'static str, Value), coglet_guest_rust::HostError> {
    skill(&Step{skill:"build_plan".into(),args_json:args.to_string()})
}
#[test]
fn bench_generator_fills_rear_seat_below_back_in_every_orientation() {
    for (width,depth) in [(3,3),(4,2),(8,4)] {
        for (facing, rotate) in [
            ("north", (1,0,0,1)), ("east", (0,-1,1,0)),
            ("south", (-1,0,0,-1)), ("west", (0,1,-1,0)),
        ] {
            let (op, wire) = plan(args(width,depth,facing)).unwrap();
            assert_eq!(op,"actor.assign_program");
            assert_eq!(wire["program"],"build_plan");
            let mut cells = BTreeMap::new();
            let mut previous_y = 77;
            for step in wire["params"]["steps"].as_array().unwrap() {
                assert_eq!(step["op"],"mc.place");
                let a = &step["args"];
                let (x,y,z) = (a["x"].as_i64().unwrap(),a["y"].as_i64().unwrap(),a["z"].as_i64().unwrap());
                assert!(y >= previous_y,"support before seat before back"); previous_y=y;
                assert!(cells.insert((x,y,z),a["block"].as_str().unwrap()).is_none());
            }
            let at = |x,y,z| (247+rotate.0*x+rotate.1*z,y,7+rotate.2*x+rotate.3*z);
            assert_eq!(cells.len() as i64,4+width*depth+width);
            for x in [0,width-1] { for z in [0,depth-1] {
                assert_eq!(cells[&at(x,77,z)],"minecraft:oak_log");
            }}
            for x in 0..width { for z in 0..depth {
                assert_eq!(cells[&at(x,78,z)],"minecraft:oak_planks");
            }
                assert_eq!(cells[&at(x,79,depth-1)],"minecraft:oak_planks");
            }
        }
    }
}
#[test]
fn captured_917_layout_is_missing_exactly_the_generated_rear_seat_row() {
    let capture: Value = serde_json::from_str(include_str!("../../../bench-917-investigation.json")).unwrap();
    let observed: BTreeMap<_,_> = capture["scans"][1]["nonAir"].as_array().unwrap().iter().map(|c| {
        ((c["pos"]["x"].as_i64().unwrap(), c["pos"]["y"].as_i64().unwrap(), c["pos"]["z"].as_i64().unwrap()), c["block"].as_str().unwrap())
    }).collect();
    let (_, wire) = plan(args(3,3,"north")).unwrap();
    let mut missing = Vec::new();
    for s in wire["params"]["steps"].as_array().unwrap() {
        let a = &s["args"];
        let p = (a["x"].as_i64().unwrap(), a["y"].as_i64().unwrap(), a["z"].as_i64().unwrap());
        if let Some(block) = observed.get(&p) { assert_eq!(*block, a["block"].as_str().unwrap()); }
        else { missing.push(p); }
    }
    assert_eq!(observed.len(),13);
    assert_eq!(missing,vec![(247,78,9),(248,78,9),(249,78,9)]);
}
#[test]
fn invalid_bench_never_becomes_an_actor_assignment() {
    for patch in [json!({"width":1}),json!({"depth":1}),json!({"width":40}),
        json!({"y":2046}),json!({"x":30000000,"facing":"north"}),
        json!({"facing":"up"}),json!({"log":"minecraft:air"}),json!({"planks":"minecraft:water"}),json!({"extra":true})] {
        let mut a=args(3,3,"north"); a["bench"].as_object_mut().unwrap().extend(patch.as_object().unwrap().clone());
        assert!(plan(a).is_err(),"{patch}");
    }
    let mut mixed=args(3,3,"north"); mixed["steps"]=json!([]);
    assert!(plan(mixed).is_err());
}
#[test]
fn selected_bench_layout_dispatches_through_existing_actor_contract() {
    let mut h=MemoryHost::default(); let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Build a wooden bench here","advertised_ops":["mc.place"]}),&corr).unwrap();
    let req=h.models[0].id.clone();
    h.plan(&req,json!({"skill":"build_plan","args_json":args(3,3,"north").to_string()}));
    let action=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap();
    let wire:Value=serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire["params"]["steps"].as_array().unwrap().len(),16);
    assert_eq!(h.models.len(),1);
}
