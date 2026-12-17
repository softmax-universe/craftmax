//! Offline dispatch/receipt regression using the captured #878 bench footprint.
//! The fixture is a projection of a real Fabric run; replay is not fresh live inference.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
use std::collections::BTreeMap;

fn fixture() -> Value {
    serde_json::from_str(include_str!("fixtures/bench-live-878.json")).unwrap()
}
fn cells(v: &Value) -> BTreeMap<(i64, i64, i64), String> {
    v.as_array().unwrap().iter().map(|c| ((c["pos"]["x"].as_i64().unwrap(),
        c["pos"]["y"].as_i64().unwrap(), c["pos"]["z"].as_i64().unwrap()),
        c["block"].as_str().unwrap().to_owned())).collect()
}
// Independent footprint assertion: do not infer a complete seat from receipts/counts.
fn complete(m: &BTreeMap<(i64, i64, i64), String>) -> bool {
    let is = |x, y, z, b| m.get(&(x,y,z)).map(String::as_str) == Some(b);
    [247,250].iter().all(|&x| [7,8].iter().all(|&z| is(x,77,z,"minecraft:oak_log")))
        && (247..=250).all(|x| [7,8].iter().all(|&z| is(x,78,z,"minecraft:oak_planks")))
        && (247..=250).all(|x| is(x,79,8,"minecraft:oak_planks"))
}
fn start() -> (MemoryHost, String, Vec<Value>) {
    let f = fixture();
    let mut blocks = f["observation"]["scans"][1]["nonAir"].as_array().unwrap().clone();
    // Support before seat before back; authored decision replays the captured footprint.
    blocks.sort_by_key(|c| (c["pos"]["y"].as_i64().unwrap(),c["pos"]["x"].as_i64().unwrap(),c["pos"]["z"].as_i64().unwrap()));
    let mut h = MemoryHost::default();
    let corr = "6".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Build a wooden park bench here with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox","owner_snapshot_json":json!({"pos":{"x":244.5,"y":77,"z":8.5},
        "looking_at":{"x":248,"y":76,"z":8,"block":"minecraft:stone","face":"up"}}).to_string()}),&corr).unwrap();
    let req = h.models[0].id.clone();
    let steps: Vec<_> = blocks.iter().map(|c| json!({"skill":"place","args_json":json!({
        "x":c["pos"]["x"],"y":c["pos"]["y"],"z":c["pos"]["z"],"block":c["block"]}).to_string()})).collect();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"actions":steps}).to_string()}),&corr).unwrap();
    (h,corr,blocks)
}
#[test]
fn original_acquisition_matches_compact_replay_projection() {
    let script = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../scripts/check_bench_acquisition.py");
    assert!(std::process::Command::new("python3").arg(script).status().unwrap().success());
}
#[test]
fn captured_world_and_receipts_contain_complete_bench_not_missing_rear_seat() {
    let f = fixture();
    assert_eq!(f["gates"]["passed"],true);
    assert_eq!(f["observation"]["scans"][0]["nonAir"],json!([]));
    assert_eq!(f["observation"]["scans"][1]["cellCount"],550);
    let world = cells(&f["observation"]["scans"][1]["nonAir"]);
    assert!(complete(&world));
    let mut effects = BTreeMap::new();
    for receipt in f["receipts"].as_array().unwrap() {
        if receipt["result"]["status"] != "done" { continue; }
        if let Some(changes) = receipt["result"]["evidence"]["changed"].as_array() {
            for c in changes {
                assert_eq!(c["from"],"minecraft:air");
                let cell = json!([{"pos":c["pos"],"block":c["to"]}]);
                effects.extend(cells(&cell));
            }
        }
    }
    assert_eq!(effects,world,"adapter effects must match independently scanned world");
    let mut omitted_rear = world.clone();
    for x in 247..=250 { omitted_rear.remove(&(x,78,8)); }
    assert!(!complete(&omitted_rear),"#878: raised back cannot substitute for rear seat");
    for p in world.keys() {
        let mut missing = world.clone(); missing.remove(p);
        assert!(!complete(&missing),"missing required cell {p:?} must fail");
    }
}
#[test]
fn full_bench_batch_dispatches_every_cell_only_after_confirmed_receipt() {
    let (mut h,corr,blocks) = start();
    let mut confirmed = BTreeMap::new();
    for (i,c) in blocks.iter().enumerate() {
        let actions: Vec<_> = h.actions.iter().filter(|a| a.capability=="minecraft.act").collect();
        assert_eq!(actions.len(),i+1);
        assert_eq!(h.models.len(),1,"no completion before final receipt");
        let a = actions.last().unwrap();
        assert_eq!(a.args["op"].as_text(),Some("mc.place"));
        let wire: Value = serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
        assert_eq!(wire,json!({"x":c["pos"]["x"],"y":c["pos"]["y"],"z":c["pos"]["z"],"block":c["block"]}));
        let id = a.id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter",
            "result":{"status":"done","code":"placed"}}).to_string()}),&corr).unwrap();
        confirmed.extend(cells(&json!([c])));
    }
    assert!(complete(&confirmed));
    assert_eq!(h.models.len(),2,"inspect/refine only after complete receipt chain");
}
#[test]
fn refused_first_support_does_not_dispatch_remaining_seat_or_back() {
    let (mut h,corr,_) = start();
    let a = h.actions.iter().find(|a| a.capability=="minecraft.act").unwrap();
    let id = a.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"rejected","code":"not_in_claim"}}).to_string()}),&corr).unwrap();
    assert_eq!(h.actions.iter().filter(|a| a.capability=="minecraft.act").count(),1);
    assert_eq!(h.models.len(),2,"refusal returns to planner, not fabricated completion");
}
