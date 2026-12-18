//! Regression for #1001: the failed stone-fountain run placed only stone (two full
//! 49-cell layers and a pedestal) and never any water, so the independent audit
//! refused "fountain water basin missing". The installed fountain plan must
//! compile a sealed floor, a rim-only perimeter, a pedestal and basin water.
//! Plan generation only; not live-world completion evidence.
use craftmax_minecraft_product::{skill, Step};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const WATER: &str = "minecraft:water";
const STONE: &str = "minecraft:stone_bricks";

fn plan(size: i64) -> Result<Vec<Value>, coglet_guest_rust::HostError> {
    let a = json!({"fountain":{"x":296,"y":77,"z":8,"size":size,"block":STONE}});
    let (op, wire) = skill(&Step { skill: "build_plan".into(), args_json: a.to_string() })?;
    assert_eq!(op, "actor.assign_program");
    assert_eq!(wire["program"], "build_plan");
    Ok(wire["params"]["steps"].as_array().unwrap().clone())
}

/// Expand fill_area steps to cells in order, rejecting overwrites of earlier cells.
fn cells(steps: &[Value]) -> (BTreeMap<(i64, i64, i64), String>, Vec<usize>) {
    let mut map = BTreeMap::new();
    let mut first_water = usize::MAX;
    let mut last_stone = 0;
    for (i, s) in steps.iter().enumerate() {
        assert_eq!(s["op"], "mc.fill_area");
        let a = &s["args"];
        let g = |k: &str| a[k].as_i64().unwrap();
        let b = a["block"].as_str().unwrap().to_string();
        assert!(b != "minecraft:air");
        if b == WATER { first_water = first_water.min(i) } else { last_stone = i }
        for x in g("x").min(g("x2"))..=g("x").max(g("x2")) {
            for y in g("y").min(g("y2"))..=g("y").max(g("y2")) {
                for z in g("z").min(g("z2"))..=g("z").max(g("z2")) {
                    assert!(map.insert((x, y, z), b.clone()).is_none(), "overlapping fill at {x},{y},{z}");
                }
            }
        }
    }
    (map, vec![first_water, last_stone])
}

#[test]
fn fountain_plan_has_sealed_floor_rim_pedestal_and_water_last() {
    for size in [5, 7] {
        let steps = plan(size).unwrap();
        let (c, order) = cells(&steps);
        assert!(order[0] > order[1], "all stone before any water");
        let (x0, z0, y) = (296, 8, 77);
        let (cx, cz) = (x0 + size / 2, z0 + size / 2);
        let first_water = &steps[order[0]]["args"];
        assert_eq!(first_water["x"], cx, "spout must precede basin fills");
        assert_eq!(first_water["y"], y + 3, "spout must precede basin fills");
        assert_eq!(first_water["z"], cz, "spout must precede basin fills");
        assert_eq!(first_water["x2"], cx);
        assert_eq!(first_water["y2"], y + 3);
        assert_eq!(first_water["z2"], cz);
        let mut basin = 0;
        for x in x0..x0 + size { for z in z0..z0 + size {
            assert_eq!(c[&(x, y, z)], STONE, "sealed floor under every cell");
            let edge = x == x0 || x == x0 + size - 1 || z == z0 || z == z0 + size - 1;
            let w = &c[&(x, y + 1, z)];
            if edge { assert_eq!(w, STONE, "closed rim"); }
            else if (x, z) == (cx, cz) { assert_eq!(w, STONE, "pedestal base"); }
            else { assert_eq!(w, WATER, "basin water {x},{z}"); basin += 1; }
        }}
        assert_eq!(basin, (size - 2) * (size - 2) - 1);
        assert!(basin >= 8);
        assert_eq!(c[&(cx, y + 2, cz)], STONE, "pedestal top");
        assert_eq!(c[&(cx, y + 3, cz)], WATER, "spout");
        // Spillway column joins the spout to the basin through face-adjacent water.
        assert_eq!(c[&(cx + 1, y + 3, cz)], WATER);
        assert_eq!(c[&(cx + 1, y + 2, cz)], WATER);
        assert_eq!(c[&(cx + 1, y + 1, cz)], WATER);
        // Nothing outside the footprint and nothing beyond spout height.
        assert!(c.keys().all(|&(x, yy, z)| (x0..x0 + size).contains(&x) && (z0..z0 + size).contains(&z) && (y..=y + 3).contains(&yy)));
    }
}

#[test]
fn fountain_plan_rejects_bad_arguments() {
    let bad = |a: Value| skill(&Step { skill: "build_plan".into(), args_json: json!({"fountain":a}).to_string() });
    assert!(bad(json!({"x":0,"y":1,"z":0,"size":6,"block":STONE})).is_err());
    assert!(bad(json!({"x":0,"y":1,"z":0,"size":5,"block":WATER})).is_err());
    assert!(bad(json!({"x":0,"y":1,"z":0,"size":5,"block":STONE,"extra":1})).is_err());
    let a = json!({"fountain":{"x":0,"y":1,"z":0,"size":5,"block":STONE},"steps":[]});
    assert!(skill(&Step { skill: "build_plan".into(), args_json: a.to_string() }).is_err());
}
