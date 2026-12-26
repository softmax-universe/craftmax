//! Offline receipt-backed Minecraft memory regression; not live curriculum proof.
use craftmax_minecraft_product::{BODY, USER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn interrupted_hallway_fill_retains_confirmed_partial_build() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a hallway","advertised_ops":["mc.fill_area"]}),
        &"1".repeat(32),
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req, json!({"skill":"fill_area","args_json":json!({"x":390,"y":78,"z":8,"x2":392,"y2":78,"z2":8,"block":"minecraft:oak_planks"}).to_string()}));
    let flight = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"failed","code":"interrupted","evidence":{"changed":[{"pos":{"x":390,"y":78,"z":8},"from":"minecraft:air","to":"minecraft:oak_planks"}]}}}).to_string()}), &"1".repeat(32)).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(
        state["active"]["memory_context"]["world"]["builds"][0]["materials"],
        json!(["minecraft:oak_planks"])
    );
}

#[test]
fn stop_then_pivot_attributes_partial_build_to_origin() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a hallway","advertised_ops":["mc.fill_area"]}),
        &corr,
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req, json!({"skill":"fill_area","args_json":json!({"x":390,"y":78,"z":8,"x2":392,"y2":78,"z2":8,"block":"minecraft:oak_planks"}).to_string()}));
    let flight = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(USER, "user.steer", json!({"text":"Stop"}), &corr)
        .unwrap();
    h.event(
        USER,
        "user.steer",
        json!({"text":"What time is it?"}),
        &corr,
    )
    .unwrap();
    h.event(BODY,"body.receipt",json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"cancelled","evidence":{"changed":[{"pos":{"x":390,"y":78,"z":8},"from":"minecraft:air","to":"minecraft:oak_planks"}]}}}).to_string()}), &corr).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["builds"][0]["goal"], "Build a hallway");
    assert_eq!(state["active"]["active_request"], "What time is it?");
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

#[test]
fn planner_catalog_explains_fill_modes_and_protection() {
    let catalog: Value = serde_json::from_str(craftmax_minecraft_product::CATALOG).unwrap();
    let fill = catalog["skills"]
        .as_array()
        .unwrap()
        .iter()
        .find(|skill| skill["id"] == "fill_area")
        .unwrap();
    let description = fill["description"].as_str().unwrap().to_lowercase();
    for term in [
        "mode?",
        "replace_air",
        "replace_natural",
        "overwrite",
        "creative-only",
        "protected",
        "containers",
    ] {
        assert!(description.contains(term), "missing {term}");
    }
}

#[test]
fn superseded_undo_still_invalidates_imported_history() {
    undo_invalidates_imported_history(false, false);
}

#[test]
fn standalone_stop_undo_still_invalidates_imported_history() {
    undo_invalidates_imported_history(true, false);
}

#[test]
fn stop_then_pivot_preserves_cancelled_undo_memory() {
    undo_invalidates_imported_history(true, true);
}

fn undo_invalidates_imported_history(stop: bool, pivot: bool) {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Undo the last build",
        "advertised_ops":["mc.dig","mc.place","mc.goto"]}),
        &corr,
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.plan(&req, json!({"skill":"undo_last","args_json":"{}"}));
    let key = "/data/minecraft-product.json";
    let mut state: Value = serde_json::from_slice(&h.files[key]).unwrap();
    let bounds = json!({"min":{"x":1,"y":70,"z":0},"max":{"x":1,"y":70,"z":0}});
    state["active"]["memory_context"] = json!({"world":{"builds":[{"bounds":bounds}]}});
    state["active"]["flight"]["superseded"] = json!(true);
    let id = state["active"]["flight"]["id"].as_str().unwrap();
    h.files
        .insert(key.into(), serde_json::to_vec(&state).unwrap());
    let models = h.models.len();
    h.actions.clear();
    if stop {
        h.event(USER, "user.steer", json!({"text":"Stop"}), &corr)
            .unwrap();
    }
    if pivot {
        h.event(
            USER,
            "user.steer",
            json!({"text":"What time is it?"}),
            &corr,
        )
        .unwrap();
    }
    let receipt = json!({"source":"actor","result":{"status":"needs_help","code":"undo_last",
        "evidence":{"restored":1,"evict_bounds":bounds,"changed":[{"pos":bounds["min"],"to":"minecraft:air"}]}}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":id,"outcome_json":receipt.to_string()}),
        &corr,
    )
    .unwrap();
    let state: Value = serde_json::from_slice(&h.files[key]).unwrap();
    if pivot {
        assert_eq!(
            state["active"]["memory_context"]["world"]["builds"],
            json!([])
        );
        assert_eq!(h.models.len(), models + 2); // concierge routing + replacement planner
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    } else if stop {
        assert!(state["active"].is_null());
        assert_eq!(
            state["settled"]["memory_context"]["world"]["builds"],
            json!([])
        );
        assert_eq!(h.models.len(), models);
        let replies: Vec<_> = h
            .actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .map(|a| a.args["text"].as_text().unwrap())
            .collect();
        assert_eq!(replies, vec!["Stopping."]);
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
        // Every event reloads the checkpoint; a later turn must not reimport
        // the build invalidated by the confirmed partial undo.
        h.event(
            USER,
            "user.request",
            json!({"intent":"What is here?"}),
            &"2".repeat(32),
        )
        .unwrap();
        let reloaded: Value = serde_json::from_slice(&h.files[key]).unwrap();
        assert!(
            reloaded["active"]["memory_context"]["world"]["builds"]
                .as_array()
                .is_none_or(Vec::is_empty)
        );
        assert!(!reloaded["evicted_builds"].as_array().unwrap().is_empty());
    } else {
        assert_eq!(
            state["active"]["memory_context"]["world"]["builds"],
            json!([])
        );
    }
}
