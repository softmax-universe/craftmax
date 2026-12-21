mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER};
use serde_json::{Value, json};

fn decide(h: &mut MemoryHost, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), &"1".repeat(32)).unwrap();
}
#[test]
fn successful_round_resets_validation_streak_but_consecutive_errors_still_abort() {
    let mut h = MemoryHost::default(); h.request();
    for x in 0..4 {
        let before = h.models.len();
        decide(&mut h, json!({"action":{"skill":"unknown","args_json":"{}"}}));
        assert_eq!(h.models.len(), before+1);
        decide(&mut h, json!({"action":{"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()}}));
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&"1".repeat(32)).unwrap();
        assert_eq!(h.models.len(), before+2);
    }
    for i in 0..3 {
        let before = h.models.len();
        decide(&mut h, json!({"action":{"skill":"unknown","args_json":"{}"}}));
        assert_eq!(h.models.len(), before + usize::from(i < 2));
    }
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["status"].as_text(), Some("refused"));
}
#[test]
fn legacy_wal_tombstones_deserialize() {
    let mut h = MemoryHost::default();
    let legacy = json!({
        "seen": {},
        "requests": [],
        "observation": null,
        "active": null,
        "surprises": [],
        "learned": [{"id": "learned_old", "description": "legacy", "steps": [{"skill": "goto", "args_json": "{}"}]}],
        "factory_trial": ["learned_old", null],
        "settled": null
    });
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&legacy).unwrap());
    h.event(craftmax_minecraft_product::USER, "user.request", json!({"intent": "Check inventory"}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.len(), 1);
}
#[test]
fn manifest_binds_every_handled_event() {
    let manifest: Value = serde_json::from_str(include_str!("../manifest.json")).unwrap();
    let source = include_str!("../src/lib.rs");
    for event in ["user.steer", "body.not_dispatched"] {
        assert!(source.contains(&format!("\"{event}\"")));
        assert!(manifest["subscriptions"].as_array().unwrap().contains(&json!(event)));
    }
}
#[test]
fn query_field_diagnostics_reach_first_retry_and_corrected_plan_dispatches() {
    for (args, expected) in [
        (json!({"what":"heightmap","center":{"x":-11,"z":30},"pad_width":14,"pad_depth":24,"prefer":"dry","avoid_crafted":true}),
         "heightmap.pad_depth=24 out of range 1..=16"),
        (json!({"what":"heightmap","pad_width":0}), "heightmap.pad_width=0 out of range 1..=16"),
        (json!({"what":"heightmap","pad_depth":"24"}), "heightmap.pad_depth=\"24\" must be an integer in 1..=16"),
        (json!({"what":"heightmap","radius":13}), "heightmap.radius=13 out of range 1..=12"),
        (json!({"what":"heightmap","center":{"x":30000001,"z":0}}), "heightmap.center.x=30000001 out of range"),
        (json!({"what":"can_reach","to":{"x":0,"y":70,"z":0},"max_steps":513}), "can_reach.max_steps=513 out of range 16..=512"),
    ] {
        let mut h = MemoryHost::default(); h.request();
        let before = h.actions.len();
        decide(&mut h, json!({"action":{"skill":"query","args_json":args.to_string()}}));
        assert_eq!(h.models.len(), 2);
        assert_eq!(h.actions.len(), before, "invalid geometry must not dispatch");
        let prompt: Value = serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        let reason = prompt["plan_validation_errors"][0]["reason"].as_str().unwrap();
        assert!(reason.starts_with(&format!("skill query: {expected}")), "{reason}");
        assert!(reason.chars().count() <= 800);
        decide(&mut h, json!({"action":{"skill":"query","args_json":json!({"what":"heightmap","center":{"x":-11,"z":30},"pad_width":14,"pad_depth":16,"prefer":"dry","avoid_crafted":true}).to_string()}}));
        assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
    }
}

#[test]
fn heightmap_pad_boundaries_preserve_host_api() {
    use craftmax_minecraft_product::{Step, skill};
    for field in ["pad_width", "pad_depth"] {
        for n in [0, 1, 16, 17, 24] {
            let step = Step { skill: "query".into(), args_json: json!({"what":"heightmap",field:n}).to_string() };
            assert_eq!(skill(&step).is_ok(), (1..=16).contains(&n), "{field}={n}");
        }
    }
}

#[test]
fn excavation_clear_area_above_floor_is_rejected_with_guidance() {
    let mut h = MemoryHost::default();
    h.event(
        craftmax_minecraft_product::USER,
        "user.request",
        json!({"intent": "Dig a 4 x 4 hole here seven levels deep", "advertised_ops": ["mc.clear_area"]}),
        &"1".repeat(32),
    ).unwrap();
    let before = h.actions.len();
    // Air-above-ground box (y=87..93) with floor_y=79 must be rejected before dispatch.
    decide(&mut h, json!({
        "action": {
            "skill": "clear_area",
            "args_json": json!({"x":-29,"y":87,"z":-3,"x2":-26,"y2":93,"z2":0,"floor_y":79}).to_string()
        }
    }));
    assert_eq!(h.actions.len(), before, "air-above-floor excavation must not dispatch");
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = prompt["plan_validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("clear_area_above_floor") && reason.contains("Set y=80"), "{reason}");

    // Corrected box (y=80..86, floor_y=79) dispatches cleanly.
    decide(&mut h, json!({
        "action": {
            "skill": "clear_area",
            "args_json": json!({"x":-29,"y":80,"z":-3,"x2":-26,"y2":86,"z2":0,"floor_y":79}).to_string()
        }
    }));
    assert_eq!(h.actions.len(), before + 1);
}

#[test]
fn clear_area_above_floor_does_not_false_positive_on_whole_or_despite() {
    for intent in ["Clear the whole hill", "Despite the rain clear the canopy"] {
        let mut h = MemoryHost::default();
        h.event(
            craftmax_minecraft_product::USER,
            "user.request",
            json!({"intent": intent, "advertised_ops": ["mc.clear_area"]}),
            &"1".repeat(32),
        ).unwrap();
        let before = h.actions.len();
        decide(&mut h, json!({
            "action": {
                "skill": "clear_area",
                "args_json": json!({"x":0,"y":72,"z":0,"x2":4,"y2":78,"z2":4,"floor_y":63}).to_string()
            }
        }));
        assert_eq!(h.actions.len(), before + 1, "should not reject '{intent}'");
    }
}

#[test]
fn clear_no_progress_rejects_multi_parcel_zero_repeat_and_allows_skipped_retry() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        craftmax_minecraft_product::USER,
        "user.request",
        json!({"intent": "Clear this spot", "advertised_ops": ["mc.clear_area"]}),
        &corr,
    ).unwrap();
    let box_args = json!({"x":-29,"y":87,"z":-3,"x2":-26,"y2":93,"z2":0,"floor_y":79});
    decide(&mut h, json!({"action": {"skill": "clear_area", "args_json": box_args.to_string()}}));
    let a1 = h.actions.last().unwrap().id.clone();
    // 1) Non-complete receipt (skipped out_of_reach): retrying the same box MUST be allowed.
    h.event(
        craftmax_minecraft_product::BODY,
        "body.receipt",
        json!({"action_id": a1, "outcome_json": json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed_cells":0,"removed_cells":0,"skipped":[{"code":"out_of_reach","pos":{"x":-29,"y":87,"z":-3}}]}}}).to_string()}),
        &corr,
    ).unwrap();
    let before_retry = h.actions.len();
    decide(&mut h, json!({"action": {"skill": "clear_area", "args_json": box_args.to_string()}}));
    assert_eq!(h.actions.len(), before_retry + 1, "skipped out_of_reach clear must be retryable");

    // 2) Complete receipt with removed_cells=0 and multi-parcel removals: verbatim repeat MUST be rejected.
    let a2 = h.actions.last().unwrap().id.clone();
    h.event(
        craftmax_minecraft_product::BODY,
        "body.receipt",
        json!({"action_id": a2, "outcome_json": json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed_cells":0,"removed_cells":0,"removals":[{"x":-29,"y":87,"z":-3,"x2":-26,"y2":90,"z2":0,"floor_y":79}]}}}).to_string()}),
        &corr,
    ).unwrap();
    let before_dup = h.actions.len();
    decide(&mut h, json!({"action": {"skill": "clear_area", "args_json": box_args.to_string()}}));
    assert_eq!(h.actions.len(), before_dup, "verbatim completed=0 multi-parcel clear must be rejected");
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = prompt["plan_validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("clear_no_progress"), "{reason}");
}
