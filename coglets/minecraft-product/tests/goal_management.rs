//! Offline checkpoint and reducer proof; not live Minecraft acceptance.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, goal_memory::*};
use serde_json::{json, Value};
const CORR: &str = "11111111111111111111111111111111";
fn state(h: &MemoryHost) -> Value { serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap() }
fn seed(h: &mut MemoryHost, s: &Value) { h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(s).unwrap()); }
fn plan(h: &mut MemoryHost, decision: Value) {
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn request(h: &mut MemoryHost) {
    h.event(USER, "user.request", json!({"intent":"Level the hill","advertised_ops":["mc.clear_area","mc.fill_area","mc.goto"]}), CORR).unwrap();
}
fn receipt(h: &mut MemoryHost, id: &str, result: Value) {
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":result}).to_string()}), CORR).unwrap();
}
fn area(x: i64) -> Value { json!({"x":x,"y":60,"z":0,"x2":x+19,"y2":80,"z2":19,"floor_y":64}) }
fn level(x: i64) -> Value { json!({"skill":"level_area","args_json":area(x).to_string()}) }
fn actor_id(h: &MemoryHost) -> String { h.actions.iter().rev().find(|a| a.capability == "actor.assign_program").unwrap().id.clone() }

#[test]
fn lifecycle_continuity_and_reverse_same_id_lookup() {
    let mut goals = Vec::new();
    open_goal(&mut goals, CORR, &"é".repeat(220), Some(&json!({"looking_at":{"x":1,"y":70,"z":2}})), false);
    assert_eq!(goals[0].intent.chars().count(), 200);
    assert_eq!(current_status(&goals, CORR), Some(GoalStatus::Active));
    let args = json!({"program":"level_area","params":area(0)}).to_string();
    record_receipt(&mut goals, CORR, "actor.assign_program", &args, false, false, &json!({"result":{"evidence":{"completed_cells":5}}}));
    modify_goal(&mut goals, CORR, "also the west edge", None);
    assert_eq!(goals[0].status, GoalStatus::Modified);
    assert_eq!(goals[0].floor_y, Some(64));
    assert_eq!(goals[0].bounds, Some([0,60,0,19,80,19]));
    assert_eq!(goals[0].failed_attempts, 0);
    mark_completed(&mut goals, CORR);
    modify_goal(&mut goals, CORR, "keep going", Some(&json!({"looking_at":null})));
    assert_eq!(goals[0].status, GoalStatus::Modified);
    assert_eq!(goals[0].target_pos, Some([1,70,2]));
    mark_completed(&mut goals, CORR);
    open_goal(&mut goals, "followup", "finish it", None, true);
    assert_eq!(goals[1].floor_y, Some(64));
    assert_eq!(goals[1].placed_cells, 5);
    modify_goal(&mut goals, "followup", "other edge", Some(&json!({"looking_at":{"x":9,"y":80,"z":2}})));
    assert_eq!(goals[1].target_pos, Some([9,80,2]));
    supersede_active(&mut goals, "followup", "build elsewhere", None);
    assert_eq!(goals[1].status, GoalStatus::Superseded);
    assert_eq!(goals[2].floor_y, None);
    assert_eq!(goals[2].bounds, None);
    for _ in 0..3 { record_receipt(&mut goals, "followup", "actor.assign_program", &args, false, false, &Value::Null); }
    assert_eq!(goals[1].attempts, 0);
    assert_eq!(goals[2].attempts, 3);
    let reason = should_stall(&goals, "followup").unwrap();
    mark_stalled(&mut goals, "followup", &reason);
    assert_eq!(current_status(&goals, "followup"), Some(GoalStatus::Stalled));
    modify_goal(&mut goals, "followup", "try again", None);
    assert!(should_stall(&goals, "followup").is_none());
    assert!(goals[2].stall_reason.is_none());
    mark_completed(&mut goals, "followup");
    assert_eq!(goals[2].status, GoalStatus::Completed);
    assert_eq!(goals[1].status, GoalStatus::Superseded);
    mark_cancelled(&mut goals, "followup");
    assert_eq!(current_status(&goals, "followup"), Some(GoalStatus::Cancelled));
}

#[test]
fn ring_history_receipt_shapes_and_superseded_receipt_noop() {
    let mut goals = Vec::new();
    for i in 0..20 { open_goal(&mut goals, &i.to_string(), "level", None, false); }
    assert_eq!(goals.len(), MAX_GOALS);
    assert_eq!(goals[0].id, "8");
    let before = serde_json::to_value(&goals).unwrap();
    record_receipt(&mut goals, "19", "actor.assign_program", "{}", true, false, &json!({"result":{"completed":999}}));
    assert_eq!(serde_json::to_value(&goals).unwrap(), before);
    let args = json!({"program":"build_plan","params":{"steps":[{"op":"mc.clear_area","args":area(2)}]}}).to_string();
    record_receipt(&mut goals, "19", "actor.assign_program", &args, false, false, &json!({"result":{"completed":4}}));
    record_receipt(&mut goals, "19", "mc.fill_area", &area(3).to_string(), false, true, &json!({"result":{"evidence":{"changed":[{},{}]}}}));
    assert_eq!(goals.last().unwrap().placed_cells, 6);
    assert_eq!(goals.last().unwrap().floor_y, Some(64));
    record_receipt(&mut goals, "19", "actor.assign_program", &args, false, true, &Value::Null);
    assert_eq!(goals.last().unwrap().failed_attempts, 0);
    // Partial progress (e.g. skipped_unreachable after clearing cells) resets failed_attempts,
    // even when completed_cells: 0 and changed: [] precede removed_cells.
    for cells in [98_u64, 17, 4] {
        record_receipt(&mut goals, "19", "actor.assign_program", &args, false, false,
            &json!({"result":{"status":"failed","code":"skipped_unreachable","evidence":{"completed_cells":0,"removed_cells":cells,"changed":[]}}}));
        assert_eq!(goals.last().unwrap().failed_attempts, 0);
        assert!(should_stall(&goals, "19").is_none());
    }
    let ledger = prompt_ledger(&goals);
    assert_eq!(ledger["active"].as_array().unwrap().len(), 1);
    assert_eq!(ledger["history"].as_array().unwrap().len(), 5);
    assert!(serde_json::from_value::<GoalRecord>(json!({"unknown":true})).is_err());
}

#[test]
fn checkpoint_completion_modification_cancellation_and_old_state() {
    let mut h = MemoryHost::default(); request(&mut h);
    let mut old = state(&h); old.as_object_mut().unwrap().remove("goals"); seed(&mut h, &old);
    // A legacy checkpoint still loads under deny_unknown_fields.
    h.event(USER, "host.cancel", json!({}), CORR).unwrap();
    h.event(USER, "user.request", json!({"intent":"Level the hill","advertised_ops":["mc.clear_area","mc.fill_area","mc.goto"]}), "22222222222222222222222222222222").unwrap();
    let mut s = state(&h); s["active"]["correlation"] = json!(CORR); s["goals"] = json!([s["goals"].as_array().unwrap().last().unwrap().clone()]); s["goals"][0]["id"] = json!(CORR); seed(&mut h, &s);
    plan(&mut h, json!({"construction_required":false,"action":level(0)}));
    let id = actor_id(&h); receipt(&mut h, &id, json!({"status":"done","completed":400}));
    assert_eq!(state(&h)["goals"][0]["status"], "active");
    plan(&mut h, json!({"construction_required":false,"disposition":"done","reply":"Done.","action":null}));
    assert_eq!(state(&h)["goals"][0]["status"], "completed");
    h.event(USER, "user.steer", json!({"text":"keep going"}), CORR).unwrap();
    assert_eq!(state(&h)["goals"][0]["status"], "modified");
    assert_eq!(state(&h)["goals"][0]["floor_y"], 64);
    let prompt: Value = serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["goal_ledger"]["active"][0]["floor_y"], 64);
    h.event(USER, "host.cancel", json!({}), CORR).unwrap();
    assert_eq!(state(&h)["goals"][0]["status"], "cancelled");
}

#[test]
fn third_failure_stalls_before_queued_dispatch_with_full_report_and_can_reopen() {
    let mut h = MemoryHost::default(); request(&mut h);
    plan(&mut h, json!({"construction_required":false,"action":level(0)}));
    let mut s = state(&h);
    s["goals"][0]["failed_attempts"] = json!(2);
    s["active"]["queue"] = json!([{"op":"mc.goto","args_json":"{\"x\":9,\"y\":70,\"z\":0}"}]);
    seed(&mut h, &s);
    let id = actor_id(&h);
    let actions = h.actions.iter().filter(|a| a.capability == "minecraft.act").count();
    // Terminal done with a skipped cell is not complete; it must not dispatch the queued goto.
    receipt(&mut h, &id, json!({"status":"done","evidence":{"skipped":[{"code":"occupied"}]}}));
    let s = state(&h);
    assert!(s["active"].is_null());
    assert_eq!(s["settled"]["queue"], json!([]));
    assert_eq!(s["goals"][0]["status"], "stalled");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), actions);
    let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
    for key in ["status","rounds","receipts","mission","intent","intent_status","progress","goal_status","reason"] { assert!(report.args.contains_key(key), "missing {key}"); }
    assert_eq!(report.args["status"].as_text(), Some("needs_help"));
    assert_eq!(report.args["goal_status"].as_text(), Some("stalled"));
    h.event(USER, "user.steer", json!({"text":"keep going"}), CORR).unwrap();
    assert_eq!(state(&h)["goals"][0]["status"], "modified");
    assert_eq!(state(&h)["goals"][0]["failed_attempts"], 0);
}

#[test]
fn legacy_inflight_checkpoint_rehydrates_prior_failures_before_third_receipt() {
    let mut h = MemoryHost::default(); request(&mut h);
    for x in [0,30] {
        plan(&mut h, json!({"construction_required":false,"action":level(x)}));
        let id = actor_id(&h); receipt(&mut h, &id, json!({"status":"needs_help"}));
    }
    plan(&mut h, json!({"construction_required":false,"action":level(60)}));
    let mut old = state(&h); old.as_object_mut().unwrap().remove("goals"); seed(&mut h, &old);
    let id = actor_id(&h); receipt(&mut h, &id, json!({"status":"needs_help"}));
    let s = state(&h);
    assert!(s["active"].is_null(), "{s}");
    assert_eq!(s["goals"][0]["status"], "stalled");
    assert_eq!(s["goals"][0]["failed_attempts"], 3);
    assert_eq!(s["goals"][0]["floor_y"], 64);
}

#[test]
fn same_correlation_replacement_ignores_late_superseded_flight() {
    let mut h = MemoryHost::default(); request(&mut h);
    plan(&mut h, json!({"action":level(0)}));
    let id = actor_id(&h);
    h.event(USER, "user.steer", json!({"text":"Build a tower elsewhere"}), CORR).unwrap();
    let s = state(&h);
    assert_eq!(s["goals"][0]["status"], "suspended");
    assert_eq!(s["goals"][1]["status"], "active");
    receipt(&mut h, &id, json!({"status":"done","completed":400}));
    let s = state(&h);
    assert_eq!(s["goals"][1]["attempts"], 0);
    assert!(s["goals"][1]["floor_y"].is_null());
    assert_eq!(s["goals"][1]["placed_cells"], 0);
    plan(&mut h, json!({"action":level(30)}));
    assert_eq!(state(&h)["goals"][0]["status"], "superseded");
}

#[test]
fn revised_build_plan_completes_but_disjoint_level_area_failure_does_not_mask() {
    for build in [true, false] {
        let mut h = MemoryHost::default(); request(&mut h);
        for x in [0,30] {
            let action = if build { json!({"skill":"build_plan","args_json":json!({"steps":[{"skill":"goto","args_json":json!({"x":x,"y":70,"z":0}).to_string()}]}).to_string()}) } else { level(x) };
            plan(&mut h, json!({"action":action}));
            let id = actor_id(&h);
            receipt(&mut h, &id, if x == 0 { json!({"status":"needs_help"}) } else { json!({"status":"done"}) });
        }
        plan(&mut h, json!({"reply":"Finished.","disposition":"done","construction_required":false,"action":null}));
        let report = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
        assert_eq!(report.args["status"].as_text(), Some(if build { "answered" } else { "needs_help" }));
        assert_eq!(state(&h)["goals"][0]["status"], if build { "completed" } else { "active" });
    }
}

#[test]
fn build_plan_unions_fill_bounds_without_overwriting_from_trailing_openings() {
    let mut goals = Vec::new();
    open_goal(&mut goals, CORR, "Transform into mansion", None, false);
    let args = json!({
        "program": "build_plan",
        "params": {
            "name": "grand_mansion",
            "steps": [
                {"op": "mc.clear_area", "args": {"x": -10, "y": 99, "z": -2, "x2": 12, "y2": 110, "z2": 18, "floor_y": 98}},
                {"op": "mc.fill_area", "args": {"x": -8, "y": 99, "z": 0, "x2": 10, "y2": 99, "z2": 14, "block": "minecraft:oak_planks"}},
                {"op": "mc.fill_area", "args": {"x": -8, "y": 106, "z": 0, "x2": 10, "y2": 106, "z2": 14, "block": "minecraft:spruce_planks"}},
                {"op": "mc.clear_area", "args": {"x": 10, "y": 101, "z": 8, "x2": 10, "y2": 103, "z2": 10, "floor_y": 100}}
            ]
        }
    }).to_string();
    record_receipt(&mut goals, CORR, "actor.assign_program", &args, false, true, &json!({"result": {"evidence": {"completed_cells": 500}}}));
    assert_eq!(goals[0].bounds, Some([-8, 99, 0, 10, 106, 14]));
    assert_eq!(goals[0].floor_y, Some(98));

    // A follow-up build_plan on the same goal unions its fill bounds with the existing structure.
    let wing = json!({
        "program": "build_plan",
        "params": {"steps": [{"op": "mc.fill_area", "args": {"x": 11, "y": 99, "z": 2, "x2": 14, "y2": 103, "z2": 8, "block": "minecraft:stone_bricks"}}]}
    }).to_string();
    record_receipt(&mut goals, CORR, "actor.assign_program", &wing, false, true, &json!({"result": {"evidence": {"completed_cells": 40}}}));
    assert_eq!(goals[0].bounds, Some([-8, 99, 0, 14, 106, 14]));
}
