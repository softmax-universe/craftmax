//! Offline geometry/checkpoint proof, not live-world occupancy validation.
use craftmax_minecraft_product::{goal_memory::*, skill, Step, compact_receipts};
use serde_json::{json, Value};

fn compiled(steps: Value) -> Value {
    skill(&Step { skill: "build_plan".into(), args_json: json!({"steps":steps}).to_string() }).unwrap().1
}
fn apply(goals: &mut [GoalRecord], args: &Value, ok: bool, superseded: bool) {
    record_receipt(goals, "house", "actor.assign_program", &args.to_string(), superseded, ok,
        &json!({"result":{"status":if ok {"done"} else {"needs_help"},"code":"build_plan_completed"}}));
}
fn goals() -> Vec<GoalRecord> {
    let mut goals = Vec::new();
    open_goal(&mut goals, "house", "build", None, false);
    goals
}
fn place(id: &str, x: i64) -> Value {
    json!({"skill":"place","part_id":id,"args_json":{"x":x,"y":89,"z":-13,"block":"minecraft:glass"}})
}

// behavior: product.built-part-manifest
#[test]
fn macro_geometry_survives_receipt_summarization_checkpoint_and_followup() {
    let args = compiled(json!([
        {"skill":"hollow_box","part_id":"shell","args_json":{"x":-53,"y":88,"z":-13,
            "width":9,"depth":7,"height":5,"floor":"minecraft:stone","wall":"minecraft:stone",
            "roof":"minecraft:stone","clear_margin":2}},
        {"skill":"cut_opening","part_id":"door","args_json":{"x":-49,"y":89,"z":-13,"x2":-49,"y2":90,"z2":-13}},
        {"skill":"pitched_roof","part_id":"roof","args_json":{"x":-53,"y":93,"z":-13,
            "width":9,"depth":7,"ridge_axis":"x","overhang":1,"stair_block":"minecraft:oak_stairs","gable_block":"minecraft:oak_planks"}}
    ]));
    let mut g = goals();
    apply(&mut g, &args, true, false);
    assert_eq!(g[0].parts[0].bounds, [-53,88,-13,-45,92,-7]);
    assert_eq!(g[0].parts[0].skill, "hollow_box");
    assert_eq!(g[0].parts[1].bounds, [-49,89,-13,-49,90,-13]);
    assert_eq!(g[0].parts[1].block, None);
    assert_eq!(g[0].parts[2].skill, "pitched_roof");
    assert!(g[0].parts[2].bounds[0] < -53);
    let mut receipts = vec![json!({"op":"actor.assign_program","args_json":args.to_string(),
        "outcome":{"result":{"status":"done","code":"build_plan_completed"}}}).to_string(); 12];
    compact_receipts(&mut receipts);
    assert!(!receipts[0].contains("hollow_box"));
    let saved = serde_json::to_string(&g).unwrap();
    let mut restored: Vec<GoalRecord> = serde_json::from_str(&saved).unwrap();
    mark_completed(&mut restored, "house");
    open_goal(&mut restored, "edit", "taller windows", None, true);
    assert_eq!(restored[1].parts, g[0].parts);
    assert_eq!(prompt_ledger(&restored)["active"][0]["parts"][0]["bounds"], json!([-53,88,-13,-45,92,-7]));
    assert_ne!(g[0].bounds.unwrap(), g[0].parts[0].bounds);
}

#[test]
fn updates_replace_old_geometry_but_union_children_of_same_plan() {
    let mut g = goals();
    apply(&mut g, &compiled(json!([place("windows", -53), place("windows", -45)])), true, false);
    assert_eq!(g[0].parts.len(), 1);
    assert_eq!(g[0].parts[0].bounds, [-53,89,-13,-45,89,-13]);
    apply(&mut g, &compiled(json!([place("windows", -49)])), true, false);
    assert_eq!(g[0].parts.len(), 1);
    assert_eq!(g[0].parts[0].bounds, [-49,89,-13,-49,89,-13]);
    let prior = g[0].parts.clone();
    apply(&mut g, &compiled(json!([place("windows", 0)])), false, false);
    apply(&mut g, &compiled(json!([place("windows", 0)])), true, true);
    assert_eq!(g[0].parts, prior, "unconfirmed/superseded work is not built geometry");
}

#[test]
fn blueprint_geometry_is_recorded_after_compilation() {
    let args = compiled(json!([{"skill":"blueprint","part_id":"wall","args_json":{
        "x":0,"y":65,"z":0,"shape":"wall","block":"minecraft:stone",
        "size":{"x":5,"y":3,"z":1}}}]));
    assert_eq!(args["params"]["steps"][0]["op"], "mc.blueprint");
    let mut g = goals();
    apply(&mut g, &args, true, false);
    assert_eq!(g[0].parts.len(), 1);
    assert_eq!(g[0].parts[0].part_id, "wall");
    assert_eq!(g[0].parts[0].skill, "blueprint");
    assert_eq!(g[0].parts[0].block.as_deref(), Some("minecraft:stone"));
    assert_eq!(g[0].parts[0].bounds, [0,65,0,4,67,0]);
}

#[test]
fn explicit_ids_resembling_generated_ids_do_not_merge() {
    let mut unnamed = place("unused", 100);
    unnamed.as_object_mut().unwrap().remove("part_id");
    let args = compiled(json!([place("step-2", 0), unnamed]));
    let mut g = goals();
    apply(&mut g, &args, true, false);
    assert_eq!(g[0].parts.len(), 2);
    assert_eq!(g[0].parts[0].unnamed_step, None);
    assert_eq!(g[0].parts[1].unnamed_step, Some(2));
    assert_eq!(g[0].parts[0].bounds, [0,89,-13,0,89,-13]);
    assert_eq!(g[0].parts[1].bounds, [100,89,-13,100,89,-13]);
    let saved = serde_json::to_string(&g).unwrap();
    let restored: Vec<GoalRecord> = serde_json::from_str(&saved).unwrap();
    assert_eq!(restored[0].parts, g[0].parts);
    // A later explicit edit must replace only the explicit identity.
    apply(&mut g, &compiled(json!([place("step-2", 1)])), true, false);
    assert_eq!(g[0].parts.len(), 2);
    assert_eq!(g[0].parts[0].bounds, [100,89,-13,100,89,-13]);
    assert_eq!(g[0].parts[1].bounds, [1,89,-13,1,89,-13]);
}

#[test]
fn unnamed_macro_children_union_only_with_their_source_step() {
    let args = compiled(json!([
        {"skill":"hollow_box","args_json":{"x":0,"y":65,"z":0,
            "width":5,"depth":5,"height":3,"wall":"minecraft:stone",
            "floor":"minecraft:stone","roof":"minecraft:stone"}},
        {"skill":"place","args_json":{"x":100,"y":65,"z":0,"block":"minecraft:glass"}}
    ]));
    let mut g = goals();
    apply(&mut g, &args, true, false);
    assert_eq!(g[0].parts.len(), 2);
    assert_eq!(g[0].parts[0].unnamed_step, Some(1));
    assert_eq!(g[0].parts[0].bounds, [0,65,0,4,67,4]);
    assert_eq!(g[0].parts[1].unnamed_step, Some(2));
    assert_eq!(g[0].parts[1].bounds, [100,65,0,100,65,0]);
    // A repeated source-step identity replaces rather than accumulating geometry.
    apply(&mut g, &args, true, false);
    assert_eq!(g[0].parts.len(), 2);
}

#[test]
fn bounded_manifest_legacy_default_and_reload_normalization() {
    let mut g = goals();
    let mut legacy = serde_json::to_value(&g[0]).unwrap();
    legacy.as_object_mut().unwrap().remove("parts");
    assert!(serde_json::from_value::<GoalRecord>(legacy).unwrap().parts.is_empty());
    for i in 0..40 { apply(&mut g, &compiled(json!([place(&format!("window-{i}"), i)])), true, false); }
    assert!(g[0].parts.len() <= MAX_PARTS);
    assert!(serde_json::to_vec(&g[0].parts).unwrap().len() <= MAX_PARTS_BYTES);
    assert_eq!(g[0].parts.last().unwrap().part_id, "window-39");
    assert!(g[0].parts.iter().all(|p| p.part_id != "window-0"));
    let mut oversized = serde_json::to_value(&g[0]).unwrap();
    oversized["parts"] = json!(vec![g[0].parts[0].clone(); 100]);
    let restored: GoalRecord = serde_json::from_value(oversized).unwrap();
    assert_eq!(restored.parts.len(), 1);
}
