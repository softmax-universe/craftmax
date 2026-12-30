//! Turning flights: offline voxel geometry, not live Minecraft traversal proof.
// behavior: stairs.turning-inside-room
// behavior: stairs.plan-local-ref
use craftmax_minecraft_product::{Step, skill, skill_with_memory};
use serde_json::{Value, json};
use std::collections::BTreeMap;

type Cell = (i64, i64, i64);
const LANDING: &str = "minecraft:oak_planks";
const TREAD: &str = "minecraft:oak_stairs";

fn step(name: &str, args: Value) -> Value { json!({"skill":name,"args_json":args}) }
fn plan(steps: Vec<Value>) -> Step {
    Step { skill: "build_plan".into(), args_json: json!({"steps":steps}).to_string() }
}
/// 9x9x9 shell: interior x,z = 1..=7.
fn tower() -> Value {
    let mut s = step("hollow_box", json!({"x":0,"y":64,"z":0,"width":9,"depth":9,"height":9,
        "wall":"minecraft:glass","floor":LANDING,"roof":LANDING}));
    s["part_id"] = json!("tower");
    s
}
fn stairs(extra: Value) -> Value {
    let mut a = json!({"x":2,"y":65,"z":1,"facing":"east","rise":8,"block":TREAD});
    for (k, v) in extra.as_object().unwrap() { a[k] = v.clone(); }
    step("stairs", a)
}
fn compile(steps: Vec<Value>, builds: &[Value]) -> Vec<Value> {
    let (_, wire) = skill_with_memory(&plan(steps), builds).expect("plan compiles");
    wire["params"]["steps"].as_array().unwrap().clone()
}
fn world(ops: &[Value]) -> BTreeMap<Cell, String> {
    let mut world = BTreeMap::new();
    for op in ops {
        let a = &op["args"];
        let n = |k: &str| a[k].as_i64().unwrap();
        let end = |k: &str, d: i64| a[k].as_i64().unwrap_or(d);
        let (x, y, z) = (n("x"), n("y"), n("z"));
        let floor = a["floor_y"].as_i64();
        for i in x..=end("x2", x) { for j in y..=end("y2", y) { for k in z..=end("z2", z) {
            if op["op"] == "mc.clear_area" {
                if floor.is_none_or(|f| j > f) { world.remove(&(i, j, k)); }
            } else { world.insert((i, j, k), a["block"].as_str().unwrap().into()); }
        } } }
    }
    world
}
/// Treads ascend one block per cell, the landing is flush, the walls survive.
fn check(steps: Vec<Value>, treads: &[Cell], landings: &[Cell], exit: Cell) {
    let w = world(&compile(steps, &[]));
    let is = |p: &Cell, b: &str| w.get(p).is_some_and(|v| v == b);
    for p in treads {
        assert!(is(p, TREAD), "tread {p:?}");
        for h in 1..=2 { assert!(!w.contains_key(&(p.0, p.1 + h, p.2)), "headroom {p:?}+{h}"); }
    }
    for p in landings {
        assert!(is(p, LANDING), "landing {p:?}");
        for h in 1..=3 { assert!(!w.contains_key(&(p.0, p.1 + h, p.2)), "headroom {p:?}+{h}"); }
    }
    for h in 1..=2 { assert!(!w.contains_key(&(exit.0, exit.1 + h, exit.2)), "exit {exit:?}+{h}"); }
    for y in 65..72 {
        for i in 0..9 {
            for p in [(0, y, i), (8, y, i), (i, y, 0), (i, y, 8)] { assert!(w.contains_key(&p), "wall {p:?}"); }
        }
    }
}
fn l_turn_cells() -> (Vec<Cell>, Vec<Cell>, Cell) {
    let treads = (0..4).map(|i| (2 + i, 65 + i, 1)).chain((0..4).map(|i| (6, 69 + i, 2 + i))).collect();
    // rise_1 = 4, so the landing sits at y + rise_1 - 1 = 68.
    (treads, vec![(6, 68, 1)], (6, 72, 6))
}

#[test]
fn l_turn_places_two_flights_around_a_solid_landing() {
    let (treads, landings, exit) = l_turn_cells();
    check(vec![tower(), stairs(json!({"style":"l_turn"}))], &treads, &landings, exit);
    let ops = compile(vec![tower(), stairs(json!({"style":"l_turn"}))], &[]);
    let placed: Vec<&Value> = ops.iter().filter(|o| o["op"] == "mc.place").map(|o| &o["args"]).collect();
    assert_eq!(placed.len(), 9);
    assert_eq!(placed[3]["state"], "[facing=east]");
    assert_eq!(placed[4], &json!({"x":6,"y":68,"z":1,"block":LANDING}));
    assert_eq!(placed[5]["state"], "[facing=south]");
    assert!(ops.iter().any(|o| o["op"] == "mc.clear_area" && o["args"]["x"] == 6 && o["args"]["z"] == 1
        && o["args"]["y"] == 69 && o["args"]["y2"] == 71 && o["args"]["floor_y"] == 68));
}

#[test]
fn switchback_returns_beside_the_lower_flight() {
    let treads: Vec<Cell> = (0..4).map(|i| (2 + i, 65 + i, 1)).chain((0..4).map(|i| (5 - i, 69 + i, 2))).collect();
    check(vec![tower(), stairs(json!({"style":"switchback","turn":"right"}))],
        &treads, &[(6, 68, 1), (6, 68, 2)], (1, 72, 2));
}

#[test]
fn auto_turns_toward_the_wider_side_and_stays_straight_when_it_fits() {
    let (treads, landings, exit) = l_turn_cells();
    check(vec![tower(), stairs(json!({"style":"auto"}))], &treads, &landings, exit);
    // Starting by the south wall, the wider side is left (north).
    let w = world(&compile(vec![tower(), stairs(json!({"style":"auto","z":7}))], &[]));
    assert_eq!(w[&(6, 69, 6)], TREAD);
    let short = compile(vec![tower(), stairs(json!({"style":"auto","rise":4}))], &[]);
    let straight = compile(vec![tower(), stairs(json!({"rise":4}))], &[]);
    assert_eq!(short, straight);
}

#[test]
fn refs_resolve_within_one_plan_and_room_bounds_constrain_the_route() {
    let (treads, landings, exit) = l_turn_cells();
    check(vec![tower(), stairs(json!({"style":"auto","ref":"tower"}))], &treads, &landings, exit);
    let mut anchored = stairs(json!({"style":"auto","ref":"tower",
        "anchor":{"ref":"tower","face":"bottom","dx":-2,"dy":1,"dz":-3}}));
    for k in ["x", "y", "z"] { anchored["args_json"].as_object_mut().unwrap().remove(k); }
    check(vec![tower(), anchored], &treads, &landings, exit);
    // The plan's own box wins over a remembered build of the same name.
    let stale = [json!({"name":"tower","bounds":{"min":{"x":100,"y":64,"z":100},"max":{"x":108,"y":72,"z":108}}})];
    let own = compile(vec![tower(), stairs(json!({"style":"auto","ref":"tower"}))], &stale);
    assert_eq!(own, compile(vec![tower(), stairs(json!({"style":"auto"}))], &[]));
    // A remembered build or explicit box works without any shell in the plan.
    let bounds = json!({"min":{"x":0,"y":64,"z":0},"max":{"x":8,"y":72,"z":8}});
    let builds = [json!({"name":"old","bounds":bounds})];
    let named = compile(vec![stairs(json!({"style":"auto","ref":"old"}))], &builds);
    let explicit = compile(vec![stairs(json!({"style":"auto","room_bounds":bounds}))], &[]);
    assert_eq!(named, explicit);
    assert!(skill(&plan(vec![stairs(json!({"room_bounds":bounds}))])).is_err());
    assert!(skill(&plan(vec![stairs(json!({"style":"auto","ref":"tower"})), tower()])).is_err());
}

#[test]
fn landing_material_must_be_a_known_full_non_falling_support() {
    for style in ["l_turn", "switchback", "auto"] {
        for block in ["minecraft:water", "minecraft:lava", "minecraft:torch",
            "minecraft:oak_slab", "minecraft:oak_stairs", "minecraft:oak_fence",
            "minecraft:sand", "minecraft:gravel", "minecraft:unknown_block", "custom:stone"] {
            let error = skill(&plan(vec![tower(), stairs(json!({"style":style,"landing_block":block}))]))
                .expect_err(&format!("{style} must reject {block}"));
            assert!(error.to_string().contains("landing_block"), "{error}");
        }
        for block in [LANDING, "minecraft:stone", "minecraft:glass"] {
            let ops = compile(vec![tower(), stairs(json!({"style":style,"landing_block":block}))], &[]);
            let landings: Vec<_> = ops.iter().filter(|o| o["op"] == "mc.place"
                && o["args"]["block"] == block).collect();
            assert_eq!(landings.len(), if style == "switchback" { 2 } else { 1 });
            assert!(landings.iter().all(|o| o["args"]["y"] == 68));
        }
    }
}

#[test]
fn unfeasible_spans_and_bad_options_are_rejected() {
    // rise 12 needs more run than a 7x7 interior offers in any style.
    for style in ["auto", "l_turn", "switchback"] {
        assert!(skill(&plan(vec![tower(), stairs(json!({"style":style,"rise":12}))])).is_err(), "{style}");
    }
    // Turning needs an interior span of at least 4.
    let narrow = step("hollow_box", json!({"x":0,"y":64,"z":0,"width":9,"depth":5,"height":9,"wall":"minecraft:glass"}));
    assert!(skill(&plan(vec![narrow, stairs(json!({"style":"auto"}))])).is_err());
    for bad in [json!({"style":"spiral"}), json!({"turn":"back"}), json!({"landing_block":"minecraft:air"})] {
        assert!(skill(&plan(vec![tower(), stairs(bad.clone())])).is_err(), "{bad}");
    }
}
