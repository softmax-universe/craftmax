//! Offline policy tests. Authored completions are not live-model evidence.
use craftmax_minecraft_product::{BODY, PLANNER, USER, Step, skill, wake};
use coglet_types::Value as Cbor;
use coglet_guest_rust::{Action, Context, Event, Host, HostError, LlmRequest, Operation};
use serde_json::{Value, json};
use std::collections::BTreeMap;
#[derive(Default)]
struct MemoryHost { files: BTreeMap<String, Vec<u8>>, actions: Vec<Action>, models: Vec<LlmRequest>, step: u64 }
impl Host for MemoryHost {
    fn call(&mut self, op: Operation, bytes: &[u8]) -> i32 {
        match op {
            Operation::Emit => self.actions.push(coglet_types::decode_typed("common::action", bytes).unwrap()),
            Operation::Llm => self.models.push(coglet_types::decode_typed("abi::llm-request", bytes).unwrap()),
            _ => panic!("unexpected host operation"),
        }
        0
    }
    fn read_file(&mut self, p: &str) -> Result<Option<Vec<u8>>, HostError> { Ok(self.files.get(p).cloned()) }
    fn write_file(&mut self, p: &str, raw: &[u8]) -> Result<(), HostError> { self.files.insert(p.into(), raw.to_vec()); Ok(()) }
}
impl MemoryHost {
    fn event(&mut self, source: &str, kind: &str, payload: Value, corr: &str) -> Result<(), HostError> {
        self.step += 1;
        let e: Event = serde_json::from_value(json!({"source":source,"kind":kind,"payload":payload,
            "seq":self.step,"logical_time":self.step,"correlation_id":corr})).unwrap();
        wake(&mut Context::new(self, e.seq, e.logical_time, 7), &[e])
    }
    fn request(&mut self) -> String {
        self.event(USER, "user.request", json!({"intent":"please come beside me, then tell me when you arrive"}), &"1".repeat(32)).unwrap();
        self.models.last().unwrap().id.clone()
    }
    fn plan(&mut self, req: &str, action: Value) {
        self.event(PLANNER, "model.result", json!({"request_id":req,
            "decision_json":json!({"reply":"I'm coming over.","action":action}).to_string()}), &"1".repeat(32)).unwrap();
    }
}
fn step(name: &str, args: Value) -> Step { Step { skill:name.into(), args_json:args.to_string() } }
#[test]
fn installed_skills_reject_capability_injection_and_malformed_args() {
    assert_eq!(skill(&step("come", json!({}))).unwrap(), ("mc.goto", json!({})));
    assert_eq!(skill(&step("give", json!({"count":4}))).unwrap().0, "mc.give");
    for s in [step("mc.goto", json!({})), step("come", json!({"player":"p_other"})),
        step("goto", json!({"x":1,"z":2})), step("goto", json!({"x":1.5,"y":70,"z":2})),
        step("give", json!({"count":65})), step("query", json!({"what":"xray"})),
        step("place", json!({"x":0,"y":1,"z":0,"block":"../secrets"})),
        step("dig", json!({"x":0,"y":1,"z":0,"deadline_s":60}))] {
        assert!(skill(&s).is_err(), "{s:?}");
    }
}
#[test]
fn owner_request_stages_real_sdk_llm_without_world_effects() {
    let mut h = MemoryHost::default(); let req = h.request();
    assert_eq!(req.len(), 32);
    assert_eq!(h.models[0].capability, "llm.complete");
    assert_eq!(h.models[0].model, "minecraft-planner");
    let prompt = h.models[0].input["prompt"].as_text().unwrap();
    assert!(prompt.contains("please come beside me"));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
#[test]
fn exact_completion_dispatches_installed_skill_once() {
    let mut h = MemoryHost::default(); let req = h.request();
    h.plan(&"f".repeat(32), json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let acting = h.actions.iter().position(|a| a.capability == "product.report"
        && a.args["status"].as_text() == Some("working")).unwrap();
    let action = h.actions.iter().position(|a| a.capability == "minecraft.act").unwrap();
    assert!(acting < action);
    let calls: Vec<_> = h.actions.iter().filter(|a| a.capability == "minecraft.act").collect();
    assert_eq!(calls.len(), 1); assert_eq!(calls[0].args["op"].as_text(), Some("mc.goto"));
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
}
#[test]
fn only_exact_adapter_receipt_advances_and_preserves_fractional_evidence() {
    let mut h = MemoryHost::default(); let req = h.request();
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    let outcome = json!({"source":"adapter","result":{"status":"done","code":"arrived","evidence":{"pos":{"x":1.25,"y":70.0,"z":-0.001}}}}).to_string();
    h.event(BODY, "body.receipt", json!({"action_id":"wrong","outcome_json":outcome}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.len(), 1);
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":outcome}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.len(), 2);
    let prompt = h.models[1].input["prompt"].as_text().unwrap();
    assert!(prompt.contains("1.25") && prompt.contains("-0.001") && prompt.contains("arrived"));
    h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":outcome}), &"1".repeat(32)).unwrap();
    assert_eq!(h.models.len(), 2);
}
#[test]
fn local_or_started_outcome_never_advances_a_plan() {
    for outcome in [json!({"source":"local","result":{"status":"done"}}), json!({"source":"observation","status":"started"})] {
        let mut h = MemoryHost::default(); let req = h.request();
        h.plan(&req, json!({"skill":"come","args_json":"{}"}));
        let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":outcome.to_string()}), &"1".repeat(32)).unwrap();
        assert_eq!(h.models.len(), 1);
        assert!(h.actions.iter().any(|a| a.capability == "product.report" && a.args["status"].as_text() == Some("uncertain")));
    }
}
#[test]
fn cancellation_and_foreign_sources_cannot_publish_a_late_plan() {
    let mut h = MemoryHost::default(); let req = h.request();
    assert!(h.event(USER, "model.result", json!({}), &"1".repeat(32)).is_err());
    h.event(USER, "host.cancel", json!({}), &"1".repeat(32)).unwrap();
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
#[test]
fn rolling_dedupe_accepts_more_than_128_turns_without_replaying_old_sequences() {
    let mut h = MemoryHost::default();
    for i in 1..=260 {
        let corr = format!("{i:032x}");
        h.event(USER, "user.request", json!({"intent":"hello"}), &corr).unwrap();
        let request = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":request,
            "decision_json":json!({"reply":"Hello","action":null}).to_string()}), &corr).unwrap();
    }
    assert_eq!(h.models.len(), 260);
    let state: Value = serde_json::from_slice(h.files.values().next().unwrap()).unwrap();
    assert_eq!(state["requests"].as_array().unwrap().len(), 128);
    let e: Event = serde_json::from_value(json!({"source":USER,"kind":"user.request",
        "payload":{"intent":"old replay"},"seq":1,"logical_time":1,"correlation_id":format!("{:032x}",1)})).unwrap();
    wake(&mut Context::new(&mut h, 1, 1, 7), &[e]).unwrap();
    assert_eq!(h.models.len(), 260);
}

#[test]
fn confirmed_failure_statuses_preserve_adapter_reasons() {
    for (status, reason) in [("failed", "no_path"), ("stuck", "navigation_stuck"),
        ("timed_out", "deadline"), ("timeout", "deadline"), ("cancelled", "stopped"),
        ("rejected", "not_in_claim"), ("error", "internal_error")] {
        let mut h = MemoryHost::default();
        let req = h.request();
        h.plan(&req, json!({"skill":"come","args_json":"{}"}));
        let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
        let outcome = json!({"source":"adapter","result":{"status":status,"code":reason,"note":"adapter detail"}});
        h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":outcome.to_string()}), &"1".repeat(32)).unwrap();

        assert_eq!(h.models.len(), 2);
        let prompt: Value = serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        let receipt: Value = serde_json::from_str(prompt["adapter_receipts_json"][0].as_str().unwrap()).unwrap();
        assert_eq!(receipt["outcome"], outcome);
        let report = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
        let progress = report.args["progress"].as_map().unwrap();
        let done = progress.iter().find(|(k, _)| k.as_text() == Some("done")).unwrap();
        assert_eq!(i128::from(done.1.as_integer().unwrap()), 0, "{status}");
        assert!(!h.actions.iter().any(|a| a.args.get("status").and_then(|v| v.as_text()) == Some("uncertain")));
        assert_eq!(h.actions.iter().filter(|a| a.capability == "minecraft.act").count(), 1);
    }
}
#[test]
fn reports_carry_one_reconciled_mission_progress_per_request() {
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
    let outcome =
        json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":outcome}),
        &"1".repeat(32),
    )
    .unwrap();
    let second = h.models.last().unwrap().id.clone();
    h.plan(&second, json!({"skill":"come","args_json":"{}"}));
    let second_action = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    let rejected = json!({"source":"adapter","result":{"status":"rejected","code":"not_in_claim"}});
    h.event(BODY, "body.receipt", json!({"action_id":second_action,"outcome_json":rejected.to_string()}), &"1".repeat(32)).unwrap();
    let third = h.models.last().unwrap().id.clone();
    h.plan(&third, json!(null));
    let reports: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "product.report")
        .collect();
    assert_eq!(
        reports.len(),
        6,
        "planning, two action/receipt pairs, needs help"
    );
    let uint = |v: &Cbor| u64::try_from(i128::from(v.as_integer().unwrap())).unwrap();
    let mut last_done = 0;
    for r in &reports {
        assert_eq!(r.args["mission"].as_text(), Some("1".repeat(32).as_str()));
        assert!(
            r.args["intent"]
                .as_text()
                .unwrap()
                .contains("come beside me")
        );
        let progress: BTreeMap<_, _> = r.args["progress"]
            .as_map()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.as_text().unwrap().to_string(), v.clone()))
            .collect();
        let (done, total) = (uint(&progress["done"]), uint(&progress["total"]));
        assert!(
            done <= total && done >= last_done,
            "bounded monotonic progress"
        );
        assert_eq!(progress["unit"].as_text(), Some("steps"));
        last_done = done;
    }
    let first = &reports[0].args;
    assert_eq!(
        (first["status"].as_text(), first["intent_status"].as_text()),
        (Some("planning"), Some("working"))
    );
    let last = &reports[5].args;
    assert_eq!(
        (last["status"].as_text(), last["intent_status"].as_text()),
        (Some("needs_help"), Some("needs_help"))
    );
    assert_eq!(last_done, 1);
    assert_eq!(uint(&last["receipts"]), 2);
}
#[test]
fn terminal_disposition_uses_structure_and_confirmed_receipts() {
    for (step, disposition, expected, silent) in [
        (None, None, "needs_help", false),
        (None, Some("needs_help"), "needs_help", false),
        (None, Some("done"), "done", false),
        (Some(("come", "{}", "done")), None, "needs_help", false),
        (Some(("come", "{}", "done")), Some("done"), "done", false),
        (Some(("stop", "{}", "done")), Some("done"), "done", false),
        (Some(("come", "{}", "done")), Some("needs_help"), "needs_help", false),
        (Some(("come", "{}", "timed_out")), None, "needs_help", false),
        (Some(("come", "{}", "timed_out")), Some("done"), "needs_help", false),
        (Some(("query", r#"{"what":"inventory"}"#, "done")), None, "needs_help", false),
        (None, Some("unknown"), "failed", false),
        (None, Some("done"), "needs_help", true),
        (Some(("come", "{}", "done")), Some("done"), "needs_help", true),
        (Some(("query", r#"{"what":"inventory"}"#, "done")), Some("done"), "needs_help", true),
    ] {
        let mut h = MemoryHost::default();
        let mut req = h.request();
        if let Some((skill, args_json, status)) = step {
            h.plan(&req, json!({"skill":skill,"args_json":args_json}));
            let action = h.actions.iter().find(|a| a.capability == "minecraft.act").unwrap();
            let receipt = json!({"source":"adapter","result":{"status":status}});
            h.event(BODY, "body.receipt", json!({"action_id":action.id,"outcome_json":receipt.to_string()}), &"1".repeat(32)).unwrap();
            req = h.models.last().unwrap().id.clone();
        }
        let mut decision = json!({"reply":"Same reply for every disposition.","action":null});
        if silent {
            decision["reply"] = json!("");
        }
        if let Some(disposition) = disposition {
            decision["disposition"] = json!(disposition);
        }
        h.event(PLANNER, "model.result", json!({"request_id":req,
            "decision_json":decision.to_string()}), &"1".repeat(32)).unwrap();
        let last = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
        assert_eq!(last.args["intent_status"].as_text(), Some(expected), "{step:?} {disposition:?} {silent}");
        // A finished mission never reads as unfinished steps (an answer-only mission is 1/1, not 0/1).
        let progress = last.args["progress"].as_map().unwrap();
        let get = |name: &str| i128::from(progress.iter().find(|(k, _)| k.as_text() == Some(name)).unwrap().1.as_integer().unwrap());
        assert!(get("done") <= get("total"), "{step:?}");
        if expected == "done" {
            assert_eq!(get("done"), get("total"), "{step:?} {disposition:?}");
        }
    }
}
#[test]
fn intent_status_maps_every_product_status_to_native_vocabulary() {
    for (status, native) in [
        ("planning", "working"),
        ("working", "working"),
        ("uncertain", "needs_help"),
        ("answered", "done"),
        ("needs_help", "needs_help"),
        ("failed", "failed"),
        ("refused", "failed"),
        ("bounded", "failed"),
        ("cancelled", "failed"),
    ] {
        assert_eq!(
            craftmax_minecraft_product::intent_status(status).0,
            native,
            "{status}"
        );
    }
}
#[test]
fn world_surprise_is_bounded_data_for_the_next_plan_and_never_authority() {
    use craftmax_minecraft_product::WORLD;
    let mut h = MemoryHost::default();
    let req = h.request();
    let before = h.actions.len();
    h.event(
        WORLD,
        "world.surprise",
        json!({"reason":"block_changed","key":"1,64,2"}),
        &"1".repeat(32),
    )
    .unwrap();
    assert!(
        h.event(
            BODY,
            "world.surprise",
            json!({"reason":"block_changed","key":"1,64,2"}),
            &"1".repeat(32)
        )
        .is_err(),
        "foreign source"
    );
    assert!(
        h.event(
            WORLD,
            "world.surprise",
            json!({"reason":"","key":"k"}),
            &"1".repeat(32)
        )
        .is_err(),
        "empty reason"
    );
    assert!(
        h.event(
            WORLD,
            "world.surprise",
            json!({"reason":"r","key":"k".repeat(129)}),
            &"1".repeat(32)
        )
        .is_err(),
        "oversized key"
    );
    assert_eq!(
        h.actions.len(),
        before,
        "a surprise emits nothing and cannot start an action"
    );
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let outcome =
        json!({"source":"adapter","result":{"status":"done","code":"arrived"}}).to_string();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":outcome}),
        &"1".repeat(32),
    )
    .unwrap();
    let prompt = h.models.last().unwrap().input["prompt"]
        .as_text()
        .unwrap()
        .to_string();
    assert!(prompt.contains("block_changed:1,64,2"), "{prompt}");
}
#[test]
fn a_retried_action_is_judged_by_its_latest_receipt() {
    for (second, expected) in [("come", "done"), ("stop", "needs_help")] {
        let mut h = MemoryHost::default();
        let mut req = h.request();
        for (skill, status) in [("come", "rejected"), (second, "done")] {
            h.plan(&req, json!({"skill":skill,"args_json":"{}"}));
            let action = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
            let receipt = json!({"source":"adapter","result":{"status":status}});
            h.event(BODY, "body.receipt", json!({"action_id":action,"outcome_json":receipt.to_string()}), &"1".repeat(32)).unwrap();
            req = h.models.last().unwrap().id.clone();
        }
        let decision = json!({"reply":"All set.","action":null,"disposition":"done"});
        h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":decision.to_string()}), &"1".repeat(32)).unwrap();
        let last = h.actions.iter().rfind(|a| a.capability == "product.report").unwrap();
        assert_eq!(last.args["intent_status"].as_text(), Some(expected), "{second}");
    }
}
