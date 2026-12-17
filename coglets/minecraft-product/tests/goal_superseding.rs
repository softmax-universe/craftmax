//! Offline guest policy: real wake/checkpoints, authored decisions, no live inference.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{USER, PLANNER, BODY};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn receipt(h: &mut MemoryHost, status: &str) {
    let id = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":status}}).to_string()}), CORR).unwrap();
}
fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn query(what: &str) -> Value { json!({"skill":"query","args_json":json!({"what":what}).to_string()}) }
#[test]
fn additive_steering_keeps_unfinished_goal_through_inflight_receipt() {
    for addition in ["Add some trees and animals as well.", "Also add trees", "and add animals", "Add trees too"] {
        let mut h = MemoryHost::default();
        let original = "Now add a beach. Instead of having the island be square, make it more organic looking.";
        h.event(USER,"user.request",json!({"intent":original}),CORR).unwrap();
        plan(&mut h,json!({"action":{"skill":"dig","args_json":"{\"x\":0,\"y\":70,\"z\":0}"}}));
        h.event(USER,"user.steer",json!({"text":addition,"supersede":true}),CORR).unwrap();
        receipt(&mut h,"done");
        let p = prompt(&h);
        let goal = p["active_request"].as_str().unwrap();
        assert!(goal.starts_with(original));
        assert!(goal.contains("keep all earlier unfinished work"));
        assert!(goal.ends_with(addition));
        assert!(!goal.contains("supersedes conflicting"));
        assert_eq!(p["owner_request"],p["active_request"]);
        assert!(p["adapter_receipts_json"].to_string().contains("mc.dig"));
    }
}
#[test]
fn replacement_cues_keep_existing_override_semantics() {
    for adjustment in ["Instead add trees too", "Stop and also add trees", "Cancel the beach", "Never mind, add trees as well"] {
        let mut h = MemoryHost::default(); h.request();
        h.event(USER,"user.steer",json!({"text":adjustment}),CORR).unwrap();
        assert!(prompt(&h)["active_request"].as_str().unwrap().contains("supersedes conflicting"));
    }
}
#[test]
fn build_supersedes_active_and_queued_follow_and_confirmation_keeps_build() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Follow me"}),CORR).unwrap();
    let follow = json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"});
    plan(&mut h, json!({"actions":[follow,follow]}));
    let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap();
    let args: Value = serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(args["seconds"],5);
    h.event(USER,"user.steer",json!({"text":"Build a house with spacious rooms and tall ceilings", "supersede":true}),CORR).unwrap();
    receipt(&mut h,"cancelled");
    let p = prompt(&h);
    assert_eq!(p["active_request"],"Build a house with spacious rooms and tall ceilings");
    assert_eq!(p["owner_request"],p["active_request"]);
    assert_eq!(p["adapter_receipts_json"], json!([]), "retired follow receipt stays out of the new prompt");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),1,"queued follow was purged");
    plan(&mut h, json!({"action":null,"disposition":"needs_help"}));
    h.event(USER,"user.request",json!({"intent":"Yes"}),&"2".repeat(32)).unwrap();
    assert_eq!(prompt(&h)["active_request"],p["active_request"]);
}
#[test]
fn superseded_mutation_retains_uncertain_world_evidence() {
    let mut h = MemoryHost::default(); h.request();
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}));
    h.event(USER,"user.steer",json!({"text":"Build a different house", "supersede":true}),CORR).unwrap();
    receipt(&mut h,"uncertain");
    let p = prompt(&h);
    assert_eq!(p["active_request"],"Build a different house");
    assert!(p["adapter_receipts_json"].to_string().contains("uncertain"));
}
#[test]
fn already_received_uncertain_mutation_survives_replacement() {
    let mut h = MemoryHost::default(); h.request();
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}));
    receipt(&mut h,"uncertain");
    h.event(USER,"user.steer",json!({"text":"Build a different house", "supersede":true}),CORR).unwrap();
    let p = prompt(&h);
    assert_eq!(p["active_request"],"Build a different house");
    assert!(p["adapter_receipts_json"].to_string().contains("uncertain"));
}
#[test]
fn late_superseded_build_receipt_does_not_block_explicit_follow() {
    let mut h = MemoryHost::default(); h.request();
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}));
    h.event(USER,"user.steer",json!({"text":"Follow me now instead", "supersede":true}),CORR).unwrap();
    receipt(&mut h,"done");
    assert!(prompt(&h)["adapter_receipts_json"].to_string().contains("mc.place"));
    plan(&mut h,json!({"action":{"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),2);
}
#[test]
fn fresh_query_spin_is_rejected_but_world_work_allows_verification() {
    let mut h = MemoryHost::default(); h.request();
    plan(&mut h,json!({"action":query("nearest_blocks")})); receipt(&mut h,"done");
    plan(&mut h,json!({"action":query("nearest_blocks")}));
    assert!(prompt(&h)["plan_validation_errors"].to_string().contains("duplicate_fresh_query"));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),1);
    plan(&mut h,json!({"action":{"skill":"come","args_json":"{}"}})); receipt(&mut h,"uncertain");
    plan(&mut h,json!({"action":query("nearest_blocks")}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),3);
}
#[test]
fn duplicate_queries_in_one_batch_send_nothing_and_repeated_invalid_plans_stop() {
    let mut h = MemoryHost::default(); h.request();
    for _ in 0..3 { plan(&mut h,json!({"actions":[query("nearest_blocks"),query("inventory"),query("nearest_blocks")]})); }
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert!(h.actions.iter().any(|a| a.capability == "product.report" && a.args["status"].as_text() == Some("refused")));
}
#[test]
fn stale_follow_cannot_resume_after_build_work_but_new_owner_follow_can() {
    let mut h = MemoryHost::default(); h.request();
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}));
    receipt(&mut h,"done");
    let follow = json!({"skill":"follow","args_json":"{\"dist\":3,\"seconds\":60}"});
    plan(&mut h,json!({"action":follow}));
    assert!(prompt(&h)["plan_validation_errors"].to_string().contains("follow_superseded_by_build"));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),1);
    h.event(USER,"user.steer",json!({"text":"Follow me now instead", "supersede":true}),CORR).unwrap();
    plan(&mut h,json!({"action":follow}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(),2);
}
#[test]
fn non_additive_steer_during_follow_owner_supersedes_reports_new_goal_and_speaks_admission_reply() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Follow me.","advertised_ops":["mc.follow","mc.stop","mc.place","mc.clear_area"]}),CORR).unwrap();
    plan(&mut h, json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}));
    let follow_id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(USER,"user.steer",json!({"text":"Build a large farmhouse.","admission_reply":"On it now."}),CORR).unwrap();
    let say = h.actions.iter().rfind(|a| a.capability == "face.say").unwrap();
    assert_eq!(say.args["text"].as_text(), Some("On it now."));
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["intent"].as_text(), Some("Build a large farmhouse."));
    assert_eq!(report.args["status"].as_text(), Some("steering"));
    assert_eq!(craftmax_minecraft_product::intent_status("steering"), ("working", "steering"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["flight"]["superseded"], true);
    h.event(BODY,"body.receipt",json!({"action_id":follow_id,"outcome_json":"{\"source\":\"actor\",\"result\":{\"status\":\"cancelled\"}}"}),CORR).unwrap();
    let resumed_report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(resumed_report.args["intent"].as_text(), Some("Build a large farmhouse."));
    assert_eq!(resumed_report.args["status"].as_text(), Some("planning"));
    let p = prompt(&h);
    assert_eq!(p["active_request"], "Build a large farmhouse.");
    assert_eq!(p["owner_request"], "Build a large farmhouse.");
    assert_eq!(p["adapter_receipts_json"], json!([]), "retired follow_owner receipt must stay out of replacement prompt");
}
#[test]
fn superseded_cancelled_non_follow_receipt_does_not_block_done() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Cut down five trees.","advertised_ops":["mc.dig","mc.place","mc.stop"]}),CORR).unwrap();
    plan(&mut h,json!({"action":{"skill":"dig","args_json":"{\"x\":0,\"y\":70,\"z\":0}"}}));
    let dig_id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(USER,"user.steer",json!({"text":"Build a farmhouse.","admission_reply":"On it now."}),CORR).unwrap();
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["intent"].as_text(), Some("Build a farmhouse."));
    h.event(BODY,"body.receipt",json!({"action_id":dig_id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"cancelled\"}}"}),CORR).unwrap();
    let retired_report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(retired_report.args["status"].as_text(), Some("planning"));
    assert_eq!(prompt(&h)["adapter_receipts_json"], json!([]), "superseded cancelled action stays out of replacement prompt");
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":2,\"y\":70,\"z\":2,\"block\":\"minecraft:oak_planks\"}"}}));
    receipt(&mut h,"done");
    plan(&mut h,json!({"action":null,"reply":"Built the farmhouse.","disposition":"done"}));
    let final_report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(final_report.args["status"].as_text(), Some("answered"));
}
#[test]
fn report_uses_latest_segment_across_steer_replace() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"Make a park"}),CORR).unwrap();
    h.event(USER,"user.steer",json!({"text":"Build a stone bench"}),CORR).unwrap();
    let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
    assert_eq!(report.args["intent"].as_text(), Some("Build a stone bench"));
    assert!(prompt(&h)["active_request"].as_str().unwrap().contains("supersedes conflicting"));
}
#[test]
fn replacement_steer_prunes_prior_done_receipts_and_refreshes_helper_start_pos() {
    let mut h = MemoryHost::default();
    let world = craftmax_minecraft_product::WORLD;
    let obs1 = json!({"method":"mc.state","params":{"body":"h_pip","data":{"pos":{"x":-25,"y":107,"z":45},"owner":{"player":"p_1","online":true}}}});
    h.event(world, "world.observation", json!({"wire_json": obs1.to_string()}), CORR).unwrap();
    h.event(USER,"user.request",json!({"intent":"Build a statue."}),CORR).unwrap();
    plan(&mut h,json!({"action":{"skill":"place","args_json":"{\"x\":-26,\"y\":108,\"z\":50,\"block\":\"minecraft:pink_wool\"}"}}));
    receipt(&mut h,"done");
    let obs2 = json!({"method":"mc.state","params":{"body":"h_pip","data":{"pos":{"x":55,"y":102,"z":18},"owner":{"player":"p_1","online":true}}}});
    h.event(world, "world.observation", json!({"wire_json": obs2.to_string()}), CORR).unwrap();
    h.event(USER,"user.steer",json!({"text":"Expand that and Build a house in the center.","supersede":true,"owner_snapshot_json":json!({"looking_at":{"block":"minecraft:lava","x":62,"y":85,"z":8}}).to_string()}),CORR).unwrap();
    let p = prompt(&h);
    assert_eq!(p["adapter_receipts_json"], json!([]), "completed receipts from replaced prior build must not hijack deictic steer targets");
    assert_eq!(p["helper_start_position"], json!({"x":55,"y":102,"z":18}));
    assert_eq!(p["command_owner_snapshot"]["looking_at"]["block"], "minecraft:lava");
}
#[test]
fn steered_destroy_goal_survives_you_are_not_done_and_records_recent_history() {
    let mut h = MemoryHost::default();
    h.event(USER,"user.request",json!({"intent":"to red wool.","advertised_ops":["mc.clear_area","mc.fill_area","mc.query"]}),CORR).unwrap();
    h.event(USER,"user.steer",json!({"text":"Destroy this house.","supersede":true}),CORR).unwrap();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"action":{"skill":"clear_area","args_json":"{\"x\":-64,\"y\":89,\"z\":1,\"x2\":-61,\"y2\":100,\"z2\":5,\"floor_y\":89}"}}).to_string()}),CORR).unwrap();
    let act_id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":act_id,"outcome_json":json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed_steps":1,"total_steps":1,"completed_cells":48}}}).to_string()}),CORR).unwrap();
    h.event(USER,"user.request",json!({"intent":"You're not done.","advertised_ops":["mc.clear_area","mc.fill_area","mc.query"]}),&"2".repeat(32)).unwrap();
    let p = prompt(&h);
    assert_eq!(p["active_request"], "Destroy this house.");
    assert_eq!(p["recent_user_requests"], json!(["to red wool.", "Destroy this house."]));
}
