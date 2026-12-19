//! #1217: successful water fills do not prove a two-course central pedestal.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{PLANNER, USER};
use serde_json::{Value, json};

fn fill(y: i64, block: &str) -> Value {
    json!({"skill":"fill_area","args_json":json!({"x":299,"x2":299,"y":y,"y2":y,"z":11,"z2":11,"block":block}).to_string()})
}
/// #1175 now requires a sealed basin (floor + closed rim) before any water; the pedestal sits at its centre.
fn bfill(x: i64, y: i64, z: i64, x2: i64, z2: i64) -> Value {
    json!({"skill":"fill_area","args_json":json!({"x":x,"y":y,"z":z,"x2":x2,"y2":y,"z2":z2,"block":"minecraft:stone_bricks"}).to_string()})
}
fn basin() -> Vec<Value> {
    vec![bfill(296,77,8,302,14), bfill(296,78,8,302,8), bfill(296,78,14,302,14), bfill(296,78,9,296,13), bfill(302,78,9,302,13)]
}
fn run(stones: &[i64], actor: bool) -> MemoryHost {
    let mut h = MemoryHost::default();
    let corr = "c".repeat(32);
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone fountain with a basin, central pedestal and water spout.",
        "advertised_ops":["mc.fill_area"],
        "owner_snapshot_json":json!({"looking_at":{"x":296,"y":76,"z":8}}).to_string()
    }), &corr).unwrap();
    let req = h.models[0].id.clone();
    let mut steps: Vec<Value> = basin();
    steps.extend(stones.iter().map(|y| fill(*y,"minecraft:stone_bricks")));
    steps.push(fill(80,"minecraft:water"));
    let actions = if actor { json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]) } else { json!(steps) };
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":actions}).to_string()}),&corr).unwrap();
    h
}
#[test]
fn spout_without_both_pedestal_courses_is_replanned_before_dispatch() {
    for actor in [false,true] {
        for stones in [vec![],vec![78],vec![79]] {
            let h=run(&stones,actor);
            assert!(!h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")),"incomplete pedestal dispatched: {stones:?}, actor={actor}");
            let prompt: Value=serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            assert!(prompt["plan_validation_errors"][0]["reason"].as_str().unwrap().contains("fountain_spout_without_pedestal"),"{prompt}");
        }
    }
}
#[test]
fn spout_after_two_stone_courses_in_order_still_dispatches() {
    for actor in [false,true] {
        let h=run(&[78,79],actor);
        assert!(h.actions.iter().any(|a| matches!(a.capability.as_str(),"minecraft.act"|"actor.assign_program")));
    }
}

// ---- Review rework: execution-time and history behaviour -------------------
use craftmax_minecraft_product::BODY;
const CORR: &str = "cccccccccccccccccccccccccccccccc";
fn start(ops: &[&str]) -> MemoryHost { start_parcels(ops, false) }
fn start_parcels(ops: &[&str], parcels: bool) -> MemoryHost {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone fountain with a basin, central pedestal and water spout.",
        "advertised_ops":ops, "parcel_workers":parcels,
        "owner_snapshot_json":json!({"looking_at":{"x":296,"y":76,"z":8}}).to_string()
    }), CORR).unwrap();
    h
}
fn plan(h: &mut MemoryHost, steps: Vec<Value>) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"actions":steps}).to_string()}), CORR).unwrap();
}
fn receipt(h: &mut MemoryHost, result: Value) {
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,
        "outcome_json":json!({"source":"adapter","result":result}).to_string()}), CORR).unwrap();
}
/// Plan the sealed basin followed by `rest`, then receipt-confirm the five basin steps so later steps test only the pedestal.
fn plan_after_basin(h: &mut MemoryHost, rest: Vec<Value>) {
    let mut steps = basin(); steps.extend(rest);
    plan(h, steps);
    for _ in 0..5 { receipt(h, ok()); }
}
fn receipt_for(h: &mut MemoryHost, id: String, result: Value) {
    h.event(BODY, "body.receipt", json!({"action_id":id,
        "outcome_json":json!({"source":"adapter","result":result}).to_string()}), CORR).unwrap();
}
fn acts(h: &MemoryHost) -> Vec<Value> {
    h.actions.iter().filter(|a| a.capability == "minecraft.act").map(|a| json!(format!("{:?}", a.args))).collect()
}
fn ok() -> Value { json!({"status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":299,"y":78,"z":11},"to":"minecraft:stone_bricks"}]}}) }
fn skipped() -> Value { json!({"status":"done","code":"area_filled","evidence":{"changed":[],"skipped":[{"pos":{"x":299,"y":79,"z":11},"code":"occupied"}]}}) }
fn last_error(h: &MemoryHost) -> String {
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    prompt["plan_validation_errors"].to_string()
}
fn water_dispatched(h: &MemoryHost) -> bool { acts(h).iter().any(|a| a.to_string().contains("water")) }

#[test]
fn confirmed_overwrite_invalidates_pedestal_between_plans() {
    let mut h = start(&["mc.fill_area"]);
    plan_after_basin(&mut h, vec![fill(78, "minecraft:stone_bricks"), fill(79, "minecraft:stone_bricks")]);
    receipt(&mut h, ok());
    receipt(&mut h, ok());
    let mut glass = fill(79, "minecraft:glass");
    let mut args: Value = serde_json::from_str(glass["args_json"].as_str().unwrap()).unwrap();
    args["mode"] = json!("overwrite");
    glass["args_json"] = json!(args.to_string());
    plan(&mut h, vec![glass]);
    receipt(&mut h, ok());
    plan(&mut h, vec![fill(80, "minecraft:water")]);
    assert!(!water_dispatched(&h), "stale stone proof survived a confirmed glass overwrite");
    assert!(last_error(&h).contains("fountain_spout_without_pedestal"), "{}", last_error(&h));
}

#[test]
fn skipped_pedestal_fill_blocks_queued_water_at_dispatch() {
    let mut h = start(&["mc.fill_area"]);
    plan_after_basin(&mut h, vec![fill(78, "minecraft:stone_bricks"), fill(79, "minecraft:stone_bricks"), fill(80, "minecraft:water")]);
    receipt(&mut h, ok());
    receipt(&mut h, skipped());
    assert!(!water_dispatched(&h), "water released over a skipped pedestal course");
    assert!(last_error(&h).contains("fountain_spout_without_pedestal"), "{}", last_error(&h));
}

#[test]
fn parcel_spout_rechecks_skipped_pedestal_before_group_dispatch() {
    for support in [false, true] {
        let mut h = start_parcels(&["mc.fill_area"], true);
        // Same X/Z serializes the pedestal; the disjoint strip can parcel with
        // the water only after both pedestal receipts have returned.
        let strip = json!({"skill":"fill_area","args_json":json!({"x":302,"x2":302,"y":79,"y2":79,"z":11,"z2":11,"block":"minecraft:stone_bricks"}).to_string()});
        plan(&mut h, [basin(), vec![fill(78,"minecraft:stone_bricks"), fill(79,"minecraft:stone_bricks"), strip, fill(80,"minecraft:water")]].concat());
        let mut done = std::collections::HashSet::new();
        for _ in 0..20 {
            let pending: Vec<(String, String)> = h.actions.iter().filter(|a| a.capability == "minecraft.act" && !done.contains(&a.id)).map(|a| (a.id.clone(), format!("{:?}", a.args))).collect();
            if pending.is_empty() { break; }
            for (id, args) in pending {
                done.insert(id.clone());
                let pedestal79 = args.contains("\\\"x\\\":299") && args.contains("\\\"y\\\":79") && args.contains("stone_bricks");
                receipt_for(&mut h, id, if pedestal79 && !support { skipped() } else { ok() });
            }
        }
        assert_eq!(water_dispatched(&h), support, "support={support}: {}", last_error(&h));
        if !support { assert!(last_error(&h).contains("fountain_spout_without_pedestal"), "{}", last_error(&h)); }
    }
}

#[test]
fn confirmed_pedestal_still_releases_queued_water() {
    let mut h = start(&["mc.fill_area"]);
    plan_after_basin(&mut h, vec![fill(78, "minecraft:stone_bricks"), fill(79, "minecraft:stone_bricks"), fill(80, "minecraft:water")]);
    receipt(&mut h, ok());
    receipt(&mut h, ok());
    assert!(water_dispatched(&h));
}

#[test]
fn multi_cell_elevated_water_needs_pedestal_under_every_cell() {
    let wide = |x2: i64| json!({"skill":"fill_area","args_json":json!({"x":299,"x2":x2,"y":80,"y2":80,"z":11,"z2":11,"block":"minecraft:water"}).to_string()});
    let stone = |y: i64| json!({"skill":"fill_area","args_json":json!({"x":299,"x2":300,"y":y,"y2":y,"z":11,"z2":11,"block":"minecraft:stone_bricks"}).to_string()});
    let mut h = start(&["mc.fill_area"]);
    plan(&mut h, [basin(), vec![wide(300)]].concat());
    assert!(!water_dispatched(&h) && last_error(&h).contains("fountain_spout_without_pedestal"));
    let mut h = start(&["mc.fill_area"]);
    plan(&mut h, [basin(), vec![fill(78, "minecraft:stone_bricks"), fill(79, "minecraft:stone_bricks"), wide(300)]].concat());
    for _ in 0..7 { if h.actions.iter().any(|a| a.capability == "minecraft.act") { receipt(&mut h, ok()); } }
    assert!(!water_dispatched(&h) && last_error(&h).contains("fountain_spout_without_pedestal"), "one-cell pedestal must not cover two water cells");
    let mut h = start(&["mc.fill_area"]);
    plan(&mut h, [basin(), vec![stone(78), stone(79), wide(300)]].concat());
    for _ in 0..7 { receipt(&mut h, ok()); }
    assert!(water_dispatched(&h), "{}", last_error(&h));
}

#[test]
fn zero_removal_clear_keeps_pedestal_proof_but_real_removal_drops_it() {
    let clear = json!({"skill":"clear_area","args_json":json!({"x":299,"x2":299,"y":78,"y2":79,"z":11,"z2":11,"floor_y":77}).to_string()});
    for (removed, expect_water) in [(0u64, true), (2u64, false)] {
        let mut h = start(&["mc.fill_area", "mc.clear_area"]);
        plan(&mut h, basin());
        for _ in 0..5 { receipt(&mut h, ok()); }
        plan(&mut h, vec![json!({"skill":"build_plan","args_json":json!({"steps":[
            fill(78, "minecraft:stone_bricks"), fill(79, "minecraft:stone_bricks"), clear.clone()]}).to_string()})]);
        let id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
        let ev = json!({"completed_steps":3,"completed_plan_steps":3,"completed_cells":2 + removed,"removed_cells":removed,"skipped":[]});
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"actor","result":{"status":"done","evidence":ev}}).to_string()}), CORR).unwrap();
        plan(&mut h, vec![fill(80, "minecraft:water")]);
        assert_eq!(water_dispatched(&h), expect_water, "removed={removed}: {}", last_error(&h));
    }
}

#[test]
fn vertical_water_column_crossing_spout_height_is_refused() {
    let col = json!({"skill":"fill_area","args_json":json!({"x":299,"x2":299,"y":79,"y2":80,"z":11,"z2":11,"block":"minecraft:water"}).to_string()});
    let mut h = start(&["mc.fill_area"]);
    plan(&mut h, [basin(), vec![col]].concat());
    assert!(!water_dispatched(&h) && last_error(&h).contains("fountain_spout_without_pedestal"), "{}", last_error(&h));
}
