//! Offline receipt-backed Minecraft memory regression; not live curriculum proof.
use craftmax_minecraft_product::{BODY, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn interrupted_hallway_fill_retains_confirmed_partial_build() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a hallway","advertised_ops":["mc.fill_area"]}), &"1".repeat(32)).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req, json!({"skill":"fill_area","args_json":json!({"x":390,"y":78,"z":8,"x2":392,"y2":78,"z2":8,"block":"minecraft:oak_planks"}).to_string()}));
    let flight = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"failed","code":"interrupted","evidence":{"changed":[{"pos":{"x":390,"y":78,"z":8},"from":"minecraft:air","to":"minecraft:oak_planks"}]}}}).to_string()}), &"1".repeat(32)).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["memory_context"]["world"]["builds"][0]["materials"], json!(["minecraft:oak_planks"]));
}

#[test]
fn confirmed_build_survives_new_turn_without_host_memory() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(&req, json!({"skill":"place","args_json":json!({"x":1,"y":70,"z":0,"block":"minecraft:cobblestone"}).to_string()}));
    let flight = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"changed":[{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:cobblestone"}]}}}).to_string()}), &"1".repeat(32)).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req, Value::Null);
    h.event(
        USER,
        "user.request",
        json!({"intent":"tell a story about what we built"}),
        &"2".repeat(32),
    )
    .unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(
        state["active"]["memory_context"]["world"]["builds"][0]["materials"],
        json!(["minecraft:cobblestone"])
    );
    let prompt = h.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(prompt.contains("minecraft:cobblestone"));
}
