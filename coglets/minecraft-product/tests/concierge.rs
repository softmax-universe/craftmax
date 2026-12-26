//! Authored policy completions test prompt contract and receipt-backed completion,
//! not live-model adherence or physical flight.
use craftmax_minecraft_product::{BODY, PLANNER, USER, WORLD};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn admission_reply_precedes_held_planner_without_claiming_completion() {
    let mut h = MemoryHost::default();
    let corr = "3".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"come here", "admission_reply":"I'm checking that now."}),
        &corr,
    )
    .unwrap();
    let replies: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .collect();
    assert_eq!(replies.len(), 1, "reply must not await model.result");
    assert_eq!(
        replies[0].args["text"].as_text(),
        Some("I'm checking that now.")
    );
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"], true);
    assert_eq!(prompt["concierge_reply"], "I'm checking that now.");
    h.event(
        USER,
        "user.request",
        json!({"intent":"come here", "admission_reply":"I'm checking that now."}),
        &corr,
    )
    .unwrap();
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1,
        "duplicate admission never repeats speech"
    );
    assert_eq!(h.models.len(), 1);
    assert!(
        h.event(
            USER,
            "user.request",
            json!({"intent":"another request", "admission_reply":"I'm checking that now."}),
            &"4".repeat(32)
        )
        .is_err()
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1,
        "busy rejection cannot speak"
    );
}

#[test]
fn already_spoken_concierge_reply_is_not_repeated_by_admission() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"come here", "concierge_reply":"Coming over.", "admission_reply":"I'm checking that now."}), &"5".repeat(32)).unwrap();
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_reply"], "Coming over.");
}

#[test]
fn concierge_ack_context_suppresses_preamble_guidance_but_preserves_completion() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER,"user.request",json!({"intent":"Jump up and down five times","concierge_reply":"Sure, five jumps!","advertised_ops":["mc.goto"]}),&corr).unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["concierge_acked"], true);
    assert_eq!(prompt["concierge_reply"], "Sure, five jumps!");
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(instruction.contains("do NOT repeat a preamble"));
    assert!(instruction.contains("receipt-confirmed completion, real questions or blockers"));
    for word in [
        "jump", "hop", "bounce", "bob", "spin", "circle", "orbit", "dance",
    ] {
        assert!(instruction.contains(word));
    }
    let actions:Vec<_>=(0..10).map(|i|json!({"skill":"goto","args_json":json!({"x":10,"y":if i%2==0 {72}else{70},"z":10,"r":1}).to_string()})).collect();
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"reply":null,"actions":actions}).to_string()}),&corr).unwrap();
    for _ in 0..10 {
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "face.say" || a.capability == "factory.request")
        );
        let a = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "minecraft.act")
            .unwrap()
            .clone();
        assert_eq!(a.args["op"].as_text(), Some("mc.goto"));
        h.event(BODY,"body.receipt",json!({"action_id":a.id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"done\"}}"}),&corr).unwrap();
    }
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":"{\"action\":null,\"reply\":\"Five jumps complete.\",\"disposition\":\"done\",\"construction_required\":false}"}),&corr).unwrap();
    let replies: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .collect();
    assert_eq!(replies.len(), 1);
    assert_eq!(
        replies[0].args["text"].as_text(),
        Some("Five jumps complete.")
    );
    h.event(
        USER,
        "user.request",
        json!({"intent":"Come here"}),
        &"2".repeat(32),
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(
        prompt["concierge_acked"], false,
        "ack never leaks to next turn"
    );
}
fn fast_request(h: &mut MemoryHost) -> String {
    let id = fast_request_with(h, "hello");
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    id
}
fn fast_request_with(h: &mut MemoryHost, intent: &str) -> String {
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":intent, "fast_concierge":true}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
    h.models.last().unwrap().id.clone()
}

#[test]
fn fast_answer_speaks_once_without_slow_or_body() {
    let mut h = MemoryHost::default();
    let id = fast_request(&mut h);
    let payload = json!({"request_id":id,"decision_json":json!({"route":"answer","concierge_reply":"Hello!"}).to_string()});
    h.event(PLANNER, "model.result", payload.clone(), &"1".repeat(32))
        .unwrap();
    h.event(PLANNER, "model.result", payload, &"1".repeat(32))
        .unwrap();
    assert_eq!(h.models.len(), 1);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_null());
}

#[test]
fn fast_handoff_acknowledges_once_then_requests_slow() {
    for reply in [json!("I'll come over."), Value::Null] {
        let mut h = MemoryHost::default();
        let id = fast_request_with(&mut h, if reply.is_null() { "yes" } else { "hello" });
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"plan","concierge_reply":reply}).to_string()}), &"1".repeat(32)).unwrap();
        assert_eq!(h.models.len(), 2);
        assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
        let prompt: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        assert_eq!(prompt["concierge_acked"], true);
        assert_eq!(
            prompt["concierge_reply"],
            if reply.is_null() {
                json!("")
            } else {
                reply.clone()
            }
        );
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "face.say")
                .count(),
            if reply.is_null() { 0 } else { 1 }
        );
    }
}

// #1107: Fast chose plan with a silent reply for a fresh physical request ("do a little
// dance"); Slow must still acknowledge on Round 1 so the first spoken reply is not
// deferred to job completion (submit_to_first_reply_ms live gate).
#[test]
fn silent_fast_plan_for_fresh_physical_request_leaves_slow_to_acknowledge() {
    for intent in ["do a little dance", "fly away and bounce 5 times", "hello"] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":intent, "fast_concierge":true}),
            &corr,
        )
        .unwrap();
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"plan","concierge_reply":null}).to_string()}), &corr).unwrap();
        assert_eq!(
            h.models.last().unwrap().model,
            "minecraft-planner",
            "{intent}"
        );
        let prompt: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        assert_eq!(
            prompt["concierge_acked"], true,
            "{intent}: fallback ack already spoke"
        );
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "face.say")
                .count(),
            1,
            "{intent}: one fallback ack"
        );
    }
}

#[test]
fn silent_fast_follow_handoff_leaves_slow_ack_enabled_before_standing_action() {
    let mut h = MemoryHost::default();
    let corr = "6".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"follow me", "fast_concierge":true,
        "advertised_ops":["mc.follow"]}),
        &corr,
    )
    .unwrap();
    let fast = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":fast,
        "decision_json":r#"{"route":"plan","concierge_reply":null}"#}),
        &corr,
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(
        prompt["concierge_acked"], true,
        "fresh request gets the fallback ack (#1126)"
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
    let slow = h.models.last().unwrap().id.clone();
    let payload = json!({"request_id":slow,"decision_json":json!({"reply":"Following you.",
        "action":{"skill":"follow_owner","args_json":"{\"dist\":2}"}}).to_string()});
    h.event(PLANNER, "model.result", payload.clone(), &corr)
        .unwrap();
    let speech = h
        .actions
        .iter()
        .position(|a| a.capability == "face.say")
        .unwrap();
    assert_eq!(h.actions[speech].args["text"].as_text(), Some("On it."));
    let follow = h
        .actions
        .iter()
        .position(|a| a.capability == "actor.assign_program")
        .unwrap();
    assert!(
        speech < follow,
        "acknowledgement must not await standing follow completion"
    );
    h.event(PLANNER, "model.result", payload, &corr).unwrap();
    h.event(USER, "host.cancel", json!({}), &corr).unwrap();
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        2,
        "fallback ack + planner reply, no replay"
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "actor.assign_program")
            .count(),
        1,
        "no action replay"
    );
}

/// Prompt contract + authored handoff, not live-model latency proof (#1116).
#[test]
fn fresh_come_here_requires_fast_ack_before_slow_and_body() {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"come here", "fast_concierge":true,
        "advertised_ops":["mc.goto"]}),
        &corr,
    )
    .unwrap();
    let fast = h.models.last().unwrap();
    let prompt: Value = serde_json::from_str(fast.input["prompt"].as_text().unwrap()).unwrap();
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(
        instruction.contains("For a fresh plan request, give a brief nonempty acknowledgement now")
    );
    assert!(
        instruction
            .contains("do not leave the first reply to the Slow planner or action completion")
    );
    assert!(instruction.contains("'come here' -> plan with 'Coming over.'"));
    assert!(
        instruction
            .contains("Skip the acknowledgement (null) only for quick follow-ups/confirmations")
    );
    let id = fast.id.clone();
    let response = json!({"request_id":id,"decision_json":
        r#"{"route":"plan","concierge_reply":"Coming over."}"#});
    h.event(PLANNER, "model.result", response.clone(), &corr)
        .unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let slow: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(slow["concierge_acked"], true);
    assert_eq!(slow["concierge_reply"], "Coming over.");
    // Duplicate Fast delivery cannot repeat speech or launch another Slow request.
    h.event(PLANNER, "model.result", response, &corr).unwrap();
    assert_eq!(h.models.len(), 2);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
}

#[test]
fn fast_failure_or_malformed_response_falls_back_silently() {
    for decision in [
        None,
        Some("not json"),
        Some(r#"{"route":"answer","concierge_reply":null}"#),
    ] {
        let mut h = MemoryHost::default();
        let id = fast_request(&mut h);
        let payload = match decision {
            Some(raw) => json!({"request_id":id,"decision_json":raw}),
            None => json!({"request_id":id,"error":"unavailable","retryable":false}),
        };
        h.event(PLANNER, "model.result", payload, &"1".repeat(32))
            .unwrap();
        assert_eq!(h.models.len(), 2);
        assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
        assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    }
}
#[test]
fn stop_and_steer_fence_pending_fast_reply() {
    for kind in ["host.cancel", "user.steer"] {
        let mut h = MemoryHost::default();
        let id = fast_request(&mut h);
        h.event(
            USER,
            kind,
            json!({"text":"come here", "supersede":true}),
            &"1".repeat(32),
        )
        .unwrap();
        let before = h.actions.len();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"answer","concierge_reply":"Stale hello"}).to_string()}), &"1".repeat(32)).unwrap();
        assert_eq!(h.actions.len(), before);
        if kind == "user.steer" {
            let slow = h.models.last().unwrap().id.clone();
            assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
            h.event(PLANNER, "model.result", json!({"request_id":slow,"decision_json":json!({"thought":null,"reply":"Ready.","action":null,"disposition":"done","construction_required":false,"completion_requirements":[]}).to_string()}), &"1".repeat(32)).unwrap();
            assert!(
                h.actions
                    .iter()
                    .any(|a| a.capability == "face.say"
                        && a.args["text"].as_text() == Some("Ready."))
            );
        }
    }
}

#[test]
fn explicit_admission_reply_bypasses_fast_even_when_opted_in() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"come here", "fast_concierge":true,"admission_reply":"I'm checking that now."}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.len(), 1);
    assert_eq!(h.models[0].model, "minecraft-planner");
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        1
    );
}

#[test]
fn fast_silence_on_recovered_confirmation_or_nudge_stays_silent() {
    for intent in ["yes", "keep going"] {
        let mut h = MemoryHost::default();
        let corr = "a".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build a fountain"}),
            &corr,
        )
        .unwrap();
        // Exhaust planner retries, leaving a failed standing goal.
        for _ in 0..3 {
            let id = h.models.last().unwrap().id.clone();
            h.event(
                PLANNER,
                "model.result",
                json!({"request_id":id,"error":"unavailable"}),
                &corr,
            )
            .unwrap();
        }
        let id = fast_request_with(&mut h, intent);
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"plan","concierge_reply":Value::Null}).to_string()}), &"1".repeat(32)).unwrap();
        let prompt: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        assert_eq!(
            prompt["concierge_acked"], true,
            "follow-up silence survives goal recovery: {intent}"
        );
    }
}

/// #1095: Fast chose a null acknowledgement for a fresh build request, so the
/// owner heard nothing until completion (32 s first reply vs 8 s budget).
#[test]
fn fast_silence_on_fresh_request_still_gets_slow_acknowledgement() {
    let mut h = MemoryHost::default();
    let id = fast_request_with(
        &mut h,
        "Build a round stone-brick fountain with a water basin",
    );
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"plan","concierge_reply":Value::Null}).to_string()}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(
        prompt["concierge_acked"], true,
        "Fast was silent, so the host speaks the fallback ack before Slow (#1126)"
    );
    assert_eq!(prompt["concierge_reply"], "On it.");
}

#[test]
fn physical_request_prompt_teaches_plan_not_acknowledgement_as_answer() {
    for intent in [
        "do a little dance",
        "Jump up and down",
        "please come here",
        "build a fountain",
        "follow Dot",
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":intent, "fast_concierge":true}),
            &corr,
        )
        .unwrap();
        let id = h.models.last().unwrap().id.clone();
        let prompt: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        let instruction = prompt["instruction"].as_str().unwrap();
        assert_eq!(prompt["owner_request"], intent);
        assert!(instruction.contains("Requests to move or perform"));
        assert!(instruction.contains("are never answers: choose plan"));
        assert!(instruction.contains("'do a little dance' and 'could you jump?' need plan"));
        assert!(instruction.contains("Questions ABOUT those activities"));
        // #1103: a standing `follow Dot` answered as conversation never dispatches mc.follow.
        assert!(
            instruction.contains("come, follow, build"),
            "follow must be named as a physical request"
        );
        // Authored completion verifies the handoff, not live model adherence.
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"plan","concierge_reply":null}).to_string()}), &corr).unwrap();
        assert_eq!(
            h.models.len(),
            2,
            "{intent}: Slow planner must be requested"
        );
        assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "face.say")
                .count(),
            1,
            "{intent}: only the intent-only fallback ack"
        );
        let state: Value =
            serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(!state["active"].is_null(), "{intent}: job stays active");
    }
}

// Live demo regression: Fast concierge lacked the goal ledger and gave an amnesiac reply
// before Slow answered. Fast must see recorded goals and be told not to feign blindness.
#[test]
fn fast_concierge_prompt_carries_goal_ledger_and_contract() {
    let mut h = MemoryHost::default();
    fast_request_with(&mut h, "How did you remove the trees?");
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let ledger = &prompt["goal_ledger"];
    assert!(
        ledger["history"].is_array(),
        "goal_ledger must be serialized into the Fast prompt: {prompt}"
    );
    assert_eq!(
        ledger["active"][0]["intent"],
        "How did you remove the trees?"
    );
    assert_eq!(ledger["active"][0]["status"], "active");
    let instruction = prompt["instruction"].as_str().unwrap();
    assert!(instruction.contains("goal_ledger"));
    assert!(instruction.contains("Never ask the owner what game, mod or quest"));
    assert!(instruction.contains("concierge_reply MUST be one brief acknowledgement sentence"));
    assert!(instruction.contains("Let me check what happened."));
}

#[test]
fn fast_concierge_prompt_goal_ledger_includes_prior_goal_history() {
    let mut h = MemoryHost::default();
    let id = fast_request_with(&mut h, "clear the trees");
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":"answer","concierge_reply":"Done."}).to_string()}), &"1".repeat(32)).unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"what happened?", "fast_concierge":true}),
        &"2".repeat(32),
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
    let ledger = prompt["goal_ledger"].to_string();
    assert!(
        ledger.contains("clear the trees"),
        "prior goal must be visible to Fast: {ledger}"
    );
    assert!(ledger.contains("what happened?"), "{ledger}");
}

fn fast_reply_spoken(route: &str, reply: &str) -> String {
    let mut h = MemoryHost::default();
    let id = fast_request_with(&mut h, "build me a house");
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"route":route,"concierge_reply":reply}).to_string()}), &"1".repeat(32)).unwrap();
    let said: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .collect();
    assert_eq!(said.len(), 1);
    said[0].args["text"].as_text().unwrap().to_owned()
}

#[test]
fn verbose_plan_acknowledgement_is_condensed_before_speaking() {
    let long = "Got it—I'll plan how to build a house right here, including what materials and clear space you'll need first.";
    let said = fast_reply_spoken("plan", long);
    assert!(
        said.len() <= 50 && said.split_whitespace().count() <= 6,
        "{said}"
    );
    assert_eq!(
        fast_reply_spoken(
            "plan",
            "Building you a house. I will start with the foundation and then gather the materials for it."
        ),
        "Building you a house."
    );
    assert_eq!(
        fast_reply_spoken("plan", "Building you a house."),
        "Building you a house."
    );
}

#[test]
fn answer_route_replies_remain_intact() {
    let long = "A fountain needs a basin ring of stone, a pedestal in the middle, and a water source on top. Want me to build one?";
    assert_eq!(fast_reply_spoken("answer", long), long);
}

#[test]
fn mid_mission_destroy_replace_routes_to_slow_and_contract_guards_cancel() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    let first_id = fast_request_with(&mut h, "Build a rocket ship right here.");
    h.event(PLANNER, "model.result", json!({"request_id":first_id,"decision_json":json!({"route":"plan","concierge_reply":"Building a rocket."}).to_string()}), &corr).unwrap();
    let slow_id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":slow_id,"decision_json":json!({"action":{"skill":"place","args_json":"{\"x\":0,\"y\":70,\"z\":0,\"block\":\"minecraft:stone\"}"}}).to_string()}), &corr).unwrap();
    let place_action_id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Destroy this.","fast_concierge":true}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
    let steer_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let contract = steer_prompt["steering_contract"].as_str().unwrap();
    assert!(
        contract.contains("no further planner turn or world action"),
        "{contract}"
    );
    for word in [
        "destroy",
        "demolish",
        "tear down",
        "remove",
        "delete",
        "undo",
    ] {
        assert!(
            contract.contains(word),
            "missing {word} in steering_contract: {contract}"
        );
    }
    assert!(
        contract.contains("MUST be replace, never cancel"),
        "{contract}"
    );
    let steer_id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":steer_id,"decision_json":json!({"steer_kind":"replace","concierge_reply":"Okay, destroying it now."}).to_string()}), &corr).unwrap();
    h.event(BODY, "body.receipt", json!({"action_id":place_action_id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"cancelled\",\"evidence\":{}}}"}), &corr).unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    let slow_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(slow_prompt["active_request"], "Destroy this.");
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        2
    );
}

#[test]
fn stray_stt_fragment_contract_guides_clarification_and_guards_capability_ticket() {
    let mut h = MemoryHost::default();
    let corr = "2".repeat(32);
    let wire = json!({
        "method": "mc.state",
        "params": {
            "data": {
                "pos": {"x": -48, "y": 100, "z": 18},
                "near": [{"block": "minecraft:dirt", "pos": {"x": -48, "y": 98, "z": 18}}],
                "scan": [{"block": "minecraft:air", "pos": {"x": -48, "y": 101, "z": 18}}],
                "container_memory": [{"x": -40, "y": 90, "z": 10}],
                "blackboard": {"recentBuilds": []}
            }
        }
    })
    .to_string();
    h.event(
        WORLD,
        "world.observation",
        json!({"wire_json": wire}),
        &corr,
    )
    .unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Algeria","fast_concierge":true}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-concierge");
    let fast_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let fast_inst = fast_prompt["instruction"].as_str().unwrap();
    assert!(fast_inst.contains("Algeria"), "{fast_inst}");
    assert!(fast_inst.contains("in any language"), "{fast_inst}");
    assert!(fast_inst.contains("unrelated proper noun"), "{fast_inst}");
    assert!(fast_inst.contains("CLARIFY FIRST"), "{fast_inst}");
    assert!(
        fast_inst.contains(
            "only use movement acknowledgements like 'Coming over.' when the owner actually asked"
        ),
        "{fast_inst}"
    );
    let obs_wire = fast_prompt["observation_wire_json"].as_str().unwrap();
    let parsed_obs: Value = serde_json::from_str(obs_wire).unwrap();
    assert!(parsed_obs["params"]["data"]["pos"].is_object());
    for dropped in ["near", "scan", "container_memory", "blackboard"] {
        assert!(
            parsed_obs["params"]["data"].get(dropped).is_none(),
            "Fast concierge must omit bulky {dropped}"
        );
    }

    let fast_id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":fast_id,"decision_json":json!({"route":"answer","concierge_reply":"I heard 'Algeria'—did you want me to build or do something in Minecraft?"}).to_string()}), &corr).unwrap();
    assert_eq!(
        h.models.len(),
        1,
        "answer route must not invoke Slow planner"
    );

    let mut h2 = MemoryHost::default();
    let corr2 = "3".repeat(32);
    h2.event(USER, "user.request", json!({"intent":"Algeria"}), &corr2)
        .unwrap();
    let slow_prompt: Value =
        serde_json::from_str(h2.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let slow_inst = slow_prompt["instruction"].as_str().unwrap();
    assert!(
        slow_inst.contains("single-word voice-transcription fragments"),
        "{slow_inst}"
    );
    assert!(
        slow_inst.contains("completed_steps == total_steps"),
        "{slow_inst}"
    );
}

#[test]
fn non_question_come_here_steer_is_never_dropped_by_fast_question_and_qa_sees_prior_receipts() {
    let mut h = MemoryHost::default();
    let corr = "4".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent": "Build me a house right there.", "fast_concierge": true, "advertised_ops": ["mc.place", "mc.fill_area", "mc.query"]}),
        &corr,
    )
    .unwrap();
    let fast_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id": fast_id, "decision_json": json!({"route":"plan","concierge_reply":"Building the house."}).to_string()}),
        &corr,
    )
    .unwrap();
    let slow_id = h.models.last().unwrap().id.clone();
    let big_steps: Vec<Value> = (0..8)
        .map(|i| json!({"skill":"place","args_json":{"x":-70+i,"y":100,"z":3,"block":"minecraft:red_terracotta"}}))
        .collect();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": slow_id,
            "decision_json": json!({
                "construction_required": true,
                "completion_requirements": [],
                "action": {
                    "skill": "build_plan",
                    "args_json": json!({"steps": big_steps}).to_string()
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let build_id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text": "Come here.", "fast_concierge": true}),
        &corr,
    )
    .unwrap();
    let steer_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let contract = steer_prompt["steering_contract"].as_str().unwrap();
    assert!(
        contract.contains("Come here.") && contract.contains("MUST be replace"),
        "{contract}"
    );

    // Even if Fast mislabels "Come here." as steer_kind:"question" asking "Where should I build from?",
    // finish_steer must suppress the bogus question reply and forward "Come here." via steering::apply.
    let steer_id = h.models.last().unwrap().id.clone();
    let say_before = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .count();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id": steer_id, "decision_json": json!({"steer_kind":"question","concierge_reply":"Where should I build from?"}).to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count(),
        say_before,
        "must not speak bogus clarifying question"
    );
    let state_mid: Value =
        serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(
        state_mid["active"]["flight"]["superseded"], true,
        "misclassified imperative must supersede active flight"
    );
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id": build_id, "outcome_json": json!({"source":"actor","result":{"status":"cancelled","code":"superseded","evidence":{"completed_steps":1,"total_steps":8,"completed_cells":1,"removed_cells":0,"changed":[{"pos":{"x":-70,"y":100,"z":3},"to":"minecraft:red_terracotta"}]}}}).to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.last().unwrap().model, "minecraft-planner");
    let next_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(next_prompt["active_request"], "Come here.");
    assert_eq!(next_prompt["concierge_acked"], false);

    let next_slow = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": next_slow,
            "decision_json": json!({
                "construction_required": true,
                "completion_requirements": [],
                "action": {"skill":"build_plan","args_json":json!({"steps": big_steps}).to_string()}
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    let done_id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id": done_id, "outcome_json": json!({"source":"actor","result":{"status":"done","code":"build_plan_completed","evidence":{"completed_steps":8,"total_steps":8,"completed_cells":8,"removed_cells":0,"changed":[{"pos":{"x":-70,"y":100,"z":3},"to":"minecraft:red_terracotta"}]}}}).to_string()}),
        &corr,
    )
    .unwrap();

    // Complete that job and verify a follow-up question on a fresh turn sees prior_turn_receipts_json.
    let finish_id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id": finish_id, "decision_json": json!({"construction_required":true,"action":null,"disposition":"done","reply":"Done."}).to_string()}),
        &corr,
    )
    .unwrap();
    let corr2 = "5".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent": "What did you do?", "fast_concierge": true}),
        &corr2,
    )
    .unwrap();
    let qa_prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(qa_prompt["adapter_receipts_json"], json!([]));
    assert!(
        qa_prompt["prior_turn_receipts_json"]
            .to_string()
            .contains("red_terracotta"),
        "{}",
        qa_prompt["prior_turn_receipts_json"]
    );

    let qa_fast = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id": qa_fast, "decision_json": json!({"route":"answer","concierge_reply":"I placed red terracotta."}).to_string()}), &corr2).unwrap();
    let corr3 = "6".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent": "Follow me", "advertised_ops": ["mc.follow", "mc.goto"]}),
        &corr3,
    )
    .unwrap();
    let f_slow = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id": f_slow, "decision_json": json!({"action":{"skill":"follow_owner","args_json":"{\"dist\":3}"}}).to_string()}), &corr3).unwrap();
    let f_act = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        USER,
        "user.steer",
        json!({"text": "Isn’t that oak", "fast_concierge": true}),
        &corr3,
    )
    .unwrap();
    let q_id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id": q_id, "decision_json": json!({"steer_kind":"question","concierge_reply":"Yes, that is oak."}).to_string()}), &corr3).unwrap();
    let st_q: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(st_q["active"]["flight"]["superseded"], false);
    h.event(
        USER,
        "user.steer",
        json!({"text": "Come here.", "fast_concierge": true}),
        &corr3,
    )
    .unwrap();
    let cmd_id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id": cmd_id, "decision_json": json!({"steer_kind":"question","concierge_reply":"Where should I go?"}).to_string()}), &corr3).unwrap();
    let st_cmd: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(st_cmd["active"]["flight"]["superseded"], true);
    h.event(BODY, "body.receipt", json!({"action_id": f_act, "outcome_json": "{\"source\":\"actor\",\"result\":{\"status\":\"cancelled\",\"code\":\"superseded\"}}"}), &corr3).unwrap();
    let f_next: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(f_next["active_request"], "Come here.");
}
