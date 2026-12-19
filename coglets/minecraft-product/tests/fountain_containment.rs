//! #1175: one pedestal/strip is not a sealed basin. Offline dispatch checks, not live proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{USER, PLANNER};
use serde_json::{Value, json};
fn fill(x:i64,y:i64,z:i64,x2:i64,z2:i64,block:&str)->Value {
    json!({"skill":"fill_area","args_json":json!({"x":x,"y":y,"z":z,"x2":x2,"y2":y,"z2":z2,"block":block}).to_string()})
}
fn start()->MemoryHost {
    let mut h=MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Build a round stone-brick fountain here with a water basin, a central pedestal and a spout on top.",
        "play_profile":"creative-sandbox","advertised_ops":["mc.fill_area","mc.place","mc.query","mc.clear_area","mc.blueprint","mc.dig"],
        "owner_snapshot_json":json!({"looking_at":{"x":295,"y":76,"z":8,"face":"up","block":"minecraft:stone"}}).to_string()}),&"d".repeat(32)).unwrap();
    h
}
fn decide(h:&mut MemoryHost,steps:Value) {
    let id=h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"actions":steps}).to_string()}),&"d".repeat(32)).unwrap();
}
fn run(steps:Value)->MemoryHost {
    let mut h=start(); decide(&mut h,steps); h
}
fn basin()->Vec<Value> {
    vec![fill(295,77,8,301,14,"minecraft:stone_bricks"),
        fill(295,78,8,301,8,"minecraft:stone_bricks"),fill(295,78,14,301,14,"minecraft:stone_bricks"),
        fill(295,78,9,295,13,"minecraft:stone_bricks"),fill(301,78,9,301,13,"minecraft:stone_bricks")]
}
#[test]
fn pedestal_or_partial_rim_does_not_authorize_basin_or_spout_water() {
    for y in [78,80] { for rim in [fill(298,78,11,298,11,"minecraft:stone_bricks"),fill(295,78,8,301,8,"minecraft:stone_bricks")] {
        let h=run(json!([fill(295,77,8,301,14,"minecraft:stone_bricks"),rim,fill(298,y,11,298,11,"minecraft:water")]));
        assert!(!h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),"unsealed water dispatched at y={y}");
    }}
}
#[test]
fn complete_basin_allows_water_but_gap_or_missing_floor_does_not() {
    for missing in [None,Some(0),Some(1),Some(2),Some(3),Some(4)] {
        let mut steps=basin();
        if let Some(i)=missing { steps.remove(i); }
        steps.push(fill(298,78,11,298,11,"minecraft:water"));
        let h=run(json!(steps));
        assert_eq!(h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),missing.is_none(),"missing={missing:?}");
    }
}
#[test]
fn water_outside_a_complete_basin_is_not_authorized_by_it() {
    let mut steps=basin(); steps.push(fill(302,78,11,302,11,"minecraft:water"));
    assert!(!run(json!(steps)).actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")));
}
#[test]
fn compact_square_fountain_keeps_dispatching() {
    let h=run(json!([{"skill":"build_plan","args_json":json!({"fountain":{"x":298,"y":77,"z":11}}).to_string()}]));
    assert!(h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")), "{:?}", h.models.last().unwrap().input);
}
#[test]
fn later_water_uses_only_complete_receipts_and_observes_rim_removal() {
    use craftmax_minecraft_product::BODY;
    for result in [json!({"status":"done","code":"filled"}),
        json!({"status":"done","code":"filled","evidence":{"skipped":[{"reason":"blocked"}]}})] {
        for remove in [false,true] {
            let mut h=start();
            for step in basin() {
                decide(&mut h,json!([step]));
                let id=h.actions.iter().rfind(|a| a.capability=="minecraft.act").unwrap().id.clone();
                h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":result}).to_string()}),&"d".repeat(32)).unwrap();
            }
            let before=h.actions.len();
            let mut steps=vec![];
            if remove { steps.push(json!({"skill":"clear_area","args_json":json!({"x":295,"y":78,"z":10,"x2":295,"y2":78,"z2":10,"floor_y":76,"blocks":["minecraft:stone_bricks"]}).to_string()})); }
            steps.push(fill(298,78,11,298,11,"minecraft:water"));
            decide(&mut h,json!(steps));
            let dispatched=h.actions[before..].iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program"));
            assert_eq!(dispatched, !remove && result.get("evidence").is_none(),"{result} remove={remove}");
        }
    }
}
#[test]
fn occupied_basin_cannot_be_opened_after_water() {
    for nested in [false,true] {
        let mut steps=basin();
        steps.push(fill(298,78,11,298,11,"minecraft:water"));
        let dig=json!({"x":295,"y":78,"z":10,"expectedBlock":"minecraft:stone_bricks"});
        if nested {
            steps.push(json!({"skill":"build_plan","args_json":json!({"steps":[{"op":"mc.dig","args":dig}]}).to_string()}));
        } else { steps.push(json!({"skill":"dig","args_json":dig.to_string()})); }
        let h=run(json!(steps));
        assert!(!h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),"occupied rim removed, nested={nested}");
    }
}
#[test]
fn receipt_confirmed_water_protects_floor_and_rim_but_allows_repairs() {
    use craftmax_minecraft_product::BODY;
    for (skill,args,allowed) in [
        ("dig",json!({"x":295,"y":78,"z":10,"expectedBlock":"minecraft:stone_bricks"}),false),
        ("clear_area",json!({"x":298,"y":77,"z":11,"x2":298,"y2":77,"z2":11,"floor_y":76,"blocks":["minecraft:stone_bricks"]}),false),
        ("fill_area",json!({"x":295,"y":78,"z":10,"x2":295,"y2":78,"z2":10,"block":"minecraft:stone_bricks"}),true),
        ("dig",json!({"x":304,"y":78,"z":15,"expectedBlock":"minecraft:stone_bricks"}),true),
    ] {
        let mut h=start();
        let mut steps=basin(); steps.push(fill(298,78,11,298,11,"minecraft:water"));
        for step in steps {
            decide(&mut h,json!([step]));
            let id=h.actions.iter().rfind(|a| a.capability=="minecraft.act").unwrap().id.clone();
            h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"filled"}}).to_string()}),&"d".repeat(32)).unwrap();
        }
        let before=h.actions.len();
        decide(&mut h,json!([{"skill":skill,"args_json":args.to_string()}]));
        assert_eq!(h.actions[before..].iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),allowed,"{skill} {args}");
    }
}
#[test]
fn water_cannot_replace_rim_or_use_non_watertight_decoration_as_rim() {
    for block in ["minecraft:oak_fence","minecraft:stone_brick_stairs","minecraft:stone_brick_slab"] {
        let steps:Vec<_>=basin().into_iter().enumerate().map(|(i,mut s)| {
            if i>0 { s["args_json"]=json!(s["args_json"].as_str().unwrap().replace("minecraft:stone_bricks",block)); } s
        }).chain([fill(298,78,11,298,11,"minecraft:water")]).collect();
        assert!(!run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"));
    }
    let mut steps=basin(); steps.push(fill(295,78,10,295,10,"minecraft:water"));
    assert!(!run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"));
}
#[test]
fn dug_rim_block_is_not_containment_evidence() {
    let dig=json!({"skill":"dig","args_json":json!({"x":295,"y":78,"z":10,"expectedBlock":"minecraft:stone_bricks"}).to_string()});
    let mut steps=basin(); steps.push(dig); steps.push(fill(298,78,11,298,11,"minecraft:water"));
    assert!(!run(json!(steps)).actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")));
}
#[test]
fn spout_beside_rim_blueprint_overwrite_and_other_stone_materials() {
    // Elevated spout (y 80) in a column adjacent to the rim spills over the rim top.
    // #1217: elevated water also needs a two-course stone pedestal beneath it.
    let ped=|x:i64| vec![fill(x,78,11,x,11,"minecraft:stone_bricks"),fill(x,79,11,x,11,"minecraft:stone_bricks")];
    let mut steps=basin(); steps.extend(ped(296)); steps.push(fill(296,80,11,296,11,"minecraft:water"));
    assert!(!run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"), "spout beside rim");
    let mut steps=basin(); steps.extend(ped(298)); steps.push(fill(298,80,11,298,11,"minecraft:water"));
    assert!(run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"), "interior spout");
    // A blueprint over the rim withdraws containment evidence.
    let mut steps=basin();
    steps.push(json!({"skill":"blueprint","args_json":json!({"x":295,"y":78,"z":10,"size":{"x":1,"y":1,"z":1},"blocks":[]}).to_string()}));
    steps.push(fill(298,78,11,298,11,"minecraft:water"));
    assert!(!run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"), "blueprint over rim");
    for block in ["minecraft:granite","minecraft:andesite","minecraft:deepslate_bricks","minecraft:diorite"] {
        let mut steps:Vec<_>=basin().into_iter().map(|mut s| { s["args_json"]=json!(s["args_json"].as_str().unwrap().replace("minecraft:stone_bricks",block)); s }).collect();
        steps.push(fill(298,78,11,298,11,"minecraft:water"));
        assert!(run(json!(steps)).actions.iter().any(|a| a.capability=="minecraft.act"), "{block}");
    }
}
