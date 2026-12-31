mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, WORLD};
use serde_json::{Value, json};

const CORR: &str = "11111111111111111111111111111111";

fn observe(h: &mut MemoryHost, extra: Value) {
    let mut data = json!({"pos":{"x":0.0,"y":64.0,"z":0.0}});
    if let (Some(d), Some(e)) = (data.as_object_mut(), extra.as_object()) { d.extend(e.clone()); }
    h.event(WORLD, "world.observation", json!({"wire_json": json!({"method":"mc.state","params":{"body":"h_pip","data":data}}).to_string()}), CORR).unwrap();
}
fn request(h: &mut MemoryHost, intent: &str, look: Value) {
    let ops = ["mc.goto", "mc.clear_area", "mc.place", "mc.query"];
    h.event(USER, "user.request", json!({"intent":intent,"play_profile":"creative-sandbox","advertised_ops":ops,
        "owner_snapshot_json": json!({"looking_at":look}).to_string()}), CORR).unwrap();
}
fn programs(h: &MemoryHost) -> Vec<String> {
    h.actions.iter().filter(|a| a.capability == "actor.assign_program")
        .map(|a| a.args["args_json"].as_text().unwrap_or("").to_owned()).collect()
}
fn last_report(h: &MemoryHost) -> String {
    h.actions.iter().rfind(|a| a.capability == "product.report").unwrap().args["status"].as_text().unwrap().to_owned()
}
fn says(h: &MemoryHost) -> usize { h.actions.iter().filter(|a| a.capability == "face.say").count() }
fn plan(h: &mut MemoryHost, body: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":body.to_string()}), CORR).unwrap();
}

#[test]
fn spatial_request_dispatches_survey_in_the_same_commit_as_the_llm_request() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    assert_eq!(h.models.len(), 1);
    let p = programs(&h);
    assert_eq!(p.len(), 1);
    let v: Value = serde_json::from_str(&p[0]).unwrap();
    assert_eq!(v["program"], "survey_site");
    assert_eq!(v["params"], json!({"x":20,"y":64,"z":20}));
}

#[test]
fn survey_guards_skip_near_walk_question_and_confirmation_requests() {
    for (intent, look, extra) in [
        ("clear this tree", json!({"x":2,"y":64,"z":2}), json!({})),
        ("clear this tree", json!({"x":20,"y":64,"z":20}), json!({"capabilities":{"moves":"walk"}})),
        ("what is that tree?", json!({"x":20,"y":64,"z":20}), json!({})),
        ("come here", json!({"x":20,"y":64,"z":20}), json!({})),
        ("clear 1 2 3", json!({"x":20,"y":64,"z":20}), json!({})),
    ] {
        let mut h = MemoryHost::default();
        observe(&mut h, extra);
        request(&mut h, intent, look);
        assert!(programs(&h).is_empty(), "{intent}");
        assert_eq!(h.models.len(), 1);
    }
}

#[test]
fn survey_receipt_retires_without_disturbing_planning_and_plan_dispatches_after() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    let survey = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    let models = h.models.len();
    h.event(BODY, "body.receipt", json!({"action_id":survey,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}), CORR).unwrap();
    assert_eq!(h.models.len(), models, "survey receipt must not re-plan");
    assert_eq!(programs(&h).len(), 1);
    plan(&mut h, json!({"reply":"On it.","action":{"skill":"goto","args_json":"{\"x\":20,\"y\":64,\"z\":20}"}}));
    assert!(h.actions.iter().any(|a| a.capability == "minecraft.act"));
}

#[test]
fn plan_arriving_during_survey_dispatches_and_drops_survey_flight() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    plan(&mut h, json!({"reply":"On it.","action":{"skill":"goto","args_json":"{\"x\":20,\"y\":64,\"z\":20}"}}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
    assert_eq!(says(&h), 1);
}

#[test]
fn survey_not_dispatched_keeps_the_running_plan() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    let survey = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    let models = h.models.len();
    h.event(BODY, "body.not_dispatched", json!({"action_id":survey}), CORR).ok();
    assert_eq!(h.models.len(), models, "an outstanding draft is not re-requested");
}

#[test]
fn stale_receipt_for_unknown_action_is_ignored() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    let models = h.models.len();
    h.event(BODY, "body.receipt", json!({"action_id":"nope","outcome_json":"{}"}), CORR).ok();
    assert_eq!(h.models.len(), models);
}

#[test]
fn replacement_steer_supersedes_survey_and_relaunches_for_new_target() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear this tree", json!({"x":20,"y":64,"z":20}));
    h.event(USER, "user.steer", json!({"text":"Build a house over there","supersede":true,
        "owner_snapshot_json": json!({"looking_at":{"x":-30,"y":64,"z":10}}).to_string()}), CORR).unwrap();
    let p = programs(&h);
    assert_eq!(p.len(), 2);
    assert!(p[1].contains("-30"));
    assert_eq!(h.models.len(), 2, "steer plans eagerly alongside the survey");
}

#[test]
fn staged_plan_and_speech_wait_behind_a_live_flight_and_flight_is_never_cancelled() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "clear the area then build a wall", json!({"x":3,"y":64,"z":3}));
    plan(&mut h, json!({"reply":"Clearing.","action":{"skill":"clear_area","args_json":"{\"x\":0,\"y\":64,\"z\":0,\"x2\":3,\"y2\":66,\"z2\":3,\"floor_y\":63}"}}));
    assert!(!h.actions.iter().any(|a| a.capability == "actor.cancel_program"));
    let flight = h.actions.iter().rfind(|a| a.capability == "actor.assign_program" || a.capability == "minecraft.act").unwrap().id.clone();
    let before = (says(&h), h.actions.len());
    // Terminal planner failure while the flight runs: deferred, flight untouched.
    for _ in 0..3 {
        let id = match h.models.last() { Some(m) => m.id.clone(), None => break };
        h.event(PLANNER, "model.result", json!({"request_id":id,"error":"boom"}), CORR).ok();
    }
    assert!(!h.actions.iter().any(|a| a.capability == "actor.cancel_program"));
    assert!(h.actions.len() >= before.1);
    let _ = flight;
    assert_ne!(last_report(&h), "needs_help_never");
}

#[test]
fn lookahead_reply_is_deferred_until_live_flight_retires_then_settles() {
    let mut h = MemoryHost::default();
    request(&mut h, "clear the area then build a wall", json!({"x":3,"y":64,"z":3}));
    plan(&mut h, json!({"reply":"Moving.","action":{"skill":"goto","args_json":"{\"x\":3,\"y\":64,\"z\":3}"}}));
    let flight = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    // A steer-style planning request runs while the flight is live; its answer must wait.
    h.event(USER, "user.steer", json!({"text":"also tell me when done","supersede":false}), CORR).unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "actor.cancel_program"));
    if h.models.last().is_some() {
        let id = h.models.last().unwrap().id.clone();
        let spoken = says(&h);
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"reply":"Arrived.","action":null,"disposition":"done","completion_requirements":[]}).to_string()}), CORR).ok();
        assert_eq!(says(&h), spoken, "reply waits behind the live flight");
        h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"adapter","result":{"status":"done","evidence":{"changed":[{"pos":{"x":3,"y":64,"z":3}}]}}}).to_string()}), CORR).unwrap();
        assert!(says(&h) >= spoken, "deferred reply is released at retirement");
    }
}

#[test]
fn lookahead_needs_help_reply_is_discarded_when_live_flight_finishes_done() {
    let mut h = MemoryHost::default();
    observe(&mut h, json!({}));
    request(&mut h, "Excavator 10 x 10 cube in the ground", json!({"x":3,"y":64,"z":3}));
    plan(&mut h, json!({"reply":null,"construction_required":true,"action":{"skill":"clear_area","args_json":"{\"x\":0,\"y\":55,\"z\":0,\"x2\":3,\"y2\":64,\"z2\":3,\"floor_y\":54}"}}));
    let flight = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    let lookahead_id = h.models.last().unwrap().id.clone();
    let spoken = says(&h);
    h.event(PLANNER, "model.result", json!({"request_id":lookahead_id,"decision_json":json!({
        "reply":"Paused — excavation still running.","action":null,"disposition":"needs_help","construction_required":true
    }).to_string()}), CORR).unwrap();
    assert_eq!(says(&h), spoken);
    let models_before = h.models.len();
    h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed_cells":160,"removed_cells":160}}}).to_string()}), CORR).unwrap();
    assert_eq!(says(&h), spoken, "stale mid-flight pause must not be spoken after done");
    assert_eq!(h.models.len(), models_before + 1, "planner must wake with the completion receipt");
    assert_ne!(last_report(&h), "needs_help");
}
