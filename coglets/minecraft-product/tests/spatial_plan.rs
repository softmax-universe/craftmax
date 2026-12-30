//! Offline compiler contracts, not world completion or live-model evidence.
use craftmax_minecraft_product::{Step, skill};
use serde_json::{Value, json};
use std::collections::BTreeSet;

fn step(name: &str, args: Value) -> Value {
    json!({"skill":name,"args_json":args,"part_id":"shell"})
}
fn compile(steps: Vec<Value>) -> Result<Vec<Value>, coglet_guest_rust::HostError> {
    let (_, wire) = skill(&Step { skill:"build_plan".into(), args_json:json!({"steps":steps}).to_string() })?;
    Ok(wire["params"]["steps"].as_array().unwrap().clone())
}
fn shell() -> Value {
    json!({"x":10,"y":64,"z":20,"width":5,"depth":6,"height":5,
        "wall":"minecraft:stone_bricks","floor":"minecraft:oak_planks","roof":"minecraft:glass"})
}
fn stairs(facing: &str, rise: i64) -> Value {
    json!({"x":10,"y":64,"z":20,"facing":facing,"rise":rise,"block":"minecraft:oak_stairs"})
}
#[test]
fn box_is_disjoint_complete_shell_and_retains_part_ids() {
    let ops = compile(vec![step("hollow_box",shell())]).unwrap();
    assert_eq!(ops.len(),6);
    let mut cells = BTreeSet::new();
    for op in &ops {
        assert_eq!(op["op"],"mc.fill_area");
        assert_eq!(op["part_id"],"shell");
        let a = &op["args"];
        for x in a["x"].as_i64().unwrap()..=a["x2"].as_i64().unwrap() {
            for y in a["y"].as_i64().unwrap()..=a["y2"].as_i64().unwrap() {
                for z in a["z"].as_i64().unwrap()..=a["z2"].as_i64().unwrap() {
                    assert!(cells.insert((x,y,z)),"overlapping layers");
                }
            }
        }
    }
    for x in 10..15 { for y in 64..69 { for z in 20..26 {
        assert_eq!(cells.contains(&(x,y,z)),x==10 || x==14 || y==64 || y==68 || z==20 || z==25);
    }}}
    assert_eq!(ops[0]["args"]["block"],"minecraft:oak_planks");
    assert_eq!(ops[5]["args"]["block"],"minecraft:glass");
}
#[test]
fn clear_respects_existing_floor_and_optional_roof() {
    for skip in [false,true] { for absent in [false,true] {
        let mut a = shell();
        a["clear_margin"] = json!(2);
        a["skip_floor"] = json!(skip);
        a["skip_roof"] = json!(true);
        if absent { a.as_object_mut().unwrap().remove("floor"); }
        let ops = compile(vec![step("hollow_box",a)]).unwrap();
        let floor = !skip && !absent;
        assert_eq!(ops.len(),if floor {6} else {5});
        assert_eq!(ops[0]["op"],"mc.clear_area");
        let c = &ops[0]["args"];
        assert_eq!(c["x"],8); assert_eq!(c["x2"],16);
        assert_eq!(c["z"],18); assert_eq!(c["z2"],27);
        assert_eq!(c["y"],if floor {64} else {65});
        assert_eq!(c["y2"],71);
        assert_eq!(c["floor_y"],if floor {63} else {64});
    }}
    let mut a = shell(); a.as_object_mut().unwrap().remove("roof");
    assert_eq!(compile(vec![step("hollow_box",a)]).unwrap().len(),5);
}
#[test]
fn openings_accept_reversed_bounds_and_enforce_volume() {
    let a = json!({"x":10,"y":66,"z":20,"x2":9,"y2":64,"z2":20});
    let ops = compile(vec![step("cut_opening",a.clone())]).unwrap();
    assert_eq!(ops[0]["op"],"mc.clear_area");
    assert_eq!(ops[0]["args"]["floor_y"],63);
    assert_eq!(ops[0]["args"]["include_crafted"],true);
    let mut a = a; a["x2"]=json!(265); a["y2"]=json!(66);
    assert!(compile(vec![step("cut_opening",a.clone())]).is_ok());
    a["x2"]=json!(266);
    assert!(compile(vec![step("cut_opening",a)]).is_err());
}
#[test]
fn stairs_clear_before_atomic_treads_in_all_directions() {
    for (facing,dx,dz) in [("north",0,-1),("south",0,1),("east",1,0),("west",-1,0)] {
        for rise in [1,2,12] {
            let ops = compile(vec![step("stairs",stairs(facing,rise))]).unwrap();
            assert_eq!(ops.len() as i64,2*rise+2);
            for i in -1..rise {
                let c = &ops[(i+1) as usize];
                assert_eq!(c["op"],"mc.clear_area");
                let a = &c["args"];
                let y = 64+i.max(0);
                assert_eq!(a["x"],10+dx*i); assert_eq!(a["z"],20+dz*i);
                assert_eq!(a["y"],y); assert_eq!(a["floor_y"],y-1);
                assert_eq!(a["y2"],y+if i==-1 || i==rise-1 {2} else {3});
                assert_eq!(a["include_crafted"],true);
            }
            // #1213: the exit landing beside the top tread keeps two blocks of standing room.
            let l = &ops[(rise+1) as usize];
            assert_eq!(l["op"],"mc.clear_area");
            let top = 64+rise-1;
            assert_eq!(l["args"],json!({"x":10+dx*rise,"y":top+1,"z":20+dz*rise,
                "x2":10+dx*rise,"y2":top+2,"z2":20+dz*rise,"floor_y":top,"include_crafted":true}));
            for i in 0..rise {
                let s = &ops[(rise+2+i) as usize];
                assert_eq!(s["op"],"mc.place");
                assert_eq!(s["args"],json!({"x":10+dx*i,"y":64+i,"z":20+dz*i,
                    "block":"minecraft:oak_stairs","state":format!("[facing={facing}]")}));
            }
            let mut a = stairs(facing,rise); a["clear_headroom"]=json!(false);
            assert_eq!(compile(vec![step("stairs",a)]).unwrap().len() as i64,rise);
        }
    }
}
#[test]
fn expansion_limit_is_inclusive_and_input_limit_unchanged() {
    let mut a = stairs("east",12); a["clear_headroom"]=json!(false);
    let mut steps = vec![step("stairs",stairs("east",12));19]; // 494
    steps.push(step("stairs",a)); // +12
    steps.extend(vec![step("place",json!({"x":0,"y":64,"z":0,"block":"minecraft:stone"}));6]);
    assert_eq!(compile(steps.clone()).unwrap().len(),512);
    steps.push(step("place",json!({"x":0,"y":64,"z":0,"block":"minecraft:stone"})));
    assert!(compile(steps).is_err());
    // Oversized input also fails the independent request-byte budget.
    let tiny = json!({"skill":"goto","args_json":{"x":0,"y":0,"z":0}});
    assert!(compile(vec![tiny;257]).is_err());
    assert!(compile(vec![]).is_err());
}
#[test]
fn malformed_materials_dimensions_and_fields_are_rejected() {
    for (key,value) in [("width",json!(2)),("depth",json!(33)),("height",json!(13)),
        ("wall",json!("minecraft:air")),("floor",json!("minecraft:cave_air")),
        ("roof",json!("minecraft:void_air")),("clear_margin",json!(3)),
        ("skip_floor",json!(1)),("skip_roof",Value::Null),("unexpected",json!(true))] {
        let mut a = shell(); a[key]=value;
        assert!(compile(vec![step("hollow_box",a)]).is_err(),"{key}");
    }
    for (key,value) in [("rise",json!(0)),("rise",json!(13)),("facing",json!("up")),
        ("block",json!("minecraft:stone")),("block",json!("minecraft:oak_stairs[facing=north]")),
        ("clear_headroom",json!("false"))] {
        let mut a = stairs("east",3); a[key]=value;
        assert!(compile(vec![step("stairs",a)]).is_err(),"{key}");
    }
}
#[test]
fn every_derived_coordinate_and_floor_is_bounded() {
    for (key,value) in [("x",30_000_000),("z",30_000_000),("y",2047)] {
        let mut a = shell(); a[key]=json!(value);
        assert!(compile(vec![step("hollow_box",a)]).is_err());
    }
    for (facing,key,value) in [("east","x",30_000_000),("west","x",-30_000_000),
        ("north","z",-30_000_000),("south","z",30_000_000),("east","y",2047),("east","y",-2048)] {
        let mut a = stairs(facing,2); a[key]=json!(value);
        assert!(compile(vec![step("stairs",a)]).is_err());
    }
    let mut a = shell(); a["x"]=json!(-30_000_000); a["clear_margin"]=json!(1);
    assert!(compile(vec![step("hollow_box",a)]).is_err());
    let a = json!({"x":0,"y":-2048,"z":0,"x2":0,"y2":-2048,"z2":0});
    assert!(compile(vec![step("cut_opening",a)]).is_err());
    let mut a = stairs("east",1); a["x"]=json!(30_000_000); a["y"]=json!(2047); a["clear_headroom"]=json!(false);
    assert!(compile(vec![step("stairs",a)]).is_ok());
}
#[test]
fn mixed_primitives_and_json_string_envelopes_still_compile() {
    let opening = json!({"x":10,"y":65,"z":20,"x2":10,"y2":66,"z2":20});
    let ops = compile(vec![step("hollow_box",shell()),step("cut_opening",json!(opening.to_string())),
        step("stairs",stairs("east",2)),step("place",json!({"x":11,"y":65,"z":21,"block":"minecraft:torch"}))]).unwrap();
    assert_eq!(ops.len(),14);
    assert_eq!(ops[6]["op"],"mc.clear_area");
    assert_eq!(ops[13]["op"],"mc.place");
}

#[test]
fn nested_build_plan_groups_flatten_and_validate_stairs() {
    let grouped = json!({
        "skill": "build_plan",
        "part_id": "main_shell",
        "args_json": {
            "steps": [
                {"skill": "hollow_box", "args_json": shell()},
                {"skill": "cut_opening", "part_id": "door", "args_json": {"x": 12, "y": 65, "z": 20, "x2": 12, "y2": 66, "z2": 20}}
            ]
        }
    });
    let ops = compile(vec![grouped]).unwrap();
    assert_eq!(ops.len(), 7);
    assert_eq!(ops[0]["part_id"], "main_shell");
    assert_eq!(ops[6]["part_id"], "door");

    let breaching = json!({
        "skill": "build_plan",
        "args_json": {
            "steps": [
                {"skill": "hollow_box", "args_json": {"x": 0, "y": 64, "z": 0, "width": 5, "depth": 5, "height": 6, "wall": "minecraft:stone_bricks"}},
                {"skill": "stairs", "args_json": {"x": 1, "y": 65, "z": 2, "facing": "east", "rise": 5, "block": "minecraft:oak_stairs"}}
            ]
        }
    });
    assert!(compile(vec![breaching]).is_err());

    let too_deep = json!({"skill": "build_plan", "args_json": {"steps": [
        {"skill": "build_plan", "args_json": {"steps": [
            {"skill": "build_plan", "args_json": {"steps": [step("hollow_box", shell())]}}
        ]}}
    ]}});
    assert!(compile(vec![too_deep]).is_err());
}
