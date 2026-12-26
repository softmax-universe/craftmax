//! Priority continuations use one executor and survive real wake/checkpoint cycles.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, goal_memory as gm};
use serde_json::{Value, json};
const CORR: &str = "11111111111111111111111111111111";
const PATH: &str = "/data/minecraft-product.json";
fn state(h: &MemoryHost) -> Value {
    serde_json::from_slice(&h.files[PATH]).unwrap()
}
fn save(h: &mut MemoryHost, s: Value) {
    h.files.insert(PATH.into(), serde_json::to_vec(&s).unwrap());
}
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn plan(h: &mut MemoryHost, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":d.to_string()}),
        CORR,
    )
    .unwrap();
}
fn steer(h: &mut MemoryHost, text: &str) {
    h.event(
        USER,
        "user.steer",
        json!({"text":text,"supersede":true,"admission_reply":"On it now."}),
        CORR,
    )
    .unwrap();
    let s = state(h);
    assert!(s["active"]["flight"].is_null() || s["active"]["model"].is_null());
}
fn action(skill: &str, args: Value) -> Value {
    json!({"skill":skill,"args_json":args.to_string()})
}
fn query() -> Value {
    action("query", json!({"what":"inventory"}))
}
fn receipt(h: &mut MemoryHost, source: &str, status: &str, evidence: Value) {
    let id = state(h)["active"]["flight"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":source,"result":{"status":status,"evidence":evidence}}).to_string()}), CORR).unwrap();
}
fn answer(h: &mut MemoryHost) {
    plan(
        h,
        json!({"reply":"Use the door on the east side.","disposition":"done","resume_suspended":true}),
    );
}
fn start(h: &mut MemoryHost) {
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a furnished cottage"}),
        CORR,
    )
    .unwrap();
}
#[test]
fn live_supersede_question_answers_once_and_restores_construction_contract() {
    let mut h = MemoryHost::default();
    start(&mut h);
    let mut s = state(&h);
    s["active"]["completion_requirements"] =
        json!([{"name":"door","any_of":["minecraft:oak_door"]}]);
    s["active"]["feature_nudges"] = json!(2);
    s["active"]["construction_required"] = json!(true);
    s["active"]["preserve_existing"] = json!(true);
    s["active"]["build_plan"] = json!({"kind":"cottage"});
    s["active"]["finishing_plan"] = json!({"kind":"door"});
    s["active"]["command_owner_snapshot"] = json!({"looking_at":{"x":1,"y":70,"z":3}});
    let original = s["active"].clone();
    save(&mut h, s);
    steer(
        &mut h,
        "pip why are you making it filled in, how do i go in",
    );
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("On it now."))
    );
    assert_eq!(prompt(&h)["suspended_goals"][0]["priority"], 2);
    assert!(state(&h)["active"]["preserve_existing"].is_null());
    answer(&mut h);
    let s = state(&h);
    for key in [
        "goal_uid",
        "active_request",
        "intent",
        "completion_requirements",
        "feature_nudges",
        "construction_required",
        "preserve_existing",
        "build_plan",
        "finishing_plan",
        "command_owner_snapshot",
    ] {
        assert_eq!(s["active"][key], original[key], "{key}");
    }
    assert_eq!(s["goal_stack"], json!([]));
    assert_eq!(s["goals"][0]["status"], "active");
    assert_eq!(s["goals"][1]["status"], "completed");
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say"
                && a.args["text"].as_text() == Some("Use the door on the east side."))
            .count(),
        1
    );
}
#[test]
fn inflight_actor_cancellation_records_partial_only_in_original_goal() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Level a pad","advertised_ops":["mc.clear_area","mc.fill_area"]}),
        CORR,
    )
    .unwrap();
    plan(
        &mut h,
        json!({"action":action("level_area",json!({"x":0,"y":60,"z":0,"x2":19,"y2":80,"z2":19,"floor_y":64}))}),
    );
    let uid = state(&h)["active"]["goal_uid"].clone();
    steer(&mut h, "Pip, why that height?");
    let s = state(&h);
    assert_eq!(s["active"]["flight"]["from_goal_uid"], uid);
    assert_eq!(s["active"]["flight"]["from_suspended"], true);
    assert_eq!(s["active"]["flight"]["superseded"], true);
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("On it now."))
    );
    receipt(
        &mut h,
        "actor",
        "cancelled",
        json!({"completed_cells":4,"total_cells":36}),
    );
    let s = state(&h);
    assert_eq!(s["goals"][0]["placed_cells"], 4);
    assert_eq!(s["goals"][0]["failed_attempts"], 0);
    assert_eq!(s["goals"][0]["attempts"], 0);
    assert_eq!(s["goals"][1]["placed_cells"], 0);
    let row: Value =
        serde_json::from_str(s["goal_stack"][0]["receipts"][0].as_str().unwrap()).unwrap();
    assert_eq!(row["superseded"], true);
    assert_eq!(row["verified"], false);
    assert!(
        prompt(&h)["adapter_receipts_json"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    answer(&mut h);
    assert_eq!(state(&h)["active"]["goal_uid"], uid);
}
#[test]
fn nested_steers_pin_flight_provenance_and_resume_lifo() {
    let mut h = MemoryHost::default();
    start(&mut h);
    plan(
        &mut h,
        json!({"action":action("place",json!({"x":1,"y":70,"z":2,"block":"minecraft:stone"}))}),
    );
    let uid = state(&h)["active"]["goal_uid"].clone();
    steer(&mut h, "Why stone?");
    let question_uid = state(&h)["active"]["goal_uid"].clone();
    steer(&mut h, "What color is that?");
    assert_eq!(state(&h)["active"]["flight"]["from_goal_uid"], uid);
    receipt(
        &mut h,
        "adapter",
        "done",
        json!({"changed":[{"pos":{"x":1,"y":70,"z":2},"to":"minecraft:stone"}]}),
    );
    let s = state(&h);
    assert_eq!(s["goals"][0]["placed_cells"], 1);
    assert_eq!(s["goals"][1]["placed_cells"], 0);
    assert_eq!(s["goal_stack"][0]["receipts"].as_array().unwrap().len(), 1);
    assert_eq!(s["goal_stack"][1]["receipts"].as_array().unwrap().len(), 0);
    assert_eq!(prompt(&h)["suspended_goals"][0]["goal_uid"], question_uid);
    answer(&mut h);
    assert_eq!(state(&h)["active"]["goal_uid"], question_uid);
    answer(&mut h);
    assert_eq!(state(&h)["active"]["goal_uid"], uid);
}
#[test]
fn interrupted_query_and_p1_readonly_lookup_preserve_stack_without_superseding_query() {
    let mut h = MemoryHost::default();
    start(&mut h);
    plan(&mut h, json!({"action":query()}));
    steer(&mut h, "What is in your inventory?");
    assert_eq!(state(&h)["active"]["flight"]["superseded"], false);
    receipt(&mut h, "adapter", "done", json!({"items":[]}));
    assert_eq!(state(&h)["goals"][0]["attempts"], 0);
    // A fresh P1 query is also read-only, not an imperative replacement decision.
    plan(
        &mut h,
        json!({"action":query(),"construction_required":false}),
    );
    assert_eq!(state(&h)["goal_stack"].as_array().unwrap().len(), 1);
    receipt(&mut h, "adapter", "done", json!({"items":[]}));
    answer(&mut h);
    assert_eq!(
        state(&h)["active"]["active_request"],
        "Build a furnished cottage"
    );
}
#[test]
fn invalid_suspended_source_notifies_uncertainty_without_aborting_p1() {
    let mut h = MemoryHost::default();
    start(&mut h);
    plan(&mut h, json!({"action":query()}));
    steer(&mut h, "Where are you?");
    receipt(&mut h, "invented", "done", json!({}));
    assert!(!state(&h)["active"]["model"].is_null());
    assert!(h.actions.iter().any(|a| {
        a.capability == "face.say"
            && a.args["text"]
                .as_text()
                .is_some_and(|t| t.contains("couldn't confirm"))
    }));
    answer(&mut h);
    assert_eq!(state(&h)["goal_stack"], json!([]));
}
#[test]
fn imperative_edit_clears_stack_and_cannot_resurrect_old_goal() {
    let mut h = MemoryHost::default();
    start(&mut h);
    steer(&mut h, "Move the wall east instead");
    plan(
        &mut h,
        json!({"action":action("dig",json!({"x":0,"y":70,"z":0})),"resume_suspended":false}),
    );
    assert_eq!(state(&h)["goal_stack"], json!([]));
    assert_eq!(state(&h)["goals"][0]["status"], "superseded");
    receipt(&mut h, "adapter", "done", json!({}));
    answer(&mut h);
    assert_eq!(state(&h)["goal_stack"], json!([]));
    assert!(
        prompt(&h)["active_request"]
            .as_str()
            .unwrap()
            .contains("Move the wall east")
    );
}
#[test]
fn cancel_fresh_request_and_model_abort_leave_zero_zombies() {
    for mode in ["cancel", "fresh", "abort"] {
        let mut h = MemoryHost::default();
        start(&mut h);
        steer(&mut h, "Why that shape?");
        match mode {
            "cancel" => {
                h.event(USER, "host.cancel", json!({}), CORR).unwrap();
            }
            "fresh" => {
                let mut s = state(&h);
                s["settled"] = s["active"].take();
                save(&mut h, s);
                h.event(
                    USER,
                    "user.request",
                    json!({"intent":"Come here"}),
                    &"2".repeat(32),
                )
                .unwrap();
            }
            _ => {
                let id = h.models.last().unwrap().id.clone();
                h.event(
                    PLANNER,
                    "model.result",
                    json!({"request_id":id,"error":"offline","retryable":false}),
                    CORR,
                )
                .unwrap();
            }
        }
        assert_eq!(state(&h)["goal_stack"], json!([]), "{mode}");
        assert!(
            !state(&h)["goals"]
                .as_array()
                .unwrap()
                .iter()
                .any(|g| g["status"] == "suspended")
        );
    }
}
#[test]
fn max_rounds_pop_guard_does_not_start_another_model() {
    let mut h = MemoryHost::default();
    start(&mut h);
    let mut s = state(&h);
    s["active"]["rounds"] = json!(10000);
    save(&mut h, s);
    steer(&mut h, "Why that shape?");
    let count = h.models.len();
    answer(&mut h);
    assert_eq!(h.models.len(), count);
    assert!(state(&h)["active"].is_null());
    assert_eq!(state(&h)["goal_stack"], json!([]));
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("bounded"))
    );
}
#[test]
fn uid_isolation_and_legacy_signatures_remain_usable() {
    let mut goals = vec![];
    gm::open_goal_with_uid(&mut goals, CORR, "old", None, false, 10);
    gm::suspend_goal(&mut goals, CORR, 10);
    gm::open_goal_with_uid(&mut goals, CORR, "new", None, false, 11);
    gm::record_receipt_by_uid(
        &mut goals,
        CORR,
        "mc.place",
        "{\"x\":1,\"y\":70,\"z\":1}",
        false,
        true,
        &json!({"result":{"status":"done","evidence":{"changed":[{}]}}}),
        10,
    );
    assert_eq!(goals[0].placed_cells, 1);
    assert_eq!(goals[1].placed_cells, 0);
    gm::resume_goal(&mut goals, CORR, 0);
    assert_eq!(goals[0].status, gm::GoalStatus::Active);
    gm::mark_completed_by_uid(&mut goals, CORR, 10);
    assert_eq!(goals[1].status, gm::GoalStatus::Active);
    gm::mark_stalled(&mut goals, CORR, "legacy");
    assert_eq!(
        gm::current_status(&goals, CORR),
        Some(gm::GoalStatus::Stalled)
    );
}
#[test]
fn bounded_stack_checkpoint_roundtrip_below_192_kib_and_eviction_is_terminal() {
    let mut h = MemoryHost::default();
    start(&mut h);
    for i in 0..5 {
        steer(&mut h, &format!("Why question {i}?"));
    }
    let s = state(&h);
    assert_eq!(s["goal_stack"].as_array().unwrap().len(), 3);
    assert_eq!(s["goals"][0]["status"], "superseded");
    assert!(h.files[PATH].len() < 192 * 1024);
    let before = s["goal_stack"].clone();
    // A second host restores the durable checkpoint, not process-local state.
    let mut restored = MemoryHost::default();
    restored.files = h.files.clone();
    for _ in 0..32 {
        restored
            .event(USER, "user.steer", json!({"text":"Yes"}), CORR)
            .unwrap();
    }
    assert_eq!(state(&restored)["goal_stack"], before);
    for _ in 0..3 {
        answer(&mut restored);
    }
    assert_eq!(state(&restored)["goal_stack"], json!([]));
    assert!(state(&restored)["active"]["active_request"] != "Build a furnished cottage");
}
#[test]
fn repeated_questions_retain_live_goal_ledger_through_history_eviction() {
    let mut h = MemoryHost::default();
    start(&mut h);
    let uid = state(&h)["active"]["goal_uid"].clone();
    for i in 0..16 {
        steer(&mut h, &format!("Why question {i}?"));
        answer(&mut h);
    }
    let s = state(&h);
    assert_eq!(s["goals"].as_array().unwrap().len(), 12);
    let original = s["goals"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["uid"] == uid)
        .unwrap();
    assert_eq!(original["status"], "active");
}
#[test]
fn readonly_query_round_limit_clears_suspended_continuations() {
    let mut h = MemoryHost::default();
    start(&mut h);
    steer(&mut h, "What is in inventory?");
    let mut s = state(&h);
    s["active"]["rounds"] = json!(64);
    save(&mut h, s);
    plan(&mut h, json!({"action":query()}));
    receipt(&mut h, "adapter", "done", json!({"items":[]}));
    let s = state(&h);
    assert!(s["active"].is_null());
    assert_eq!(s["goal_stack"], json!([]));
    assert!(
        !s["goals"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["status"] == "suspended")
    );
}
