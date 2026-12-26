//! Offline regression for #1242: the planner's relative example must compile to two usable
//! flights and fresh enclosed upper stories. This is not a live curriculum acceptance claim.
use craftmax_minecraft_product::{Step, skill};
use serde_json::{Value, json};
use std::collections::BTreeMap;

type World = BTreeMap<(i64, i64, i64), String>;
fn compile(steps: Vec<Value>) -> Vec<Value> {
    let (_, wire) = skill(&Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":steps}).to_string(),
    })
    .unwrap();
    wire["params"]["steps"].as_array().unwrap().clone()
}
fn step(name: &str, args: Value) -> Value {
    json!({"skill":name,"args_json":args})
}
fn shell(x: i64, y: i64, z: i64, extension: bool) -> Value {
    step(
        "hollow_box",
        json!({"x":x,"y":y,"z":z,"width":9,"depth":9,"height":5,
        "wall":"minecraft:oak_planks","roof":"minecraft:oak_planks",
        "floor":"minecraft:oak_planks","skip_floor":extension}),
    )
}
fn apply(world: &mut World, ops: Vec<Value>) {
    for op in ops {
        let a = &op["args"];
        let n = |key: &str| a[key].as_i64().unwrap();
        let (x, y, z) = (n("x"), n("y"), n("z"));
        let block = a["block"].as_str().unwrap_or("minecraft:air");
        let end = |key: &str, start| a[key].as_i64().unwrap_or(start);
        for i in x..=end("x2", x) {
            for j in y..=end("y2", y) {
                for k in z..=end("z2", z) {
                    if op["op"] == "mc.clear_area" || block == "minecraft:air" {
                        world.remove(&(i, j, k));
                    } else {
                        world.insert((i, j, k), block.into());
                    }
                }
            }
        }
    }
}

#[test]
fn stories_guidance_has_measured_layout_not_chairs_as_connections_1242() {
    let g = craftmax_minecraft_product::architecture::GUIDANCE;
    for needle in [
        "Story extension example (relative coordinates, never world authority)",
        "height:5, skip_floor:true",
        "F, F+4, F+8",
        "Build both shells BEFORE cutting stairs",
        "(X+2,L+1,Z+6), facing:east, rise:4, clear_headroom:true",
        "A furniture chair made of *_stairs is NOT a floor connection",
        "clear_headroom is destructive, not an observation",
        "never clear existing furnishings to fit this example",
    ] {
        assert!(g.contains(needle), "missing guidance: {needle}");
    }
}

#[test]
fn furnished_base_requires_an_observed_alternative_lane() {
    let (x, f, z) = (0, 64, 0);
    let mut world = World::new();
    apply(&mut world, compile(vec![shell(x, f, z, false)]));
    let chair = (x + 1, f + 1, z + 6);
    world.insert(chair, "minecraft:oak_stairs".into());
    let before = world.clone();
    apply(
        &mut world,
        compile(vec![shell(x, f + 4, z, true), shell(x, f + 8, z, true)]),
    );
    let flights = |lane| {
        compile(
            [f, f + 4]
                .into_iter()
                .map(|l| {
                    step(
                        "stairs",
                        json!({
        "x":x+2,"y":l+1,"z":lane,"facing":"east","rise":4,
        "block":"minecraft:oak_stairs","clear_headroom":true}),
                    )
                })
                .collect(),
        )
    };
    // This is why observing just the treads is insufficient: the entry clear deletes a chair.
    let mut unsafe_copy = world.clone();
    apply(&mut unsafe_copy, flights(z + 6));
    assert!(!unsafe_copy.contains_key(&chair));
    // The guidance requires choosing an observed empty lane, not moving/deleting furniture.
    apply(&mut world, flights(z + 2));
    for (&p, block) in &before {
        if p.1 == f + 4 && p.2 == z + 2 && (x + 2..=x + 5).contains(&p.0) {
            continue;
        }
        assert_eq!(world.get(&p), Some(block));
    }
    for l in [f, f + 4] {
        for i in 0..4 {
            let p = (x + 2 + i, l + 1 + i, z + 2);
            assert_eq!(
                world.get(&p).map(String::as_str),
                Some("minecraft:oak_stairs")
            );
            for h in 1..=if i == 3 { 2 } else { 3 } {
                assert!(!world.contains_key(&(p.0, p.1 + h, p.2)));
            }
        }
    }
}

#[test]
fn compiled_relative_example_preserves_base_and_connects_both_upper_floors() {
    // Translate the relative example twice; it is not permission to use memorized world cells.
    for (x, f, z) in [(0, 64, 0), (390, 76, -20)] {
        let mut world = World::new();
        apply(&mut world, compile(vec![shell(x, f, z, false)]));
        let before = world.clone();
        apply(
            &mut world,
            compile(vec![shell(x, f + 4, z, true), shell(x, f + 8, z, true)]),
        );
        let flights = [f, f + 4]
            .into_iter()
            .map(|l| {
                step(
                    "stairs",
                    json!({
            "x":x+2,"y":l+1,"z":z+6,"facing":"east","rise":4,
            "block":"minecraft:oak_stairs","clear_headroom":true}),
                )
            })
            .collect();
        apply(&mut world, compile(flights));
        // Existing shell is unchanged except the measured first stair cut through its roof.
        for (&(a, b, c), block) in &before {
            if b == f + 4 && c == z + 6 && (x + 2..=x + 5).contains(&a) {
                continue;
            }
            assert_eq!(world.get(&(a, b, c)), Some(block));
        }
        for l in [f, f + 4] {
            for i in 0..4 {
                let p = (x + 2 + i, l + 1 + i, z + 6);
                assert_eq!(
                    world.get(&p).map(String::as_str),
                    Some("minecraft:oak_stairs")
                );
                // Non-final treads need swept headroom as well as standing clearance.
                let extra = if i == 3 { 2 } else { 3 };
                for h in 1..=extra {
                    assert!(!world.contains_key(&(p.0, p.1 + h, p.2)));
                }
            }
            // Supported entry/exit with clear body space.
            for (a, b) in [(x + 1, l), (x + 6, l + 4)] {
                assert!(world.contains_key(&(a, b, z + 6)));
                for h in 1..=2 {
                    assert!(!world.contains_key(&(a, b + h, z + 6)));
                }
            }
        }
        for floor in [f + 4, f + 8] {
            // Three-high interior and intact enclosing walls/roof away from the stair opening.
            for y in floor + 1..floor + 4 {
                assert!(!world.contains_key(&(x + 4, y, z + 4)));
                for p in [
                    (x, y, z + 4),
                    (x + 8, y, z + 4),
                    (x + 4, y, z),
                    (x + 4, y, z + 8),
                ] {
                    assert!(world.contains_key(&p));
                }
            }
            assert!(world.contains_key(&(x + 4, floor, z + 4)));
            assert!(world.contains_key(&(x + 4, floor + 4, z + 4)));
        }
    }
}
