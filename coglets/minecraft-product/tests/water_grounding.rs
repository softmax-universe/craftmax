//! Authored offline prompt/receipt regressions, not live-model behavior evidence.
use craftmax_minecraft_product::{BODY, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}

#[test]
fn hovering_island_request_keeps_command_water_surface_ahead_of_seabed() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"pos":{"x":0.5,"y":117,"z":0.5},
        "looking_at":{"x":0,"y":45,"z":0,"block":"minecraft:gravel"},
        "fluid_hit":{"x":0,"y":62,"z":0,"block":"minecraft:water"},
        "water_surface":{"x":0.5,"y":63,"z":0.5}});
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a 20x20 island right here, where I'm looking",
        "owner_snapshot_json":snapshot.to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    let p = prompt(&h);
    assert_eq!(p["command_owner_snapshot"], snapshot);
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "command_owner_snapshot.water_surface",
        "else gaze/ground",
        "never owner.y - 1",
        "unless explicitly floating",
        "no diving/Y questions",
        "Keep command target",
    ] {
        assert!(instruction.contains(rule), "missing grounding rule: {rule}");
    }
}

#[test]
fn ground_query_waterline_survives_into_next_slow_round() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(
        &req,
        json!({"skill":"query","args_json":"{\"what\":\"ground\"}"}),
    );
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let evidence =
        json!({"what":"ground","ground":null,"water_surface_y":63.0,"sea_level":63,"seabed_y":45});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"queried","evidence":evidence}}).to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    let p = prompt(&h);
    let receipts = p["adapter_receipts_json"].as_array().unwrap();
    assert!(receipts.iter().any(|r| {
        let receipt: Value = serde_json::from_str(r.as_str().unwrap()).unwrap();
        receipt["outcome"]["result"]["evidence"] == evidence
    }));
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "query ground water_surface_y (voxel top)",
        "sea_level (metadata)",
        "seabed_y (not top)",
        "no diving/Y questions",
    ] {
        assert!(instruction.contains(rule), "missing waterline rule: {rule}");
    }
}
