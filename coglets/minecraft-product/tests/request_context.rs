//! Offline policy tests. Authored completions are not live-model evidence.
use craftmax_minecraft_product::{BODY, PLANNER, USER, is_confirmation};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;
fn prompt_json(h: &MemoryHost, i: usize) -> Value {
    serde_json::from_str(h.models[i].input["prompt"].as_text().unwrap()).unwrap()
}
const FIVE: &str = "Add another five stories to this house with windows and doors.";
#[test]
fn confirmation_turn_keeps_the_original_request_and_quantity_in_the_prompt() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":FIVE}),
        &"1".repeat(32),
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    // Pip asks a clarifying question and the first turn ends without an action.
    h.event(PLANNER, "model.result", json!({"request_id":req,
        "decision_json":json!({"reply":"Do you mean five more floors?","action":null}).to_string()}), &"1".repeat(32)).unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Yes, that's what I meant."}),
        &"2".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, 1);
    assert_eq!(p["owner_request"], "Yes, that's what I meant.");
    assert_eq!(p["active_request"], FIVE);
    assert_eq!(p["recent_user_requests"], json!([FIVE]));
    // The pin survives every later round of the same turn (receipt -> replan).
    let req = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"action":{"skill":"come","args_json":"{}"}}).to_string()}),
        &"2".repeat(32),
    )
    .unwrap();
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let done = json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":done}),
        &"2".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, 2);
    assert_eq!(p["active_request"], FIVE);
    assert!(
        p["instruction"]
            .as_str()
            .unwrap()
            .contains("active_request")
    );
}
#[test]
fn new_substantive_request_replaces_the_pinned_goal_and_confirmations_chain() {
    let mut h = MemoryHost::default();
    let turns = [
        (FIVE, "1"),
        ("Yes, that's what I meant.", "2"),
        ("yes please", "3"),
        ("Now build a stone tower", "4"),
        ("Yeah, exactly", "5"),
    ];
    let mut expected = vec![];
    for (i, (intent, c)) in turns.iter().enumerate() {
        h.event(
            USER,
            "user.request",
            json!({"intent":intent}),
            &c.repeat(32),
        )
        .unwrap();
        let p = prompt_json(&h, i);
        expected.push(p["active_request"].as_str().unwrap().to_owned());
        assert_eq!(
            p["recent_user_requests"].as_array().unwrap().len(),
            i.min(4)
        );
        let req = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,
            "decision_json":json!({"reply":"ok","action":null}).to_string()}),
            &c.repeat(32),
        )
        .unwrap();
    }
    assert_eq!(
        expected,
        [
            FIVE,
            FIVE,
            FIVE,
            "Now build a stone tower",
            "Now build a stone tower"
        ]
    );
    // The window is bounded to the most recent owner turns, oldest first.
    let p = prompt_json(&h, 4);
    assert_eq!(p["recent_user_requests"][0], FIVE);
    assert_eq!(p["recent_user_requests"][3], "Now build a stone tower");
    h.event(
        USER,
        "user.request",
        json!({"intent":"Make it taller"}),
        &"6".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, 5);
    assert_eq!(p["recent_user_requests"][0], "Yes, that's what I meant.");
    assert_eq!(p["recent_user_requests"].as_array().unwrap().len(), 4);
}
#[test]
fn confirmation_carries_grounding_and_receipts_but_new_goals_and_cancel_retire_them() {
    let mut h = MemoryHost::default();
    let first = "1".repeat(32);
    let snapshot = json!({"target":{"x":7,"y":70,"z":9}});
    h.event(
        USER,
        "user.request",
        json!({"intent":FIVE,"owner_snapshot_json":snapshot.to_string()}),
        &first,
    )
    .unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"action":{"skill":"come","args_json":"{}"}}).to_string()}), &first).unwrap();
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string()}), &first).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":"{\"action\":null,\"disposition\":\"needs_help\"}"}), &first).unwrap();
    for (i, intent) in [
        "Proceed.",
        "Please proceed",
        "Yes, please continue",
        "Build a new tower",
    ]
    .iter()
    .enumerate()
    {
        let corr = format!("{:032x}", i + 2);
        h.event(
            USER,
            "user.request",
            json!({"intent":intent,"owner_snapshot_json":"{}"}),
            &corr,
        )
        .unwrap();
        let p = prompt_json(&h, h.models.len() - 1);
        if i < 3 {
            assert_eq!(p["active_request"], FIVE);
            assert_eq!(p["command_owner_snapshot"], snapshot);
            assert!(
                p["adapter_receipts_json"][0]
                    .as_str()
                    .unwrap()
                    .contains("arrived")
            );
        } else {
            assert_eq!(p["command_owner_snapshot"], json!({}));
            assert_eq!(p["adapter_receipts_json"], json!([]));
        }
        let req = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":"{\"action\":null,\"disposition\":\"needs_help\"}"}), &corr).unwrap();
    }
    h.event(USER, "host.cancel", json!({}), &first).unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Yes"}),
        &"9".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, h.models.len() - 1);
    assert_eq!(p["command_owner_snapshot"], Value::Null);
    assert_eq!(p["adapter_receipts_json"], json!([]));
}
#[test]
fn legacy_active_job_recovers_goal_before_receipt_continuation() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let path = "/data/minecraft-product.json";
    let mut saved: Value = serde_json::from_slice(&h.files[path]).unwrap();
    for name in ["goal", "goal_snapshot", "goal_receipts", "recent_requests"] {
        saved.as_object_mut().unwrap().remove(name);
    }
    for name in ["active_request", "recent_user_requests"] {
        saved["active"].as_object_mut().unwrap().remove(name);
    }
    h.files
        .insert(path.into(), serde_json::to_vec(&saved).unwrap());
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}), &"1".repeat(32)).unwrap();
    let p = prompt_json(&h, 1);
    assert_eq!(p["active_request"], p["owner_request"]);
    assert!(
        p["active_request"]
            .as_str()
            .unwrap()
            .contains("come beside me")
    );
}
#[test]
fn running_job_persists_receipt_history_once() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}), &"1".repeat(32)).unwrap();
    let saved: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(saved["active"]["receipts"].as_array().unwrap().len(), 1);
    assert_eq!(saved["goal_receipts"], json!([]));
}
#[test]
fn confirmation_detection_is_conservative() {
    for yes in [
        "Yes, that's what I meant.",
        "yes",
        "Yeah exactly!",
        "Okay, go ahead",
        "Yes, that\u{2019}s what I meant",
        "sure thing",
        "Yes, that is what I meant, proceed.",
        "Yes, please continue",
        "Continue",
        "Sounds good.",
        "Alright, perfect",
    ] {
        assert!(is_confirmation(yes), "{yes}");
    }
    for no in [
        "Yes, build a castle",
        "come here",
        "",
        "Add five stories to the house",
        "no, that's not what I meant",
        "good tower please",
        "Sounds good, build a castle",
    ] {
        assert!(!is_confirmation(no), "{no}");
    }
}
#[test]
fn l1_requires_progress_tracking_and_never_stopping_before_all_counts_are_confirmed() {
    let mut h = MemoryHost::default();
    h.request();
    let p = prompt_json(&h, 0);
    let l1 = p["instruction"].as_str().unwrap();
    for needle in [
        "quantified or multi-part",
        "2/5 stories complete, starting story 3/5",
        "NEVER set action to null (without a nonempty actions batch) until every requested count and part is confirmed by done receipts",
    ] {
        assert!(l1.contains(needle), "L1 missing {needle:?}");
    }
    assert!(
        p["finish"]
            .as_str()
            .unwrap()
            .contains("all N parts confirmed by receipts")
    );
    assert!(
        p["active_request"]
            .as_str()
            .unwrap()
            .contains("come beside me")
    );
}

#[test]
fn planner_accepts_synthesized_goal_title_without_changing_action_authority() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"goal_title":"Stand beside the owner","thought":"0/1 moves complete",
            "action":{"skill":"come","args_json":"{}"}}).to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let accepted = h
        .actions
        .iter()
        .find(|a| a.capability == "product.thought")
        .unwrap();
    assert_eq!(
        accepted.args["goal_title"].as_text(),
        Some("Stand beside the owner")
    );
}
#[test]
fn rejected_decisions_cannot_publish_goal_or_progress() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req, "decision_json":json!({
        "goal_title":"Invented success", "thought":"5/5 complete",
        "action":{"skill":"uninstalled","args_json":"{}"}}).to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "product.thought"));
}
#[test]
fn cancellation_retires_goal_context_and_old_state_without_goal_fields_still_loads() {
    let mut h = MemoryHost::default();
    h.files.insert(
        "/data/minecraft-product.json".into(),
        json!({"seen":{},"requests":[],"observation":null,"active":null})
            .to_string()
            .into_bytes(),
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":FIVE}),
        &"1".repeat(32),
    )
    .unwrap();
    h.event(USER, "host.cancel", json!({}), &"1".repeat(32))
        .unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Yes"}),
        &"2".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, 1);
    assert_eq!(p["active_request"], "Yes");
    assert_eq!(p["recent_user_requests"], json!([]));
}
#[test]
fn l1_requires_clearing_obsolete_walls_before_expanding_a_footprint() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Enlarge these rooms"}),
        &"1".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, 0);
    let policy = p["instruction"].as_str().unwrap();
    assert!(policy.contains("enlarge rooms, move walls, or change the footprint"));
    assert!(policy.contains("first emit mc.clear_area"));
    assert!(policy.contains(
        "obsolete old walls and interior partitions before placing the expanded outer shell"
    ));
    assert!(policy.contains("Never wrap a new shell around old walls"));
    assert!(policy.contains("preserve unrelated structures and retained floors"));
}
#[test]
fn recent_builds_persist_across_subsequent_request_and_steer() {
    let mut h = MemoryHost::default();
    let c1 = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"pip build a house","advertised_ops":["mc.clear_area","mc.fill_area","mc.place"]}), &c1).unwrap();
    let req1 = h.models[0].id.clone();
    let plan = json!({"steps":[
        {"skill":"clear_area","args_json":json!({"x":-20,"y":89,"z":21,"x2":-10,"y2":97,"z2":31,"floor_y":88}).to_string()},
        {"skill":"fill_area","args_json":json!({"x":-18,"y":89,"z":23,"x2":-12,"y2":93,"z2":31,"block":"minecraft:oak_planks"}).to_string()},
        {"skill":"place","args_json":json!({"x":-15,"y":94,"z":27,"block":"minecraft:oak_stairs"}).to_string()}
    ]});
    h.event(PLANNER, "model.result", json!({"request_id":req1,"decision_json":json!({"action":{"skill":"build_plan","args_json":plan.to_string()},"disposition":"needs_help"}).to_string()}), &c1).unwrap();
    let aid = h
        .actions
        .iter()
        .rfind(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":aid,"outcome_json":json!({"source":"actor","result":{"status":"done","code":"build_plan_completed","evidence":{"completed_steps":3,"total_steps":3,"changed":[{"x":-15,"y":94,"z":27,"block":"minecraft:oak_stairs"}]}}}).to_string()}), &c1).unwrap();
    // Construction completion returns to Slow for its receipt-grounded final claim.
    let finish = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":finish,"decision_json":json!({"construction_required":true,"completion_requirements":[],"reply":"Built the house.","action":null,"disposition":"done"}).to_string()}), &c1).unwrap();

    let c2 = "2".repeat(32);
    h.event(USER, "user.request", json!({"intent":"pip clear all the area around the house 50x50 make it all flat","advertised_ops":["mc.clear_area","mc.fill_area"]}), &c2).unwrap();
    let p2 = prompt_json(&h, h.models.len() - 1);
    let builds = p2["memory_context"]["world"]["builds"].as_array().unwrap();
    assert_eq!(builds.len(), 1);
    assert_eq!(
        builds[0]["bounds"],
        json!({"min":{"x":-18,"y":89,"z":23},"max":{"x":-12,"y":94,"z":31}})
    );
    assert_eq!(builds[0]["floor_y"], 88);

    h.event(
        USER,
        "user.steer",
        json!({"text":"pip change it to 20x20 around the house"}),
        &c2,
    )
    .unwrap();
    let p3 = prompt_json(&h, h.models.len() - 1);
    let steered_builds = p3["memory_context"]["world"]["builds"].as_array().unwrap();
    assert_eq!(steered_builds.len(), 1);
    assert_eq!(
        steered_builds[0]["bounds"],
        json!({"min":{"x":-18,"y":89,"z":23},"max":{"x":-12,"y":94,"z":31}})
    );
}
fn memory_build(h: &mut MemoryHost, block: &str) {
    let corr = "1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Build a platform","advertised_ops":["mc.fill_area","mc.place","mc.clear_area"]}),&corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"action":{"skill":"fill_area","args_json":json!({"x":0,"y":1,"z":0,"x2":3,"y2":3,"z2":3,"block":block}).to_string()}}).to_string()}),&corr).unwrap();
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"changed":[{"pos":{"x":0,"y":1,"z":0},"from":"minecraft:air","to":block}]}}}).to_string()}),&corr).unwrap();
}
fn settle_memory(h: &mut MemoryHost, corr: &str) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"action":null,"disposition":"needs_help","reply":"Need owner input."}).to_string()}),corr).unwrap();
}
fn memory_clear(h: &mut MemoryHost, corr: &str, args: Value, evidence: Value) {
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let previous = state["active"]["correlation"].as_str().unwrap().to_owned();
    settle_memory(h, &previous);
    h.event(USER,"user.request",json!({"intent":"Demolish that","advertised_ops":["mc.clear_area","mc.place"],"memory_context_json":json!({"world":{"builds":[{"bounds":{"min":{"x":0,"y":1,"z":0},"max":{"x":3,"y":3,"z":3}},"materials":["minecraft:oak_planks"],"historical":true}]}}).to_string()}),corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"action":{"skill":"clear_area","args_json":args.to_string()}}).to_string()}),corr).unwrap();
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":evidence}}).to_string()}),corr).unwrap();
}
#[test]
fn demolition_requires_base_material_evidence_and_accumulates_split_footprints() {
    let mut h = MemoryHost::default();
    memory_build(&mut h, "minecraft:oak_planks");
    let base = json!({"x":0,"y":1,"z":0,"x2":0,"y2":4,"z2":3,"floor_y":0,"blocks":["minecraft:oak_planks"]});
    memory_clear(
        &mut h,
        &"2".repeat(32),
        base.clone(),
        json!({"completed_cells":0}),
    );
    assert_eq!(
        prompt_json(&h, h.models.len() - 1)["memory_context"]["world"]["builds"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    memory_clear(
        &mut h,
        &"3".repeat(32),
        base.clone(),
        json!({"completed_cells":12}),
    );
    assert_eq!(
        prompt_json(&h, h.models.len() - 1)["memory_context"]["world"]["builds"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let mut roof = base.clone();
    roof["x2"] = json!(3);
    roof["floor_y"] = json!(2);
    memory_clear(&mut h, &"4".repeat(32), roof, json!({"completed_cells":16}));
    assert_eq!(
        prompt_json(&h, h.models.len() - 1)["memory_context"]["world"]["builds"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let mut second = base;
    second["x"] = json!(1);
    second["x2"] = json!(1);
    memory_clear(
        &mut h,
        &"5".repeat(32),
        second,
        json!({"completed_cells":12}),
    );
    let p = prompt_json(&h, h.models.len() - 1);
    assert_eq!(p["memory_context"]["world"]["builds"], json!([]));
    // Caller-supplied stale memory is still filtered on a later wake with no surviving builds.
    settle_memory(&mut h, &"5".repeat(32));
    h.event(USER,"user.request",json!({"intent":"what remains?","memory_context_json":json!({"world":{"builds":[{"bounds":{"min":{"x":0,"y":1,"z":0},"max":{"x":3,"y":3,"z":3}}},{"note":"unkeyed"}]}}).to_string()}),&"6".repeat(32)).unwrap();
    assert_eq!(
        prompt_json(&h, h.models.len() - 1)["memory_context"]["world"]["builds"],
        json!([{"note":"unkeyed"}])
    );
}
#[test]
fn natural_tree_demolition_and_observed_material_to_air_evict() {
    for (block, evidence) in [
        ("minecraft:oak_log", json!({"completed_cells":48})),
        (
            "minecraft:oak_planks",
            json!({"changed":[{"pos":{"x":0,"y":1,"z":0},"from":"minecraft:oak_planks","to":"minecraft:air"}]}),
        ),
    ] {
        let mut h = MemoryHost::default();
        memory_build(&mut h, block);
        memory_clear(
            &mut h,
            &"2".repeat(32),
            json!({"x":0,"y":1,"z":0,"x2":3,"y2":4,"z2":3,"floor_y":0}),
            evidence,
        );
        assert_eq!(
            prompt_json(&h, h.models.len() - 1)["memory_context"]["world"]["builds"],
            json!([])
        );
    }
}
#[test]
fn legacy_recent_builds_migrate_and_new_placements_prune_tombstones() {
    let mut h = MemoryHost::default();
    memory_build(&mut h, "minecraft:oak_planks");
    let mut state: Value =
        serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    state["recent_builds"] = state["builds"].clone();
    state["builds"] = json!([]);
    state["evicted_builds"] = json!([[0, 3, 1, 3, 0, 3]]);
    h.files.insert(
        "/data/minecraft-product.json".into(),
        serde_json::to_vec(&state).unwrap(),
    );
    settle_memory(&mut h, &"1".repeat(32));
    h.event(
        USER,
        "user.request",
        json!({"intent":"inspect"}),
        &"2".repeat(32),
    )
    .unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state.get("recent_builds").is_none());
    assert_eq!(state["builds"].as_array().unwrap().len(), 1);
    // A confirmed replacement at the tombstoned location revalidates that footprint.
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":1,\"z\":0,\"block\":\"minecraft:stone\"}"}}).to_string()}),&"2".repeat(32)).unwrap();
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&"2".repeat(32)).unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["evicted_builds"], json!([]));
}
#[test]
fn request_nudge_retains_receipts_construction_and_gaze_without_model_error_restore() {
    let mut h = MemoryHost::default();
    memory_build(&mut h, "minecraft:oak_planks");
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":"invalid"}),
        &"1".repeat(32),
    )
    .unwrap();
    settle_memory(&mut h, &"1".repeat(32));
    h.event(USER,"user.request",json!({"intent":"You're not done","owner_snapshot_json":json!({"looking_at":{"x":0,"y":1,"z":0}}).to_string()}),&"2".repeat(32)).unwrap();
    let p = prompt_json(&h, h.models.len() - 1);
    assert_eq!(
        p["active_request"],
        "Build a platform — owner follow-up: You're not done"
    );
    assert_eq!(p["construction_required"], true);
    assert_eq!(p["adapter_receipts_json"].as_array().unwrap().len(), 1);
    settle_memory(&mut h, &"2".repeat(32));
    h.event(
        USER,
        "user.request",
        json!({"intent":"keep going","owner_snapshot_json":json!({"looking_at":null}).to_string()}),
        &"3".repeat(32),
    )
    .unwrap();
    let p = prompt_json(&h, h.models.len() - 1);
    assert_eq!(
        p["active_request"],
        "Build a platform — owner follow-up: keep going"
    );
    assert_eq!(p["command_owner_snapshot"]["looking_at"]["y"], 1);
}

#[test]
fn request_nudge_keeps_the_grounded_gaze_instead_of_the_half_built_structure() {
    // Curriculum L1 stone-fountain: the owner's follow-up nudge arrives while looking at
    // the half-built rim. Re-anchoring on it moves the fountain audit window up/sideways
    // so the rim lands on the audit's outer face ("build exceeds audit clearance").
    let mut h = MemoryHost::default();
    memory_build(&mut h, "minecraft:oak_planks");
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":"invalid"}),
        &"1".repeat(32),
    )
    .unwrap();
    settle_memory(&mut h, &"1".repeat(32));
    h.event(USER,"user.request",json!({"intent":"You're not done","owner_snapshot_json":json!({"looking_at":{"x":295,"y":76,"z":7}}).to_string()}),&"2".repeat(32)).unwrap();
    settle_memory(&mut h, &"2".repeat(32));
    h.event(USER,"user.request",json!({"intent":"You're not done","owner_snapshot_json":json!({"looking_at":{"block":"minecraft:stone_bricks","x":296,"y":77,"z":8}}).to_string()}),&"3".repeat(32)).unwrap();
    let p = prompt_json(&h, h.models.len() - 1);
    assert_eq!(
        p["command_owner_snapshot"]["looking_at"],
        json!({"x":295,"y":76,"z":7})
    );
}
