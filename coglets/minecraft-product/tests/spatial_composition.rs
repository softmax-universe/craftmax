//! Offline contracts: generic spatial macros compose remixable buildings (no object compilers).
use craftmax_minecraft_product::{Step, skill_with_memory};
use serde_json::{Value, json};
use std::collections::BTreeMap;

type World = BTreeMap<(i64, i64, i64), String>;

fn plan(steps: Vec<Value>, builds: &[Value]) -> Vec<Value> {
    let step = Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":steps}).to_string(),
    };
    let (_, wire) = skill_with_memory(&step, builds).expect("plan compiles");
    wire["params"]["steps"].as_array().unwrap().clone()
}
fn s(skill: &str, args: Value) -> Value {
    json!({"skill":skill,"args_json":args})
}
fn boxed(a: &Value) -> ((i64, i64, i64), (i64, i64, i64)) {
    let g = |k: &str| a[k].as_i64().unwrap();
    let (x2, y2, z2) = (
        a.get("x2").map_or(g("x"), |_| g("x2")),
        a.get("y2").map_or(g("y"), |_| g("y2")),
        a.get("z2").map_or(g("z"), |_| g("z2")),
    );
    (
        (g("x").min(x2), g("y").min(y2), g("z").min(z2)),
        (g("x").max(x2), g("y").max(y2), g("z").max(z2)),
    )
}
/// Replays compiled ops in order onto a voxel map (fill, clear, place).
fn apply(world: &mut World, ops: &[Value]) {
    for o in ops {
        let a = &o["args"];
        match o["op"].as_str().unwrap() {
            "mc.place" => {
                world.insert(
                    (
                        a["x"].as_i64().unwrap(),
                        a["y"].as_i64().unwrap(),
                        a["z"].as_i64().unwrap(),
                    ),
                    a["block"].as_str().unwrap().into(),
                );
            }
            op @ ("mc.fill_area" | "mc.clear_area") => {
                let ((x0, y0, z0), (x1, y1, z1)) = boxed(a);
                for x in x0..=x1 {
                    for y in y0..=y1 {
                        for z in z0..=z1 {
                            if op == "mc.clear_area" {
                                world.remove(&(x, y, z));
                            } else {
                                world.insert((x, y, z), a["block"].as_str().unwrap().into());
                            }
                        }
                    }
                }
            }
            other => panic!("unexpected op {other}"),
        }
    }
}
fn placed_bounds(ops: &[Value], name: &str) -> Value {
    let (mut lo, mut hi) = ([i64::MAX; 3], [i64::MIN; 3]);
    for o in ops.iter().filter(|o| o["op"] == "mc.fill_area") {
        let ((x0, y0, z0), (x1, y1, z1)) = boxed(&o["args"]);
        for i in 0..3 {
            lo[i] = lo[i].min([x0, y0, z0][i]);
            hi[i] = hi[i].max([x1, y1, z1][i]);
        }
    }
    json!({"name":name,"bounds":{"min":{"x":lo[0],"y":lo[1],"z":lo[2]},"max":{"x":hi[0],"y":hi[1],"z":hi[2]}}})
}
fn air(w: &World, x: i64, y: i64, z: i64) -> bool {
    !w.contains_key(&(x, y, z))
}
fn solid(w: &World, x: i64, y: i64, z: i64) -> bool {
    w.contains_key(&(x, y, z))
}
fn shell(origin: Value, height: i64) -> Value {
    let mut a = json!({"width":9,"depth":9,"height":height,"wall":"minecraft:stone_bricks","floor":"minecraft:oak_planks","roof":"minecraft:oak_planks"});
    for (k, v) in origin.as_object().unwrap() {
        a[k] = v.clone();
    }
    s("hollow_box", a)
}

#[test]
fn furnished_single_story_cottage_composes_from_generic_macros() {
    let mut w = World::new();
    let ops = plan(
        vec![
            shell(json!({"x":0,"y":64,"z":0}), 5),
            s(
                "cut_opening",
                json!({"x":4,"y":65,"z":0,"x2":4,"y2":66,"z2":0}),
            ),
            s(
                "place",
                json!({"x":4,"y":65,"z":0,"block":"minecraft:oak_door","state":"[half=lower,facing=south]"}),
            ),
            s(
                "place",
                json!({"x":4,"y":66,"z":0,"block":"minecraft:oak_door","state":"[half=upper,facing=south]"}),
            ),
            s(
                "cut_opening",
                json!({"x":2,"y":66,"z":0,"x2":2,"y2":66,"z2":0}),
            ),
            s(
                "place",
                json!({"x":2,"y":66,"z":0,"block":"minecraft:glass_pane"}),
            ),
        ],
        &[],
    );
    apply(&mut w, &ops);
    let cottage = placed_bounds(&ops, "cottage");
    assert_eq!(cottage["bounds"]["max"], json!({"x":8,"y":68,"z":8}));
    // Door and window sit on the wall plane z=0, composed by cut_opening + place.
    assert_eq!(w[&(4, 65, 0)], "minecraft:oak_door");
    assert_eq!(w[&(2, 66, 0)], "minecraft:glass_pane");
    assert!(solid(&w, 3, 65, 0) && solid(&w, 4, 67, 0));

    let furn = plan(
        vec![
            s(
                "furnish_wall",
                json!({"ref":"cottage","wall":"west","item":"minecraft:red_bed"}),
            ),
            s(
                "furnish_wall",
                json!({"ref":"cottage","wall":"east","item":"minecraft:oak_stairs"}),
            ),
            s(
                "furnish_wall",
                json!({"ref":"cottage","wall":"center","item":"minecraft:crafting_table"}),
            ),
            s(
                "pitched_roof",
                json!({"anchor":{"ref":"cottage","face":"top","dy":1},"width":9,"depth":9,"ridge_axis":"x",
            "stair_block":"minecraft:oak_stairs","gable_block":"minecraft:oak_planks"}),
            ),
        ],
        &[cottage],
    );
    // Furniture: floor level, strictly inside the walls; never on the wall plane.
    let items: Vec<&Value> = furn
        .iter()
        .filter(|o| {
            o["args"]["block"] != "minecraft:oak_planks"
                && o["args"]["block"] != "minecraft:oak_stairs"
                || o["args"]["y"] == 65
        })
        .collect();
    assert_eq!(items.len(), 3);
    for o in &items {
        let a = &o["args"];
        assert_eq!(a["y"], 65);
        assert!(
            (1..=7).contains(&a["x"].as_i64().unwrap())
                && (1..=7).contains(&a["z"].as_i64().unwrap())
        );
    }
    // Pitched roof is min-corner aligned on the flat roof: first eave row starts at the cottage corner.
    let roof: Vec<&Value> = furn.iter().filter(|o| o["args"]["y"] == 69).collect();
    assert!(!roof.is_empty());
    assert!(
        roof.iter()
            .all(|o| (0..=8).contains(&o["args"]["x"].as_i64().unwrap())
                && (0..=8).contains(&o["args"]["z"].as_i64().unwrap()))
    );
    assert!(
        roof.iter()
            .any(|o| o["args"]["x"] == 0 && o["args"]["z"] == 0)
    );
}

#[test]
fn three_story_stack_aligns_and_stairs_are_traversable() {
    let mut w = World::new();
    let mut builds: Vec<Value> = Vec::new();
    let mut floors = Vec::new();
    for story in 1..=3i64 {
        let name = format!("story{story}");
        let hull = if story == 1 {
            shell(json!({"x":0,"y":64,"z":0}), 5)
        } else {
            shell(
                json!({"anchor":{"ref":format!("story{}", story - 1),"face":"top"}}),
                5,
            )
        };
        // Hull first, then the stair that cuts through this story's ceiling-sharing floor.
        let ops = plan(vec![hull], &builds);
        apply(&mut w, &ops);
        let b = placed_bounds(&ops, &name);
        let (lo, hi) = (&b["bounds"]["min"], &b["bounds"]["max"]);
        // Every story is exactly aligned with the first one: no (+w/2, +d/2) drift.
        assert_eq!(
            (
                lo["x"].as_i64(),
                lo["z"].as_i64(),
                hi["x"].as_i64(),
                hi["z"].as_i64()
            ),
            (Some(0), Some(0), Some(8), Some(8)),
            "story {story}"
        );
        assert_eq!(lo["y"].as_i64().unwrap(), 64 + 4 * (story - 1));
        floors.push(lo["y"].as_i64().unwrap());
        builds.push(b);
    }
    // Stairs for each pair of floors, anchored on the lower story's floor (center-relative origin).
    for story in 1..=2 {
        let ops = plan(
            vec![s(
                "stairs",
                json!({"anchor":{"ref":format!("story{story}"),"face":"bottom","dx":-2,"dy":1,"dz":2},
            "facing":"east","rise":4,"block":"minecraft:oak_stairs","clear_headroom":true}),
            )],
            &builds,
        );
        apply(&mut w, &ops);
        let f = floors[story as usize - 1];
        // Anchor resolved to (2, F+1, 6): lane z=6 stays inside the 9x9 walls.
        assert!(air(&w, 1, f + 1, 6) && air(&w, 1, f + 2, 6), "open entry");
        for i in 0..4 {
            assert_eq!(w[&(2 + i, f + 1 + i, 6)], "minecraft:oak_stairs");
            assert!(
                air(&w, 2 + i, f + 2 + i, 6) && air(&w, 2 + i, f + 3 + i, 6),
                "headroom over tread {i}"
            );
        }
        // Ceiling opening: the upper story's own floor (shared layer F+4) is open above the lane...
        for x in [3, 4] {
            assert!(air(&w, x, f + 4, 6), "ceiling opening at x={x}");
        }
        // ...but remains intact beside it and at the exit landing.
        assert!(solid(&w, 3, f + 4, 5) && solid(&w, 3, f + 4, 7));
        assert!(
            solid(&w, 6, f + 4, 6) && air(&w, 6, f + 5, 6) && air(&w, 6, f + 6, 6),
            "exit landing"
        );
        assert!(solid(&w, 4, f + 5 - 1, 0), "walls untouched");
    }
    let top = builds.last().unwrap();
    let roof = plan(
        vec![s(
            "pitched_roof",
            json!({"anchor":{"ref":"story3","face":"top","dy":1},"width":9,"depth":9,"ridge_axis":"z",
        "stair_block":"minecraft:oak_stairs","gable_block":"minecraft:oak_planks"}),
        )],
        &[top.clone()],
    );
    let first = &roof[0]["args"];
    assert_eq!(
        (first["x"].as_i64().unwrap(), first["y"].as_i64().unwrap()),
        (0, 77),
        "roof sits one above story3 top (y=76)"
    );
    // Centered primitives keep center-relative anchors; align:min_corner/center are explicit opt-ins.
    let cyl = |extra: Value| {
        let mut anchor = json!({"ref":"story1","face":"top"});
        for (k, v) in extra.as_object().unwrap() {
            anchor[k] = v.clone();
        }
        let ops = plan(
            vec![s(
                "cylinder",
                json!({"anchor":anchor,"radius":2,"height":2,"block":"minecraft:stone"}),
            )],
            &builds,
        );
        let b = placed_bounds(&ops, "c")["bounds"].clone();
        (
            b["min"]["x"].as_i64().unwrap(),
            b["max"]["x"].as_i64().unwrap(),
            b["min"]["z"].as_i64().unwrap(),
        )
    };
    let c = cyl(json!({}));
    assert_eq!(c, (2, 6, 2), "cylinder stays centered on the ref (cx=4)");
    let c = cyl(json!({"align":"min_corner"}));
    assert_eq!(
        (c.0, c.2),
        (0, 0),
        "min_corner: bounding box flush with the ref"
    );
}

#[test]
fn anchor_align_modes_are_explicit_and_validated() {
    let b =
        json!({"name":"base","bounds":{"min":{"x":10,"y":64,"z":20},"max":{"x":18,"y":68,"z":28}}});
    let origin = |anchor: Value| -> Result<(i64, i64), ()> {
        let step = Step {
            skill: "build_plan".into(),
            args_json: json!({"steps":[s("hollow_box",
            json!({"anchor":anchor,"width":5,"depth":5,"height":4,"wall":"minecraft:stone"}))]})
            .to_string(),
        };
        skill_with_memory(&step, &[b.clone()])
            .map_err(|_| ())
            .map(|(_, w)| {
                let a = &w["params"]["steps"][0]["args"];
                (a["x"].as_i64().unwrap(), a["z"].as_i64().unwrap())
            })
    };
    assert_eq!(
        origin(json!({"ref":"base","face":"top"})),
        Ok((10, 20)),
        "default min-corner for stacking"
    );
    assert_eq!(
        origin(json!({"ref":"base","face":"top","align":"min_corner","dx":1})),
        Ok((11, 20))
    );
    assert_eq!(
        origin(json!({"ref":"base","face":"top","align":"center"})),
        Ok((12, 22)),
        "5x5 centered on 9x9"
    );
    assert_eq!(
        origin(json!({"ref":"base","face":"center"})),
        Ok((14, 24)),
        "face:center is unchanged"
    );
    assert!(
        origin(json!({"ref":"base","face":"east","align":"min_corner"})).is_err(),
        "align only for top/bottom/center"
    );
    assert!(origin(json!({"ref":"base","face":"top","align":"nope"})).is_err());
}

#[test]
fn two_buildings_connect_through_an_enclosed_hallway() {
    let mut w = World::new();
    let a_ops = plan(vec![shell(json!({"x":0,"y":64,"z":0}), 5)], &[]);
    apply(&mut w, &a_ops);
    let a = placed_bounds(&a_ops, "wing_a");
    // Wing B sits 12 blocks east of A's east face, z-aligned (anchor.dz -4 maps center back to min corner).
    let b_ops = plan(
        vec![shell(
            json!({"anchor":{"ref":"wing_a","face":"east","dx":12,"dz":-4}}),
            5,
        )],
        &[a.clone()],
    );
    apply(&mut w, &b_ops);
    let b = placed_bounds(&b_ops, "wing_b");
    assert_eq!(b["bounds"]["min"], json!({"x":20,"y":64,"z":0}));
    // Hallway spans A's east wall (x=8) to B's west wall (x=20): 13 long, 3 wide, centered on z=4.
    let hall = plan(
        vec![
            s(
                "hollow_box",
                json!({"anchor":{"ref":"wing_a","face":"east","dz":-1},"width":13,"depth":3,"height":5,
            "wall":"minecraft:stone_bricks","floor":"minecraft:oak_planks","roof":"minecraft:oak_planks"}),
            ),
            s(
                "cut_opening",
                json!({"x":8,"y":65,"z":4,"x2":8,"y2":66,"z2":4}),
            ),
            s(
                "cut_opening",
                json!({"x":20,"y":65,"z":4,"x2":20,"y2":66,"z2":4}),
            ),
        ],
        &[a, b],
    );
    apply(&mut w, &hall);
    // Walkable, two-high passage from inside A (x=7) to inside B (x=21).
    for x in 7..=21 {
        assert!(
            air(&w, x, 65, 4) && air(&w, x, 66, 4),
            "passage open at x={x}"
        );
        assert!(solid(&w, x, 64, 4), "floor under x={x}");
    }
    // Enclosed: side walls and roof along the corridor.
    for x in 9..=19 {
        for y in [65, 66, 67] {
            assert!(
                solid(&w, x, y, 3) && solid(&w, x, y, 5),
                "side wall x={x} y={y}"
            );
        }
        assert!(solid(&w, x, 68, 4), "roof over x={x}");
    }
    assert!(
        solid(&w, 8, 67, 4) && solid(&w, 20, 67, 4),
        "lintel above each doorway"
    );
}
