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

#[test]
fn large_build_plan_surprise_and_steer_stay_under_prompt_byte_limit() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        craftmax_minecraft_product::USER,
        "user.request",
        json!({"intent":"Build a large stone hall","advertised_ops":["mc.place","mc.fill_area","mc.clear_area","mc.dig"]}),
        &corr,
    ).unwrap();
    let steps: Vec<Value> = (0..6).map(|i| {
        let cx = -20 + i * 2;
        json!({"skill":"cylinder","args_json":{"cx":cx,"y":86,"cz":0,"radius":10,"height":1,"block":"minecraft:cobblestone","hollow":true}})
    }).collect();
    decide(&mut h, json!({
        "construction_required": true,
        "completion_requirements": [],
        "action": {"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}
    }));
    let a = h.actions.iter().rfind(|a| a.capability == "actor.assign_program")
        .unwrap_or_else(|| {
            let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            panic!("no actor.assign_program dispatched; validation_errors={}", p["plan_validation_errors"]);
        })
        .id.clone();

    // Steering while a 256-step build_plan is in flight must not inline raw args_json into in_flight_action.
    h.event(craftmax_minecraft_product::USER, "user.steer", json!({"text":"keep going"}), &corr).unwrap();
    let steer_prompt_raw = h.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(steer_prompt_raw.len() < 116_000, "steer prompt was {} bytes", steer_prompt_raw.len());
    let steer_prompt: Value = serde_json::from_str(steer_prompt_raw).unwrap();
    let in_flight_len = steer_prompt["in_flight_action"].to_string().len();
    assert!(in_flight_len < 1024, "in_flight_action leaked raw build_plan: {in_flight_len} bytes");

    // Failed build_plan (!verified / interrupted) must compact args_json in both validation_errors and FULL_RECEIPTS without leaking fill_geometry.
    h.event(
        craftmax_minecraft_product::BODY,
        "body.receipt",
        json!({"action_id":a,"outcome_json":json!({"source":"actor","result":{"status":"failed","code":"interrupted","note":"occupied","evidence":{"completed":39,"completed_plan_steps":39,"skipped":[]}}}).to_string()}),
        &corr,
    ).unwrap();
    let raw_prompt = h.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(raw_prompt.len() < 116_000, "post-failure prompt overflowed: {} bytes", raw_prompt.len());
    let prompt: Value = serde_json::from_str(raw_prompt).unwrap();
    assert!(prompt["plan_validation_errors"].to_string().len() < 2048);
    let receipt_str = prompt["adapter_receipts_json"][0].as_str().unwrap();
    let receipt_val: Value = serde_json::from_str(receipt_str).unwrap();
    assert!(receipt_val.get("fill_geometry").is_none(), "fill_geometry leaked into prompt receipt");
    assert!(receipt_val["args_json"].as_str().unwrap().contains("\"summarized\":true"), "FULL_RECEIPTS build_plan was not compacted: {receipt_val}");

    // clear_area with a 16-entry blocks filter still preserves params across FULL_RECEIPTS for check_clear_no_progress.
    let blocks: Vec<String> = (0..16).map(|i| format!("minecraft:oak_planks_{i:02}_placeholder_long_block_name_padding_abcdef")).collect();
    let clear_args = json!({"x":-5,"y":86,"z":-5,"x2":5,"y2":96,"z2":5,"floor_y":85,"blocks":blocks});
    decide(&mut h, json!({"action":{"skill":"clear_area","args_json":clear_args.to_string()}}));
    let a2 = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(
        craftmax_minecraft_product::BODY,
        "body.receipt",
        json!({"action_id":a2,"outcome_json":json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed_cells":0,"removed_cells":0}}}).to_string()}),
        &corr,
    ).unwrap();
    let before = h.actions.len();
    decide(&mut h, json!({"action":{"skill":"clear_area","args_json":clear_args.to_string()}}));
    assert_eq!(h.actions.len(), before, "clear_no_progress broke after blocks compaction");

    // Bloated observation + memory_context + owner_snapshot + steer must trigger Tier 4 shedding,
    // keeping total prompt <= 124_000 while retaining kind/capabilities/state in observation_wire_json.
    let mut obs_host = MemoryHost::default();
    for prev in 0..6 {
        let pcorr = format!("{prev}{}", "9".repeat(31));
        obs_host.event(craftmax_minecraft_product::USER, "user.request", json!({"intent": format!("prior_{prev}_{}", "p".repeat(3500))}), &pcorr).unwrap();
        let pid = obs_host.models.last().unwrap().id.clone();
        obs_host.event(craftmax_minecraft_product::PLANNER, "model.result", json!({"request_id": pid, "decision_json": json!({"construction_required": false, "reply": "Done.", "disposition": "done"}).to_string()}), &pcorr).unwrap();
    }
    let long_req = format!("Build a stone tower {}", "a".repeat(3800));
    let big_mem = json!({"note": "m".repeat(15_500)}).to_string();
    let big_snap = json!({"looking_at":{"x":0,"y":64,"z":0,"block":"minecraft:stone"},"pad":"s".repeat(3800)}).to_string();
    let big_obs = json!({"method":"mc.state","params":{"data":{"kind":"allay","capabilities":{"moves":true},"state":{"pos":{"x":1,"y":70,"z":2}},"extra":"o".repeat(15_500)}}}).to_string();
    obs_host.event(craftmax_minecraft_product::WORLD, "world.observation", json!({"wire_json": big_obs}), &corr).unwrap();
    obs_host.event(craftmax_minecraft_product::USER, "user.request", json!({
        "intent": long_req,
        "memory_context_json": big_mem,
        "owner_snapshot_json": big_snap,
        "advertised_ops": ["mc.query", "mc.place", "mc.fill_area", "mc.clear_area", "mc.dig", "mc.follow", "mc.goto", "mc.blueprint"]
    }), &corr).unwrap();
    let blocks16 = [
        "minecraft:stone", "minecraft:cobblestone", "minecraft:oak_planks", "minecraft:spruce_planks",
        "minecraft:birch_planks", "minecraft:stone_bricks", "minecraft:bricks", "minecraft:glass",
        "minecraft:glass_pane", "minecraft:oak_stairs", "minecraft:spruce_stairs", "minecraft:oak_log",
        "minecraft:spruce_log", "minecraft:birch_log", "minecraft:oak_door", "minecraft:lantern",
    ];
    let req_names: Vec<Value> = (0..32).map(|i| json!({"name": format!("feature_section_{i}_{}", "x".repeat(48)), "any_of": blocks16})).collect();
    decide(&mut obs_host, json!({
        "thought": "y".repeat(150),
        "build_brief": "b".repeat(2000),
        "construction_required": true,
        "completion_requirements": req_names,
        "action": {"skill":"query","args_json":{"what":"ground"}}
    }));
    let act_id = obs_host.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    obs_host.event(craftmax_minecraft_product::USER, "user.steer", json!({"text": "s".repeat(4000)}), &corr).unwrap();
    obs_host.event(craftmax_minecraft_product::BODY, "body.receipt", json!({
        "action_id": act_id,
        "outcome_json": json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"ground","pad":"e".repeat(2000)}}}).to_string()
    }), &corr).unwrap();
    let bounded_raw = obs_host.models.last().unwrap().input["prompt"].as_text().unwrap();
    assert!(bounded_raw.len() <= 124_000, "bounded prompt exceeded 124_000: {}", bounded_raw.len());
    let bounded: Value = serde_json::from_str(bounded_raw).unwrap();
    let kept_obs: Value = serde_json::from_str(bounded["observation_wire_json"].as_str().unwrap()).unwrap();
    assert_eq!(kept_obs["params"]["data"]["kind"], "allay");
    assert_eq!(kept_obs["params"]["data"]["state"]["pos"]["y"], 70);
}

#[test]
fn out_of_reach_zero_progress_build_plan_cannot_repeat_verbatim() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        craftmax_minecraft_product::USER,
        "user.request",
        json!({"intent": "Continue straight 5x5 tunnel", "advertised_ops": ["mc.clear_area", "mc.fill_area", "mc.goto", "mc.query"]}),
        &corr,
    ).unwrap();
    // >512 bytes compiled args_json so compact_evidence summarizes args_json immediately.
    let tunnel_plan = json!({
        "construction_required": true,
        "completion_requirements": [],
        "action":{"skill":"build_plan","args_json":json!({
            "name":"straight_tunnel_continue",
            "steps":[
                {"skill":"clear_area","part_id":"excavate","args_json":{"x":-4,"y":80,"z":53,"x2":0,"y2":84,"z2":68,"floor_y":79}},
                {"skill":"fill_area","part_id":"floor","args_json":{"x":-4,"y":79,"z":53,"x2":0,"y2":79,"z2":68,"block":"minecraft:stone_bricks"}},
                {"skill":"fill_area","part_id":"left","args_json":{"x":-4,"y":80,"z":53,"x2":-4,"y2":83,"z2":68,"block":"minecraft:stone_bricks"}},
                {"skill":"fill_area","part_id":"right","args_json":{"x":0,"y":80,"z":53,"x2":0,"y2":83,"z2":68,"block":"minecraft:stone_bricks"}},
                {"skill":"fill_area","part_id":"roof","args_json":{"x":-4,"y":84,"z":53,"x2":0,"y2":84,"z2":68,"block":"minecraft:stone_bricks"}}
            ]
        }).to_string()}
    });
    decide(&mut h, tunnel_plan.clone());
    let aid = h.actions.iter().rfind(|a| a.capability == "actor.assign_program")
        .unwrap_or_else(|| {
            let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            panic!("no actor.assign_program dispatched; validation_errors={}", p["plan_validation_errors"]);
        })
        .id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":aid,"outcome_json":json!({"source":"actor","result":{"status":"failed","code":"interrupted","note":"out_of_reach","evidence":{
            "completed_cells":0,
            "removed_cells":0,
            "completed_plan_steps":0,
            "removals":[{"step":0,"op":"mc.clear_area","args":{"x":-4,"y":80,"z":53,"x2":0,"y2":84,"z2":60,"floor_y":79},"removed_cells":0}],
            "changed":[]
        }}}).to_string()}),
        &corr,
    ).unwrap();
    let before = h.actions.len();
    decide(&mut h, tunnel_plan.clone());
    assert_eq!(h.actions.len(), before, "repeating compacted >512B zero-progress out_of_reach build_plan must not dispatch");
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(prompt["plan_validation_errors"].to_string().contains("out_of_reach_no_progress"), "got validation_errors={}", prompt["plan_validation_errors"]);

    // Inspecting query(voxel_projection) (even >3 FULL_RECEIPTS times) must not clear the guard against repeating the same unreachable bounds.
    for q in 0..4 {
        decide(&mut h, json!({"action":{"skill":"query","args_json":json!({"what":"voxel_projection","min":{"x":-4,"y":79,"z":52 + q},"max":{"x":0,"y":84,"z":60 + q}}).to_string()}}));
        let qid = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":qid,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"queried","evidence":{"what":"voxel_projection"}}}).to_string()}),
            &corr,
        ).unwrap();
    }
    let before_after_query = h.actions.len();
    decide(&mut h, tunnel_plan);
    assert_eq!(h.actions.len(), before_after_query, "intervening queries past FULL_RECEIPTS must not allow repeating unreachable build_plan");

    // Clearing the obstructing boundary closer to the body (z=52..68) is allowed.
    decide(&mut h, json!({
        "construction_required": true,
        "completion_requirements": [],
        "action":{"skill":"build_plan","args_json":json!({
            "name":"unblock_tunnel",
            "steps":[
                {"skill":"clear_area","part_id":"unblock","args_json":{"x":-4,"y":80,"z":52,"x2":0,"y2":84,"z2":68,"floor_y":79}}
            ]
        }).to_string()}
    }));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "actor.assign_program").count(), 2);
}

#[test]
fn out_of_reach_zero_progress_fill_area_cannot_repeat_verbatim() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        craftmax_minecraft_product::USER,
        "user.request",
        json!({"intent": "Line tunnel wall", "advertised_ops": ["mc.fill_area", "mc.goto"]}),
        &corr,
    ).unwrap();
    let fill_plan = json!({
        "construction_required": true,
        "completion_requirements": [],
        "action":{"skill":"build_plan","args_json":json!({
            "name":"line_tunnel_wall",
            "steps":[
                {"skill":"fill_area","args_json":{"x":-4,"y":79,"z":53,"x2":0,"y2":79,"z2":68,"block":"minecraft:stone_bricks"}},
                {"skill":"fill_area","args_json":{"x":0,"y":80,"z":53,"x2":0,"y2":83,"z2":68,"block":"minecraft:stone_bricks"}}
            ]
        }).to_string()}
    });
    decide(&mut h, fill_plan.clone());
    let aid = h.actions.iter().rfind(|a| a.capability == "actor.assign_program")
        .unwrap_or_else(|| {
            let p: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
            panic!("no actor.assign_program dispatched; validation_errors={}", p["plan_validation_errors"]);
        })
        .id.clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":aid,"outcome_json":json!({"source":"actor","result":{"status":"needs_help","code":"skipped_unreachable","evidence":{
            "completed_cells":0,
            "completed_plan_steps":0,
            "skipped_steps":2,
            "skipped_work":[{"op":"mc.fill_area","code":"out_of_reach","bounds":{"x":-4,"y":79,"z":53,"x2":0,"y2":79,"z2":60}}],
            "changed":[]
        }}}).to_string()}),
        &corr,
    ).unwrap();
    let before = h.actions.len();
    decide(&mut h, fill_plan);
    assert_eq!(h.actions.len(), before, "repeating multi-step zero-progress skipped_unreachable fill_area must not dispatch");
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(prompt["plan_validation_errors"].to_string().contains("out_of_reach_no_progress"), "got validation_errors={}", prompt["plan_validation_errors"]);
    // Leading with goto inside build_plan is allowed.
    decide(&mut h, json!({
        "construction_required": true,
        "completion_requirements": [],
        "action":{"skill":"build_plan","args_json":json!({
            "name":"approach_then_line",
            "steps":[
                {"skill":"goto","args_json":{"x":0,"y":80,"z":51}},
                {"skill":"fill_area","args_json":{"x":0,"y":80,"z":53,"x2":0,"y2":83,"z2":60,"block":"minecraft:stone_bricks"}}
            ]
        }).to_string()}
    }));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "actor.assign_program").count(), 2);
}
