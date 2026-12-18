//! #1009: geometry regression, not live Fabric fluid/model-completion evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{skill, Step, USER};
use serde_json::{json, Value};
use std::collections::BTreeMap;

type Cells = BTreeMap<(i64,i64,i64), String>;
fn plan(args: Value) -> Result<(&'static str,Value),coglet_guest_rust::HostError> {
    skill(&Step {skill:"build_plan".into(),args_json:args.to_string()})
}
fn apply(cells: &mut Cells, a: &Value) {
    for x in a["x"].as_i64().unwrap()..=a["x2"].as_i64().unwrap() {
        for y in a["y"].as_i64().unwrap()..=a["y2"].as_i64().unwrap() {
            for z in a["z"].as_i64().unwrap()..=a["z2"].as_i64().unwrap() {
                assert!(cells.insert((x,y,z),a["block"].as_str().unwrap().into()).is_none(),"overlapping fill");
            }
        }
    }
}
fn sealed(cells: &Cells, x: i64, y: i64, z: i64) -> bool {
    let stone = |p| cells.get(&p).is_some_and(|b| b=="minecraft:stone_bricks");
    (-3..=3).all(|dx| (-3..=3).all(|dz| stone((x+dx,y,z+dz)) &&
        ((dx!= -3 && dx!=3 && dz!= -3 && dz!=3) || stone((x+dx,y+1,z+dz)))))
}
#[test]
fn generated_fountain_has_sealed_floor_closed_raised_rim_before_any_water() {
    let (op, wire) = plan(json!({"fountain":{"x":299,"y":77,"z":11}})).unwrap();
    assert_eq!(op,"actor.assign_program");
    let mut cells=Cells::new(); let mut wet=false;
    for step in wire["params"]["steps"].as_array().unwrap() {
        assert_eq!(step["op"],"mc.fill_area");
        let a=&step["args"]; let water=a["block"]=="minecraft:water";
        if water { assert!(sealed(&cells,299,77,11)); wet=true; }
        else { assert!(!wet,"all stone must precede water"); }
        apply(&mut cells,a);
    }
    assert!(wet);
    assert_eq!(cells.values().filter(|b| *b=="minecraft:stone_bricks").count(),75);
    assert_eq!(cells.values().filter(|b| *b=="minecraft:water").count(),25);
    for dx in -2..=2 { for dz in -2..=2 {
        assert_eq!(cells[&(299+dx,78,11+dz)],if dx==0 && dz==0 {"minecraft:stone_bricks"} else {"minecraft:water"});
    }}
    assert_eq!(cells[&(299,79,11)],"minecraft:stone_bricks");
    assert_eq!(cells[&(299,80,11)],"minecraft:water");
    // Entire recipe is strictly inside the supplied failing run's rubric bounds.
    assert!(cells.keys().all(|&(x,y,z)| x>292 && x<307 && y>=77 && y<88 && z>4 && z<19));
}
#[test]
fn captured_two_solid_platforms_do_not_prove_water_containment() {
    // EC2 v165: two 49-cell stone fills and a pedestal, 99 stones total.
    let mut cells=Cells::new();
    for y in [77,78] { apply(&mut cells,&json!({"x":296,"y":y,"z":8,"x2":302,"y2":y,"z2":14,"block":"minecraft:stone_bricks"})); }
    cells.insert((299,79,11),"minecraft:stone_bricks".into());
    assert_eq!(cells.len(),99);
    // The lowest water level is 79: there is no raised perimeter at that level.
    assert!(!sealed(&cells,299,78,11));
}
#[test]
fn recipe_guidance_preserves_requested_shape() {
    let guidance = include_str!("../src/architecture.rs");
    assert!(guidance.contains("For a square fountain (or when shape is unspecified)"));
    assert!(guidance.contains("round or otherwise incompatible requests require custom geometry"));
    let catalog = include_str!("../catalog.json");
    assert!(catalog.contains("sealed square 7x7"));
    assert!(catalog.contains("round or incompatible requests require custom geometry"));
}
#[test]
fn invalid_or_mixed_fountain_recipe_is_rejected() {
    for a in [json!({"x":299,"y":2046,"z":11}),json!({"x":30000000,"y":77,"z":11}),
        json!({"x":299,"y":77,"z":11,"hollow":true}),json!({"x":299,"z":11})] {
        assert!(plan(json!({"fountain":a})).is_err());
    }
    assert!(plan(json!({"fountain":{"x":299,"y":77,"z":11},"steps":[]})).is_err());
}
#[test]
fn compact_fountain_dispatches_with_grounded_window_and_existing_actor_contract() {
    let mut h=MemoryHost::default(); let corr="1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Build a stone fountain here",
        "advertised_ops":["mc.fill_area"],"owner_snapshot_json":json!({"looking_at":{"x":295,"y":76,"z":7}}).to_string()}),&corr).unwrap();
    let req=h.models[0].id.clone();
    h.plan(&req,json!({"skill":"build_plan","args_json":json!({"fountain":{"x":299,"y":77,"z":11}}).to_string()}));
    let action=h.actions.iter().find(|a|a.capability=="actor.assign_program").unwrap();
    let wire:Value=serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire["params"]["steps"].as_array().unwrap().len(),12);
}
