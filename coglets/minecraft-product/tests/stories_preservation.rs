//! #1242: prompt-contract replay of the extension request whose structure query returned
//! found:false. The before scan had no cottage; later broad clears left no enclosed rooms.
//! This checks source guidance delivered to the planner, not live inference/Fabric acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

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
    assert!(
        prompt["output"]["preserve_existing"]
            .as_str()
            .is_some_and(|s| s.contains("true for extending"))
    );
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
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":decision.to_string()}),
        CORR,
    )
    .unwrap();
}
fn query_structure(h: &mut MemoryHost, found: bool) {
    plan(
        h,
        json!({"preserve_existing":true,"construction_required":true,"completion_requirements":[],"action":{"skill":"query",
        "args_json":json!({"what":"structure","seed":{"x":392,"y":76,"z":8}}).to_string()}}),
    );
    let id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let evidence = if found {
        json!({"found":true,"block_count":300,"bounds":{"min":{"x":392,"y":77,"z":8},"max":{"x":397,"y":80,"z":12}},
            "materials":["minecraft:oak_planks"],"roof_y":80,"truncated":false,"what":"structure"})
    } else {
        json!({"found":false,"block_count":0,"bounds":null,"materials":[],"roof_y":null,"truncated":false,"what":"structure"})
    };
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"queried","evidence":evidence}}).to_string()}),
        CORR,
    )
    .unwrap();
}
fn world_acts(h: &MemoryHost) -> usize {
    h.actions
        .iter()
        .filter(|a| {
            matches!(
                a.capability.as_str(),
                "minecraft.act" | "actor.assign_program"
            )
        })
        .count()
}
fn clear_box(x: i64, z: i64, x2: i64, z2: i64, y: i64, y2: i64, floor: i64) -> Value {
    json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"clear_area","args_json":json!({
        "x":x,"y":y,"z":z,"x2":x2,"y2":y2,"z2":z2,"floor_y":floor}).to_string()}})
}
fn clear_decision() -> Value {
    clear_box(392, 8, 397, 12, 78, 88, 77)
}
fn extension_host() -> MemoryHost {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Put two upper stories on that cottage with stairs connecting all 3 floors.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
    h
}
fn refusal(h: &MemoryHost) -> String {
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    state["active"]["validation_errors"].to_string()
}

/// #1242 replay: the structure query returned found:false (no cottage), then the planner dispatched a
/// site clear spanning y=78..88 over the queried seed. That clear is refused with actionable feedback
/// and never reaches the world.
#[test]
fn stories_clear_refused_after_missing_structure_query_1242() {
    let mut h = extension_host();
    query_structure(&mut h, false);
    let acts = world_acts(&h);
    let models = h.models.len();
    plan(&mut h, clear_decision());
    assert_eq!(world_acts(&h), acts, "clear must not reach the world");
    assert_eq!(
        h.models.len(),
        models + 1,
        "planner must receive missing_base_clear feedback"
    );
    assert!(
        refusal(&h).contains("missing_base_clear"),
        "{}",
        refusal(&h)
    );
}

/// With the cottage observed (x392..397, z8..12, y77..80) a clear over its whole footprint would
/// erase the lower story and is refused, while a localized stair opening and a clear above the
/// roof dispatch. No keyword in the request is involved.
#[test]
fn stories_clear_preserves_observed_cottage_1242() {
    let mut h = extension_host();
    query_structure(&mut h, true);
    let acts = world_acts(&h);
    plan(&mut h, clear_decision());
    assert_eq!(
        world_acts(&h),
        acts,
        "whole-footprint clear through the cottage must not reach the world"
    );
    assert!(
        refusal(&h).contains("preserve_existing_structure"),
        "{}",
        refusal(&h)
    );

    for (name, d) in [
        ("stair opening", clear_box(394, 9, 395, 10, 80, 82, 79)),
        ("above roof", clear_box(392, 8, 397, 12, 82, 88, 81)),
    ] {
        let mut h = extension_host();
        query_structure(&mut h, true);
        let acts = world_acts(&h);
        plan(&mut h, d);
        assert!(
            !refusal(&h).contains("preserve_existing_structure"),
            "{name}: {}",
            refusal(&h)
        );
        assert!(
            world_acts(&h) > acts,
            "{name} must dispatch: {}",
            refusal(&h)
        );
    }
}

/// Identical geometry is protected regardless of the user's phrasing.
#[test]
fn structure_preservation_is_not_keyword_routed_1242() {
    for intent in [
        "Add another floor to that cottage",
        "Extend this building",
        "Put two upper stories on that cottage with stairs connecting all 3 floors.",
    ] {
        for found in [false, true] {
            let mut h = MemoryHost::default();
            h.event(
                USER,
                "user.request",
                json!({"intent":intent,
                "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}),
                CORR,
            )
            .unwrap();
            query_structure(&mut h, found);
            let acts = world_acts(&h);
            plan(&mut h, clear_decision());
            assert_eq!(
                world_acts(&h),
                acts,
                "{intent}, found={found}: {}",
                refusal(&h)
            );
            assert!(
                refusal(&h).contains(if found {
                    "preserve_existing_structure"
                } else {
                    "missing_base_clear"
                }),
                "{intent}: {}",
                refusal(&h)
            );
        }
    }
}

/// Fresh construction that has not queried a structure keeps the new-site clear.
#[test]
fn new_construction_site_clear_unaffected_1242() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a cottage with two upper stories and stairs.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}),
        CORR,
    )
    .unwrap();
    let acts = world_acts(&h);
    plan(&mut h, clear_decision());
    assert!(
        world_acts(&h) > acts,
        "new-site clear must dispatch: {}",
        refusal(&h)
    );
}

/// The guard is scoped to a planner-declared preservation task: authorized demolition or a new
/// site after a terrain/structure query still clears.
#[test]
fn undeclared_or_demolition_clear_unaffected_1242() {
    for declared in [None, Some(false)] {
        for found in [false, true] {
            let mut h = extension_host();
            let mut q = json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"query",
                "args_json":json!({"what":"structure","seed":{"x":392,"y":76,"z":8}}).to_string()}});
            if let Some(d) = declared {
                q["preserve_existing"] = json!(d);
            }
            plan(&mut h, q);
            let id = h
                .actions
                .iter()
                .rfind(|a| a.capability == "minecraft.act")
                .unwrap()
                .id
                .clone();
            let evidence = if found {
                json!({"found":true,"block_count":300,"bounds":{"min":{"x":392,"y":77,"z":8},"max":{"x":397,"y":80,"z":12}},"what":"structure"})
            } else {
                json!({"found":false,"block_count":0,"bounds":null,"what":"structure"})
            };
            h.event(
                BODY,
                "body.receipt",
                json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
                "status":"done","code":"queried","evidence":evidence}}).to_string()}),
                CORR,
            )
            .unwrap();
            let acts = world_acts(&h);
            plan(&mut h, clear_decision());
            assert!(
                world_acts(&h) > acts,
                "declared={declared:?} found={found}: {}",
                refusal(&h)
            );
        }
    }
}

/// Structure evidence must survive receipt compaction: after more receipts than FULL_RECEIPTS the
/// whole-footprint clear is still refused while preserve_existing is declared.
#[test]
fn structure_evidence_survives_receipt_compaction_1242() {
    let mut h = extension_host();
    query_structure(&mut h, true);
    for i in 0..6 {
        plan(
            &mut h,
            json!({"preserve_existing":true,"construction_required":true,"completion_requirements":[],"action":{"skill":"query",
            "args_json":json!({"what":"voxel_projection","min":{"x":392,"y":77,"z":8},"max":{"x":397,"y":80+i,"z":12}}).to_string()}}),
        );
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"voxel_projection"}}}).to_string()}),
            CORR,
        )
        .unwrap();
    }
    let acts = world_acts(&h);
    plan(&mut h, clear_decision());
    assert_eq!(world_acts(&h), acts, "clear after compaction must not reach the world");
    assert!(refusal(&h).contains("preserve_existing_structure"), "{}", refusal(&h));
}

#[test]
fn pitched_roof_recolor_blocks_flat_cap_until_voxel_projection_inspected() {
    let mut h = MemoryHost::default();
    let corr = "b".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Make the roof red.",
            "play_profile": "creative-sandbox",
            "advertised_ops": ["mc.query", "mc.clear_area", "mc.fill_area", "mc.place"]
        }),
        &corr,
    )
    .unwrap();
    let q_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": q_id,
            "decision_json": json!({
                "preserve_existing": true,
                "construction_required": true,
                "completion_requirements": [{"name": "red roof", "any_of": ["minecraft:red_nether_brick_stairs", "minecraft:red_terracotta"]}],
                "action": {"skill": "query", "args_json": {"what": "structure", "seed": {"x": -67, "y": 99, "z": 6}, "floor_y": 90}}
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let struct_act = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({
            "action_id": struct_act,
            "outcome_json": json!({
                "source": "adapter",
                "result": {
                    "status": "done",
                    "code": "queried",
                    "evidence": {
                        "what": "structure",
                        "found": true,
                        "roof_y": 100,
                        "bounds": {"min": {"x": -70, "y": 96, "z": 3}, "max": {"x": -62, "y": 100, "z": 11}},
                        "materials": [{"block": "minecraft:oak_planks", "count": 41}, {"block": "minecraft:oak_stairs", "count": 72}]
                    }
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();

    // Push >= FULL_RECEIPTS unrelated queries so the structure receipt compacts.
    for i in 0..3 {
        let q = h.models.last().unwrap().id.clone();
        let args = json!({"what": "heightmap", "radius": 2 + i});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id": q, "decision_json": json!({"preserve_existing": true, "construction_required": true, "action": {"skill": "query", "args_json": args}}).to_string()}),
            &corr,
        )
        .unwrap();
        let aid = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id": aid, "outcome_json": json!({"source":"adapter","result":{"status":"done","evidence":{"what":"heightmap"}}}).to_string()}),
            &corr,
        )
        .unwrap();
    }

    // Blind multi-layer and eave-level flat fill_area overwrites over roof band y=96..=101 must STILL be refused locally after compaction.
    for (y, y2) in [(100, 100), (97, 98)] {
        let bad_plan_id = h.models.last().unwrap().id.clone();
        let acts_before = h.actions.iter().filter(|a| a.capability != "product.thought").count();
        h.event(
            PLANNER,
            "model.result",
            json!({
                "request_id": bad_plan_id,
                "decision_json": json!({
                    "preserve_existing": true,
                    "construction_required": true,
                    "action": {
                        "skill": "build_plan",
                        "args_json": {
                            "name": "flat_cap_attempt",
                            "steps": [{"skill": "fill_area", "args_json": {"x": -70, "y": y, "z": 3, "x2": -62, "y2": y2, "z2": 11, "block": "minecraft:red_terracotta", "mode": "overwrite"}}]
                        }
                    }
                }).to_string()
            }),
            &corr,
        )
        .unwrap();
        assert_eq!(h.actions.iter().filter(|a| a.capability != "product.thought").count(), acts_before);
        let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
        assert!(p["plan_validation_errors"].to_string().contains("roof_shape_uninspected"), "{}", p["plan_validation_errors"]);
    }

    // After inspecting voxel_projection (status: "done"), pitched_roof clears local restriction and dispatches cleanly.
    let proj_req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": proj_req,
            "decision_json": json!({
                "preserve_existing": true,
                "construction_required": true,
                "action": {"skill": "query", "args_json": {"what": "voxel_projection", "min": {"x": -70, "y": 96, "z": 3}, "max": {"x": -62, "y": 100, "z": 11}}}
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let proj_act = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id": proj_act, "outcome_json": json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"voxel_projection"}}}).to_string()}),
        &corr,
    )
    .unwrap();

    let good_req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": good_req,
            "decision_json": json!({
                "preserve_existing": true,
                "construction_required": true,
                "action": {
                    "skill": "build_plan",
                    "args_json": {
                        "steps": [
                            {"skill": "clear_area", "args_json": {"x": -70, "y": 96, "z": 3, "x2": -62, "y2": 100, "z2": 11, "floor_y": 95, "blocks": ["minecraft:oak_stairs"]}},
                            {"skill": "pitched_roof", "args_json": {"x": -69, "y": 96, "z": 4, "width": 7, "depth": 7, "ridge_axis": "x", "stair_block": "minecraft:red_nether_brick_stairs", "gable_block": "minecraft:red_nether_bricks", "overhang": 1}}
                        ]
                    }
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    assert!(h.actions.iter().any(|a| a.capability == "actor.assign_program"));
}

#[test]
fn cancelled_voxel_projection_does_not_satisfy_roof_inspection() {
    let mut h = MemoryHost::default();
    let corr = "c".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Make the roof red.",
            "play_profile": "creative-sandbox",
            "advertised_ops": ["mc.query", "mc.clear_area", "mc.fill_area", "mc.place"]
        }),
        &corr,
    )
    .unwrap();
    let q_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": q_id,
            "decision_json": json!({
                "preserve_existing": true,
                "construction_required": true,
                "completion_requirements": [{"name": "red roof", "any_of": ["minecraft:red_nether_brick_stairs", "minecraft:red_terracotta"]}],
                "action": {"skill": "query", "args_json": {"what": "structure", "seed": {"x": -67, "y": 99, "z": 6}, "floor_y": 90}}
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let struct_act = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({
            "action_id": struct_act,
            "outcome_json": json!({
                "source": "adapter",
                "result": {
                    "status": "done",
                    "code": "queried",
                    "evidence": {
                        "what": "structure",
                        "found": true,
                        "roof_y": 100,
                        "bounds": {"min": {"x": -70, "y": 96, "z": 3}, "max": {"x": -62, "y": 100, "z": 11}},
                        "materials": [{"block": "minecraft:oak_planks", "count": 41}, {"block": "minecraft:oak_stairs", "count": 72}]
                    }
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let proj_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id": proj_id, "decision_json": json!({"preserve_existing": true, "construction_required": true, "action": {"skill": "query", "args_json": {"what": "voxel_projection", "min": {"x": -70, "y": 96, "z": 3}, "max": {"x": -62, "y": 100, "z": 11}}}}).to_string()}),
        &corr,
    )
    .unwrap();
    let proj_act = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id": proj_act, "outcome_json": json!({"source":"adapter","result":{"status":"cancelled","evidence":{"what":"voxel_projection"}}}).to_string()}),
        &corr,
    )
    .unwrap();
    let bad_plan_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": bad_plan_id,
            "decision_json": json!({
                "preserve_existing": true,
                "construction_required": true,
                "action": {
                    "skill": "build_plan",
                    "args_json": {
                        "name": "flat_cap_attempt",
                        "steps": [{"skill": "fill_area", "args_json": {"x": -70, "y": 100, "z": 3, "x2": -62, "y2": 100, "z2": 11, "block": "minecraft:red_terracotta", "mode": "overwrite"}}]
                    }
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(p["plan_validation_errors"].to_string().contains("roof_shape_uninspected"), "{}", p["plan_validation_errors"]);
}

// behavior: product.live-rebuild-grounding
#[test]
fn explicit_rebuild_classification_resets_sticky_preservation() {
    let mut h = extension_host();
    query_structure(&mut h, true);
    let mut checkpoint = serde_json::from_slice::<Value>(&h.files["/data/minecraft-product.json"]).unwrap();
    checkpoint["active"]["intent"] = json!("Tear down and rebuild the whole building");
    checkpoint["active"]["active_request"] = checkpoint["active"]["intent"].clone();
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&checkpoint).unwrap());
    let acts = world_acts(&h);
    // A false preservation declaration alone still cannot defeat the sticky guard.
    let mut clear = clear_decision();
    clear["preserve_existing"] = json!(false);
    // Models send null for unused fields; it must parse and release nothing.
    clear["replace_existing"] = Value::Null;
    plan(&mut h, clear.clone());
    assert!(refusal(&h).contains("preserve_existing_structure"), "{}", refusal(&h));
    assert_eq!(world_acts(&h), acts);
    clear["replace_existing"] = json!(true);
    plan(&mut h, clear);
    assert!(world_acts(&h) > acts, "{}", refusal(&h));
    assert_eq!(serde_json::from_slice::<Value>(&h.files["/data/minecraft-product.json"]).unwrap()["active"]["preserve_existing"], false);
}

#[test]
fn rebuild_guidance_uses_memory_only_as_live_query_seed() {
    let mut h = extension_host();
    let prompt: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let text = prompt.to_string();
    for rule in ["seed hint", "evidence.bounds", "evidence.materials", "floor_y: bounds.min.y - 1", "found:false, truncated or unavailable", "replace_existing"] {
        assert!(text.contains(rule), "missing {rule}");
    }
    query_structure(&mut h, true);
    let acts = world_acts(&h);
    let mut clear = clear_decision();
    clear["replace_existing"] = json!(true);
    plan(&mut h, clear);
    assert_eq!(world_acts(&h), acts, "replacement must explicitly opt out of preservation");
    assert!(refusal(&h).contains("requires preserve_existing:false"));
}

#[test]
fn unrequested_clear_after_voxel_projection_refuses_wiping_partial_house() {
    let mut h = MemoryHost::default();
    let corr = "c".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent": "Build me a house", "play_profile": "creative-sandbox", "advertised_ops": ["mc.query", "mc.clear_area", "mc.fill_area", "mc.place"]}),
        &corr,
    ).unwrap();
    let model_id = |h: &MemoryHost| h.models.last().unwrap().id.clone();
    // 1. Place red walls and observe voxel_projection showing crafted blocks.
    let id = model_id(&h);
    h.event(PLANNER, "model.result", json!({"request_id": id, "decision_json": json!({
        "construction_required": true, "completion_requirements": [],
        "action": {"skill": "fill_area", "args_json": json!({"x":-64,"y":97,"z":9,"x2":-60,"y2":98,"z2":12,"block":"minecraft:red_concrete"}).to_string()}
    }).to_string()}), &corr).unwrap();
    let aid = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id": aid, "outcome_json": json!({"source":"adapter","result":{"status":"done","code":"area_filled","evidence":{"completed":80}}}).to_string()}), &corr).unwrap();
    let id = model_id(&h);
    h.event(PLANNER, "model.result", json!({"request_id": id, "decision_json": json!({
        "construction_required": true, "completion_requirements": [],
        "action": {"skill": "query", "args_json": json!({"what":"voxel_projection","min":{"x":-66,"y":97,"z":8},"max":{"x":-55,"y":104,"z":20}}).to_string()}
    }).to_string()}), &corr).unwrap();
    let qid = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id": qid, "outcome_json": json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"voxel_projection","legend":{".":"air","G":"minecraft:red_concrete","E":"minecraft:oak_planks"}}}}).to_string()}), &corr).unwrap();
    // 2. Unfiltered clear_area over the partially built footprint must be rejected.
    let before = world_acts(&h);
    let id = model_id(&h);
    h.event(PLANNER, "model.result", json!({"request_id": id, "decision_json": json!({
        "construction_required": true, "completion_requirements": [],
        "action": {"skill": "build_plan", "args_json": json!({"steps":[{"skill":"clear_area","args_json":{"x":-66,"y":97,"z":8,"x2":-55,"y2":104,"z2":20,"floor_y":96}}]}).to_string()}
    }).to_string()}), &corr).unwrap();
    assert_eq!(world_acts(&h), before);
    assert!(refusal(&h).contains("unrequested_rebuild_clear"), "{}", refusal(&h));
    // 3. Targeted material filter succeeds.
    let id = model_id(&h);
    h.event(PLANNER, "model.result", json!({"request_id": id, "decision_json": json!({
        "construction_required": true, "completion_requirements": [],
        "action": {"skill": "clear_area", "args_json": json!({"x":-66,"y":97,"z":8,"x2":-55,"y2":104,"z2":20,"floor_y":96,"blocks":["minecraft:oak_planks"]}).to_string()}
    }).to_string()}), &corr).unwrap();
    assert!(world_acts(&h) > before, "{}", refusal(&h));

    // 4. Demolition flow: actor clear_area -> voxel_projection -> follow-up clear_area must still be allowed.
    let mut demo = MemoryHost::default();
    let dcorr = "d".repeat(32);
    demo.event(USER, "user.request", json!({"intent":"Demolish this house","play_profile":"creative-sandbox","advertised_ops":["mc.query","mc.clear_area","mc.fill_area","mc.place"]}), &dcorr).unwrap();
    let did = demo.models.last().unwrap().id.clone();
    demo.event(PLANNER, "model.result", json!({"request_id": did, "decision_json": json!({"construction_required":false,"completion_requirements":[],"action":{"skill":"clear_area","args_json":json!({"x":-66,"y":97,"z":8,"x2":-55,"y2":104,"z2":20,"floor_y":96}).to_string()}}).to_string()}), &dcorr).unwrap();
    let cid = demo.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    demo.event(BODY, "body.receipt", json!({"action_id": cid, "outcome_json": json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed":23,"completed_cells":23}}}).to_string()}), &dcorr).unwrap();
    let did = demo.models.last().unwrap().id.clone();
    demo.event(PLANNER, "model.result", json!({"request_id": did, "decision_json": json!({"construction_required":false,"completion_requirements":[],"action":{"skill":"query","args_json":json!({"what":"voxel_projection","min":{"x":-66,"y":97,"z":8},"max":{"x":-55,"y":104,"z":20}}).to_string()}}).to_string()}), &dcorr).unwrap();
    let qid = demo.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    demo.event(BODY, "body.receipt", json!({"action_id": qid, "outcome_json": json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"voxel_projection","legend":{".":"air","G":"minecraft:red_concrete"}}}}).to_string()}), &dcorr).unwrap();
    let acts_before = world_acts(&demo);
    let did = demo.models.last().unwrap().id.clone();
    demo.event(PLANNER, "model.result", json!({"request_id": did, "decision_json": json!({"construction_required":false,"completion_requirements":[],"action":{"skill":"clear_area","args_json":json!({"x":-66,"y":97,"z":8,"x2":-55,"y2":104,"z2":20,"floor_y":96}).to_string()}}).to_string()}), &dcorr).unwrap();
    assert!(world_acts(&demo) > acts_before, "demolition clear must not be blocked: {}", refusal(&demo));
}
