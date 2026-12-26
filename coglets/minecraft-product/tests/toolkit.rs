//! Offline contracts for the Wave 2 composable toolkit, not live-world evidence.
use craftmax_minecraft_product::{Step, skill, skill_with_memory};
use serde_json::{Value, json};
use std::collections::BTreeSet;

fn plan_with(steps: Vec<Value>, builds: &[Value]) -> Result<Value, coglet_guest_rust::HostError> {
    let step = Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":steps}).to_string(),
    };
    skill_with_memory(&step, builds).map(|(_, wire)| wire)
}
fn compile(skill_name: &str, args: Value) -> Result<Vec<Value>, coglet_guest_rust::HostError> {
    compile_with(skill_name, args, &[])
}
fn compile_with(
    skill_name: &str,
    args: Value,
    builds: &[Value],
) -> Result<Vec<Value>, coglet_guest_rust::HostError> {
    let wire = plan_with(vec![json!({"skill":skill_name,"args_json":args})], builds)?;
    Ok(wire["params"]["steps"].as_array().unwrap().clone())
}
fn cells(ops: &[Value], op: &str) -> BTreeSet<(i64, i64, i64)> {
    let mut out = BTreeSet::new();
    for o in ops.iter().filter(|o| o["op"] == op) {
        let a = &o["args"];
        let g = |k: &str| a[k].as_i64().unwrap();
        if op == "mc.place" {
            out.insert((g("x"), g("y"), g("z")));
            continue;
        }
        for x in g("x").min(g("x2"))..=g("x").max(g("x2")) {
            for y in g("y").min(g("y2"))..=g("y").max(g("y2")) {
                for z in g("z").min(g("z2"))..=g("z").max(g("z2")) {
                    out.insert((x, y, z));
                }
            }
        }
    }
    out
}
fn house() -> Value {
    json!({"name":"house","correlation":"c","bounds":{"min":{"x":10,"y":64,"z":20},"max":{"x":16,"y":69,"z":28}}})
}

#[test]
fn path_clears_then_fills_replace_natural() {
    let ops = compile(
        "path",
        json!({"points":[{"x":0,"y":64,"z":0},{"x":6,"y":64,"z":0},{"x":6,"y":64,"z":5}],
        "width":3,"block":"minecraft:gravel","clear_above":2}),
    )
    .unwrap();
    assert_eq!(ops.len(), 4);
    assert_eq!(ops[0]["op"], "mc.clear_area");
    assert_eq!(ops[1]["op"], "mc.fill_area");
    assert_eq!(ops[1]["args"]["mode"], "replace_natural");
    let fill = cells(&ops, "mc.fill_area");
    assert!(
        fill.contains(&(3, 64, -1)) && fill.contains(&(3, 64, 1)) && fill.contains(&(6, 64, 5))
    );
    assert!(!fill.contains(&(3, 64, 2)));
    assert!(
        compile(
            "path",
            json!({"points":[{"x":0,"y":64,"z":0}],"width":1,"block":"minecraft:gravel"})
        )
        .is_err()
    );
    let diagonal = json!({"points":[{"x":0,"y":64,"z":0},{"x":3,"y":64,"z":3}],"width":1,"block":"minecraft:gravel"});
    assert!(compile("path", diagonal).is_err());
    let wide = json!({"points":[{"x":0,"y":64,"z":0},{"x":3,"y":64,"z":0}],"width":6,"block":"minecraft:gravel"});
    assert!(compile("path", wide).is_err());
    let too_many: Vec<Value> = (0..17).map(|i| json!({"x":i,"y":64,"z":0})).collect();
    assert!(
        compile(
            "path",
            json!({"points":too_many,"width":1,"block":"minecraft:gravel"})
        )
        .is_err()
    );
}

#[test]
fn span_builds_deck_rails_and_piers() {
    let ops = compile("span", json!({"from":{"x":0,"y":70,"z":0},"to":{"x":12,"y":70,"z":0},"width":3,
        "deck":"minecraft:oak_planks","rail":"minecraft:oak_fence","piers_down_to_y":60,"pier_spacing":4})).unwrap();
    let fill = cells(&ops, "mc.fill_area");
    assert!(fill.contains(&(5, 70, -1)) && fill.contains(&(5, 70, 1)));
    assert!(fill.contains(&(4, 71, 1)) && fill.contains(&(12, 71, -1)));
    for y in 60..70 {
        assert!(
            fill.contains(&(8, y, 0)) && fill.contains(&(12, y, 1)),
            "pier at y={y}"
        );
    }
    assert!(!fill.contains(&(2, 65, 0)));
    assert!(
        ops.iter()
            .filter(|o| o["args"]["y"] == 70 && o["args"]["y2"] == 70)
            .all(|o| o["args"]["mode"] == "replace_natural")
    );
    assert!(compile("span", json!({"from":{"x":0,"y":70,"z":0},"to":{"x":8,"y":70,"z":0},"width":8,"deck":"minecraft:stone"})).is_err());
    let bad_spacing = json!({"from":{"x":0,"y":70,"z":0},"to":{"x":8,"y":70,"z":0},"width":1,"deck":"minecraft:stone","piers_down_to_y":60,"pier_spacing":2});
    assert!(compile("span", bad_spacing).is_err());
}

fn roof(w: i64, d: i64, axis: &str, o: i64) -> Value {
    json!({"x":0,"y":70,"z":0,"width":w,"depth":d,"ridge_axis":axis,"stair_block":"minecraft:oak_stairs",
        "gable_block":"minecraft:oak_planks","overhang":o})
}
#[test]
fn pitched_roof_slopes_to_ridge_with_gables_and_stays_bounded() {
    let ops = compile("pitched_roof", roof(7, 5, "x", 0)).unwrap();
    let places = cells(&ops, "mc.place");
    // Rows ascend toward the middle row z=2, which is a full-block ridge cap.
    assert!(
        places.contains(&(3, 70, 0))
            && places.contains(&(3, 71, 1))
            && !places.contains(&(3, 72, 2))
    );
    assert!(ops.iter().any(|o| o["op"] == "mc.place"
        && o["args"]["state"] == "[facing=south]"
        && o["args"]["z"] == 0));
    assert!(ops.iter().any(|o| o["op"] == "mc.place"
        && o["args"]["state"] == "[facing=north]"
        && o["args"]["z"] == 4));
    let fill = cells(&ops, "mc.fill_area");
    assert!(fill.contains(&(3, 72, 2)), "ridge cap");
    assert!(fill.contains(&(0, 71, 2)) || fill.contains(&(0, 70, 2)));
    // z axis ridge faces east/west.
    let z_axis = compile("pitched_roof", roof(5, 7, "z", 0)).unwrap();
    assert!(z_axis.iter().any(|o| o["args"]["state"] == "[facing=east]"));
    assert!(z_axis.iter().any(|o| o["args"]["state"] == "[facing=west]"));
    // Largest allowed footprints stay inside the 512 step cap.
    assert!(compile("pitched_roof", roof(20, 22, "z", 0)).is_err());
    assert!(
        compile("pitched_roof", roof(20, 20, "x", 1)).is_err(),
        "22*22 footprint exceeds 440"
    );
    for (w, d, o) in [
        (20, 20, 0),
        (3, 3, 1),
        (20, 3, 0),
        (3, 20, 1),
        (19, 19, 1),
        (18, 18, 1),
    ] {
        for axis in ["x", "z"] {
            if let Ok(ops) = compile("pitched_roof", roof(w, d, axis, o)) {
                assert!(ops.len() <= 512);
            }
        }
    }
    assert!(compile("pitched_roof", roof(20, 20, "x", 0)).is_ok());
    assert!(compile("pitched_roof", roof(2, 5, "x", 0)).is_err());
    let mut bad = roof(5, 5, "x", 0);
    bad["stair_block"] = json!("minecraft:stone");
    assert!(compile("pitched_roof", bad).is_err());
}

#[test]
fn cylinder_uses_height_independent_scanline_slabs() {
    let solid = compile(
        "cylinder",
        json!({"cx":0,"y":64,"cz":0,"radius":12,"height":24,"block":"minecraft:stone"}),
    )
    .unwrap();
    assert!(solid.len() <= 25);
    let short = compile(
        "cylinder",
        json!({"cx":0,"y":64,"cz":0,"radius":12,"height":1,"block":"minecraft:stone"}),
    )
    .unwrap();
    assert_eq!(solid.len(), short.len());
    let fill = cells(&solid, "mc.fill_area");
    assert!(
        fill.contains(&(0, 64, 0)) && fill.contains(&(12, 87, 0)) && fill.contains(&(0, 87, 12))
    );
    assert!(
        !fill.contains(&(12, 64, 12)) && !fill.contains(&(0, 88, 0)) && !fill.contains(&(0, 63, 0))
    );
    let hollow = compile("cylinder", json!({"cx":0,"y":64,"cz":0,"radius":12,"height":24,"block":"minecraft:stone","hollow":true})).unwrap();
    assert!(hollow.len() <= 68, "{}", hollow.len());
    let ring = cells(&hollow, "mc.fill_area");
    assert!(
        ring.contains(&(12, 70, 0)) && !ring.contains(&(0, 70, 0)) && !ring.contains(&(5, 70, 5))
    );
    let raw = hollow.iter().map(|o| o["args"].clone()).collect::<Vec<_>>();
    assert!(raw.iter().all(|a| a["y"] == 64 && a["y2"] == 87));
    for r in 1..=12 {
        let ops = compile("cylinder", json!({"cx":0,"y":0,"cz":0,"radius":r,"height":24,"block":"minecraft:stone","hollow":true})).unwrap();
        assert!(ops.len() <= 68);
    }
    assert!(
        compile(
            "cylinder",
            json!({"cx":0,"y":64,"cz":0,"radius":13,"height":4,"block":"minecraft:stone"})
        )
        .is_err()
    );
    assert!(
        compile(
            "cylinder",
            json!({"cx":0,"y":64,"cz":0,"radius":3,"height":25,"block":"minecraft:stone"})
        )
        .is_err()
    );
}

#[test]
fn repeat_line_and_perimeter_pattern_space_blocks() {
    let ops = compile(
        "repeat_line",
        json!({"from":{"x":0,"y":65,"z":0},"to":{"x":10,"y":65,"z":0},"spacing":5,
        "block":"minecraft:torch","state":"[lit=true]"}),
    )
    .unwrap();
    let at = cells(&ops, "mc.place");
    assert_eq!(at, BTreeSet::from([(0, 65, 0), (5, 65, 0), (10, 65, 0)]));
    assert!(ops.iter().all(|o| o["args"]["state"] == "[lit=true]"));
    let back = compile("repeat_line", json!({"from":{"x":0,"y":65,"z":10},"to":{"x":0,"y":65,"z":0},"spacing":4,"block":"minecraft:torch"})).unwrap();
    assert_eq!(
        cells(&back, "mc.place"),
        BTreeSet::from([(0, 65, 10), (0, 65, 6), (0, 65, 2)])
    );
    assert!(compile("repeat_line", json!({"from":{"x":0,"y":65,"z":0},"to":{"x":4,"y":65,"z":4},"spacing":1,"block":"minecraft:torch"})).is_err());
    assert!(compile("repeat_line", json!({"from":{"x":0,"y":65,"z":0},"to":{"x":4,"y":65,"z":0},"spacing":17,"block":"minecraft:torch"})).is_err());
    let ring = compile(
        "perimeter_pattern",
        json!({"x":0,"y":65,"z":0,"width":5,"depth":4,"spacing":2,"block":"minecraft:lantern"}),
    )
    .unwrap();
    let at = cells(&ring, "mc.place");
    assert!(at.contains(&(0, 65, 0)) && at.contains(&(2, 65, 0)) && !at.contains(&(1, 65, 0)));
    assert!(
        at.iter()
            .all(|&(x, _, z)| x == 0 || x == 4 || z == 0 || z == 3)
    );
    assert!(
        compile(
            "perimeter_pattern",
            json!({"x":0,"y":65,"z":0,"width":5,"depth":4,"spacing":0,"block":"minecraft:lantern"})
        )
        .is_err()
    );
}

#[test]
fn furnish_wall_places_inside_facing_room_center() {
    let ops = compile(
        "furnish_wall",
        json!({"room_bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":8,"y":68,"z":6}},
        "wall":"north","item":"minecraft:bookshelf"}),
    )
    .unwrap();
    assert_eq!(ops.len(), 1);
    let a = &ops[0]["args"];
    assert_eq!(
        (a["x"].as_i64(), a["y"].as_i64(), a["z"].as_i64()),
        (Some(4), Some(65), Some(1))
    );
    assert_eq!(a["orient"], json!({"face_toward":{"x":4,"y":65,"z":3}}));
    let west = compile(
        "furnish_wall",
        json!({"room_bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":8,"y":68,"z":6}},
        "wall":"west","item":"minecraft:chest","offset":1}),
    )
    .unwrap();
    assert_eq!(
        (west[0]["args"]["x"].as_i64(), west[0]["args"]["z"].as_i64()),
        (Some(1), Some(4))
    );
    let outside = json!({"room_bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":8,"y":68,"z":6}},"wall":"north","item":"minecraft:chest","offset":9});
    assert!(compile("furnish_wall", outside).is_err());
    let by_ref = compile_with(
        "furnish_wall",
        json!({"ref":"house","wall":"east","item":"minecraft:chest"}),
        &[house()],
    )
    .unwrap();
    assert_eq!(by_ref[0]["args"]["x"], 15);
    assert!(
        compile_with(
            "furnish_wall",
            json!({"ref":"missing","wall":"east","item":"minecraft:chest"}),
            &[house()]
        )
        .is_err()
    );
}

#[test]
fn step_back_compiles_to_plain_goto_outside_bounds() {
    let step = Step {
        skill: "build_plan".into(),
        args_json:
            json!({"steps":[{"skill":"step_back","args_json":{"ref":"house","clearance":4}}]})
                .to_string(),
    };
    let (_, wire) = skill_with_memory(&step, &[house()]).unwrap();
    let op = &wire["params"]["steps"][0];
    assert_eq!(op["op"], "mc.goto");
    assert_eq!(op["args"], json!({"x":13,"y":64,"z":32,"r":2}));
    let default = compile_with("step_back", json!({"ref":"house"}), &[house()]).unwrap();
    assert_eq!(default[0]["args"]["z"], 31);
    let explicit = compile(
        "step_back",
        json!({"bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":4,"y":68,"z":4}},"clearance":8}),
    )
    .unwrap();
    assert_eq!(explicit[0]["args"], json!({"x":2,"y":64,"z":12,"r":2}));
    assert!(
        compile(
            "step_back",
            json!({"bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":4,"y":68,"z":4}},"clearance":9})
        )
        .is_err()
    );
    assert!(
        compile(
            "step_back",
            json!({"bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":4,"y":68,"z":4}},"ref":"house"})
        )
        .is_err()
    );
    let edge =
        json!({"bounds":{"min":{"x":0,"y":64,"z":29999999},"max":{"x":4,"y":68,"z":30000000}}});
    assert!(compile("step_back", edge).is_err(), "AXES bound");
}

#[test]
fn named_anchors_resolve_deterministically() {
    let anchor = |face: &str, extra: Value| {
        let mut a = json!({"ref":"house","face":face});
        for (k, v) in extra.as_object().unwrap() {
            a[k] = v.clone();
        }
        let ops = compile_with(
            "hollow_box",
            json!({"anchor":a,"width":3,"depth":3,"height":3,"wall":"minecraft:stone"}),
            &[house()],
        )
        .unwrap();
        let first = &ops[0]["args"];
        (first["x"].as_i64().unwrap(), first["z"].as_i64().unwrap())
    };
    // 6 fills; the first (floor skipped) is the north wall run starting at the origin.
    assert_eq!(anchor("east", json!({"dx":2})), (18, 24));
    assert_eq!(anchor("south", json!({"dz":1})), (13, 29));
    assert_eq!(anchor("west", json!({"dx":-5})), (5, 24));
    assert_eq!(anchor("north", json!({})), (13, 20));
    assert_eq!(compile_with("stairs", json!({"anchor":{"ref":"house","face":"top","dy":1},"facing":"north","rise":2,"block":"minecraft:oak_stairs"}), &[house()]).unwrap().iter()
        .find(|o| o["op"] == "mc.place").unwrap()["args"]["y"], 70);
    let args =
        |a: Value| json!({"anchor":a,"width":3,"depth":3,"height":3,"wall":"minecraft:stone"});
    assert!(
        compile_with(
            "hollow_box",
            args(json!({"ref":"nope","face":"east"})),
            &[house()]
        )
        .is_err()
    );
    assert!(
        compile_with(
            "hollow_box",
            args(json!({"ref":"house","face":"up"})),
            &[house()]
        )
        .is_err()
    );
    assert!(
        compile_with(
            "hollow_box",
            args(json!({"ref":"house","face":"east","dx":1.5})),
            &[house()]
        )
        .is_err()
    );
    assert!(
        compile("hollow_box", args(json!({"ref":"house","face":"east"}))).is_err(),
        "no memory"
    );
    let mut mixed = args(json!({"ref":"house","face":"east"}));
    mixed["x"] = json!(1);
    assert!(compile_with("hollow_box", mixed, &[house()]).is_err());
    let far = json!({"ref":"house","face":"east","dx":4096});
    let mut edge = house();
    edge["bounds"]["max"]["x"] = json!(29_999_999);
    assert!(
        compile_with("hollow_box", args(far), &[edge]).is_err(),
        "AXES bound"
    );
    // Anchors also work for point operands in path/span/repeat_line.
    let ops = compile_with("path", json!({"points":[{"anchor":{"ref":"house","face":"south","dz":1}},{"x":13,"y":64,"z":40}],"width":1,"block":"minecraft:gravel"}), &[house()]).unwrap();
    assert!(cells(&ops, "mc.fill_area").contains(&(13, 64, 29)));
}

#[test]
fn build_plan_name_is_validated_and_preserved() {
    let with = |name: Value| {
        let step = Step {
            skill: "build_plan".into(),
            args_json: json!({"name":name,"steps":[{"skill":"clear_area","args_json":
            {"x":0,"y":64,"z":0,"x2":2,"y2":66,"z2":2,"floor_y":63}}]})
            .to_string(),
        };
        skill(&step)
    };
    let (op, wire) = with(json!("main-house_1")).unwrap();
    assert_eq!(op, "actor.assign_program");
    assert_eq!(wire["params"]["name"], "main-house_1");
    for bad in [
        json!("Upper"),
        json!(""),
        json!("a b"),
        json!("x".repeat(33)),
        json!(7),
    ] {
        assert!(with(bad).is_err());
    }
    let no_name = Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":[{"skill":"clear_area","args_json":
        {"x":0,"y":64,"z":0,"x2":2,"y2":66,"z2":2,"floor_y":63}}]})
        .to_string(),
    };
    assert!(skill(&no_name).unwrap().1["params"].get("name").is_none());
}

#[test]
fn compiled_step_cap_and_unknown_fields_are_rejected() {
    let ring =
        json!({"x":0,"y":65,"z":0,"width":32,"depth":32,"spacing":1,"block":"minecraft:lantern"});
    assert!(compile("perimeter_pattern", ring).unwrap().len() <= 512);
    let many: Vec<Value> = (0..6).map(|i| json!({"skill":"pitched_roof","args_json":roof(20, 20, "x", 0), "part_id":format!("r{i}")})).collect();
    let r = plan_with(many, &[]);
    assert!(r.is_err(), "six roofs exceed 512 compiled steps");
    assert!(plan_with(vec![json!({"skill":"cylinder","args_json":{"cx":0,"y":0,"cz":0,"radius":2,"height":2,"block":"minecraft:stone","bogus":1}})], &[]).is_err());
    let off = json!({"cx":30_000_000,"y":0,"cz":0,"radius":2,"height":2,"block":"minecraft:stone"});
    assert!(
        compile("cylinder", off).is_err(),
        "cylinder must stay inside AXES"
    );
}
