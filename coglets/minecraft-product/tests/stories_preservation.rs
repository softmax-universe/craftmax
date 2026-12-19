//! #1242: prompt-contract replay of the extension request whose structure query returned
//! found:false. The before scan had no cottage; later broad clears left no enclosed rooms.
//! This checks source guidance delivered to the planner, not live inference/Fabric acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{json, Value};

#[test]
fn extension_prompt_requires_observed_base_and_localized_clearing() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({
        "intent":"Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.",
        "play_profile":"creative-sandbox",
        "owner_snapshot_json":json!({"pos":{"x":388.5,"y":77,"z":8.5},
            "looking_at":{"x":392,"y":76,"z":8,"block":"minecraft:stone","face":"up"}}).to_string()
    }), &"a".repeat(32)).unwrap();
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = prompt["architecture_guidance"].as_str().unwrap();
    for rule in [
        "Observe the existing building before extending it",
        "found:false is not an existing cottage",
        "report the missing base as unfinished",
        "Never apply new-site clear/level preparation to an extension",
        "Preserve lower-story walls, doors, windows, furniture and floors",
        "only the measured stair opening",
        "inspect all three floors",
    ] {
        assert!(
            guidance.contains(rule),
            "missing extension guidance: {rule}"
        );
    }
    assert!(
        !h.actions.iter().any(|a| a.capability == "minecraft.act"),
        "guidance does not grant construction authority"
    );
}

const CORR: &str = "25252525252525252525252525252525";
fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn query_structure(h: &mut MemoryHost, found: bool) {
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"query",
        "args_json":json!({"what":"structure","seed":{"x":392,"y":76,"z":8}}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    let evidence = if found {
        json!({"found":true,"block_count":300,"bounds":{"min":{"x":392,"y":77,"z":8},"max":{"x":397,"y":80,"z":12}},
            "materials":["minecraft:oak_planks"],"roof_y":80,"truncated":false,"what":"structure"})
    } else {
        json!({"found":false,"block_count":0,"bounds":null,"materials":[],"roof_y":null,"truncated":false,"what":"structure"})
    };
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"queried","evidence":evidence}}).to_string()}), CORR).unwrap();
}
fn world_acts(h: &MemoryHost) -> usize {
    h.actions.iter().filter(|a| matches!(a.capability.as_str(), "minecraft.act" | "actor.assign_program")).count()
}
fn clear_decision() -> Value {
    json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"clear_area","args_json":json!({
        "x":392,"y":78,"z":8,"x2":397,"y2":88,"z2":12,"floor_y":77}).to_string()}})
}
fn extension_host() -> MemoryHost {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Add 2 more stories to that cottage, with windows, furniture and stairs connecting all 3 floors.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
    h
}

/// #1242 replay: the structure query returned found:false (no cottage), then the planner dispatched a
/// site clear spanning y=78..88. That clear is refused with actionable feedback; with an observed
/// structure the same decision is not refused by this rule.
#[test]
fn stories_clear_refused_after_missing_structure_query_1242() {
    let mut h = extension_host();
    query_structure(&mut h, false);
    let acts = world_acts(&h);
    let models = h.models.len();
    plan(&mut h, clear_decision());
    assert_eq!(world_acts(&h), acts, "clear must not reach the world");
    assert_eq!(h.models.len(), models + 1, "planner must receive missing_base_clear feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("missing_base_clear"), "{reason}");

    // Positive control: with the cottage observed, the same clear is not refused and reaches the world.
    let mut h = extension_host();
    query_structure(&mut h, true);
    let acts = world_acts(&h);
    plan(&mut h, clear_decision());
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let text = state["active"]["validation_errors"].to_string();
    assert!(!text.contains("missing_base_clear"), "{text}");
    assert!(world_acts(&h) > acts, "allowed clear must dispatch: {text}");

    // A new construction (not an extension) is never blocked by this rule, even after found:false.
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a cottage with two upper stories and stairs.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
    query_structure(&mut h, false);
    let acts = world_acts(&h);
    plan(&mut h, clear_decision());
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(!state["active"]["validation_errors"].to_string().contains("missing_base_clear"));
    assert!(world_acts(&h) > acts, "new-site clear must dispatch: {}", state["active"]["validation_errors"]);
}
