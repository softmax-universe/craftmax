//! Offline policy tests. Authored completions are not live-model evidence.
use coglet_guest_rust::{Context, Event};
use coglet_types::Value as Cbor;
use craftmax_minecraft_product::{BODY, PLANNER, Step, USER, skill, wake};
use serde_json::{Value, json};
use std::collections::BTreeMap;
mod common;
use common::MemoryHost;
#[test]
fn steering_drops_batch_and_replans_after_inflight_receipt() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    let actions = json!([{"skill":"query","args_json":"{\"what\":\"ground\"}"},
        {"skill":"query","args_json":"{\"what\":\"inventory\"}"}]);
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"actions":actions}).to_string()}),
        &corr,
    )
    .unwrap();
    let flight = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let snapshot = json!({"pos":{"x":1.25,"y":70,"z":2}});
    h.event(
        USER,
        "user.steer",
        json!({"text":"Make the park five times larger",
        "owner_snapshot_json":snapshot.to_string()}),
        &corr,
    )
    .unwrap();
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(state["active"]["queue"], json!([]));
    assert_eq!(state["active"]["flight"]["id"], flight);
    assert_eq!(h.models.len(), 1, "wait for the one in-flight operation");
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":flight,
        "outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        prompt["owner_request"]
            .as_str()
            .unwrap()
            .contains("five times larger")
    );
    assert_eq!(prompt["command_owner_snapshot"], snapshot);
}
#[test]
fn steering_after_reply_only_commit_replans_the_settled_goal() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"reply":"Old reply","action":null}).to_string()}),
        &corr,
    )
    .unwrap();
    h.event(
        USER,
        "user.steer",
        json!({"text":"Make the park larger"}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
    assert!(
        h.models.last().unwrap().input["prompt"]
            .as_text()
            .unwrap()
            .contains("park larger")
    );
}
#[test]
fn mismatched_steering_does_not_reactivate_a_settled_job() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,
        "decision_json":json!({"action":null,"disposition":"needs_help"}).to_string()}),
        &corr,
    )
    .unwrap();
    h.event(
        USER,
        "user.steer",
        json!({"text":"wrong turn"}),
        &"9".repeat(32),
    )
    .unwrap();
    h.event(
        USER,
        "user.request",
        json!({"intent":"New goal"}),
        &"2".repeat(32),
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
}
#[test]
fn steering_invalidates_pending_model_and_rejects_foreign_source() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let corr = "1".repeat(32);
    assert!(
        h.event(BODY, "user.steer", json!({"text":"foreign"}), &corr)
            .is_err()
    );
    h.event(
        USER,
        "user.steer",
        json!({"text":"Use a bigger park"}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
fn step(name: &str, args: Value) -> Step {
    Step {
        skill: name.into(),
        args_json: args.to_string(),
    }
}
#[test]
fn installed_skills_reject_capability_injection_and_malformed_args() {
    assert_eq!(
        skill(&step("come", json!({}))).unwrap(),
        ("mc.goto", json!({}))
    );
    assert!(skill(&step("give", json!({"count":4}))).is_err());
    for s in [
        step("mc.goto", json!({})),
        step("come", json!({"player":"p_other"})),
        step("goto", json!({"x":1,"z":2})),
        step("goto", json!({"x":1.5,"y":70,"z":2})),
        step("give", json!({"count":65})),
        step("query", json!({"what":"xray"})),
        step("place", json!({"x":0,"y":1,"z":0,"block":"../secrets"})),
        step("dig", json!({"x":0,"y":1,"z":0,"deadline_s":60})),
    ] {
        assert!(skill(&s).is_err(), "{s:?}");
    }
}
#[test]
fn general_follow_and_long_range_goto_preserve_observed_targets() {
    for args in [
        json!({"entity":"h_dot","dist":2,"seconds":60}),
        json!({"entity":"e_cow","dist":3,"seconds":30}),
        json!({"player":"p_friend","dist":2,"seconds":10}),
    ] {
        assert_eq!(
            skill(&step("follow", args.clone())).unwrap(),
            ("mc.follow", args)
        );
    }
    for args in [
        json!({"x":10000,"y":88,"z":-10000}),
        json!({"entity":"h_dot"}),
        json!({"player":"p_friend"}),
    ] {
        assert_eq!(
            skill(&step("goto", args.clone())).unwrap(),
            ("mc.goto", args)
        );
    }
    for args in [
        json!({"entity":"Dot","dist":2,"seconds":30}),
        json!({"entity":"h_dot","player":"p_friend","dist":2,"seconds":30}),
        json!({"entity":12,"dist":2,"seconds":30}),
    ] {
        assert!(skill(&step("follow", args)).is_err());
    }
    for args in [
        json!({"entity":"h_dot","x":1,"y":2,"z":3}),
        json!({"y":88}),
        json!({"x":30000001,"y":88,"z":0}),
    ] {
        assert!(skill(&step("goto", args)).is_err());
    }
    let catalog: Value = serde_json::from_str(include_str!("../catalog.json")).unwrap();
    let skills = catalog["skills"].as_array().unwrap();
    let follow = skills.iter().find(|s| s["id"] == "follow").unwrap()["description"]
        .as_str()
        .unwrap();
    assert!(follow.contains("[AI] Dot") && follow.contains("entity"));
    let go = skills.iter().find(|s| s["id"] == "goto").unwrap()["description"]
        .as_str()
        .unwrap();
    assert!(go.contains("NOT travel distance"));
}
#[test]
fn owner_request_stages_real_sdk_llm_without_world_effects() {
    let mut h = MemoryHost::default();
    let req = h.request();
    assert_eq!(req.len(), 32);
    assert_eq!(h.models[0].capability, "llm.complete");
    assert_eq!(h.models[0].model, "minecraft-planner");
    let prompt = h.models[0].input["prompt"].as_text().unwrap();
    assert!(prompt.contains("please come beside me"));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
#[test]
fn exact_completion_dispatches_installed_skill_once() {
    let mut h = MemoryHost::default();
    let req = h.request();
    h.plan(&"f".repeat(32), json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    let admitted = h
        .actions
        .iter()
        .position(|a| {
            a.capability == "product.report" && a.args["status"].as_text() == Some("planning")
        })
        .unwrap();
    let action = h
        .actions
        .iter()
        .position(|a| a.capability == "minecraft.act")
        .unwrap();
    assert!(admitted < action);
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "product.report")
            .count(),
        1
    );
    let calls: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .collect();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].args["op"].as_text(), Some("mc.goto"));
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
}
#[test]
fn only_exact_adapter_receipt_advances_and_preserves_fractional_evidence() {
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
    let outcome = json!({"source":"adapter","result":{"status":"done","code":"arrived","evidence":{"pos":{"x":1.25,"y":70.0,"z":-0.001}}}}).to_string();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":"wrong","outcome_json":outcome}),
        &"1".repeat(32),
    )
    .unwrap();
    assert_eq!(h.models.len(), 1);
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":outcome}),
        &"1".repeat(32),
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
    let prompt = h.models[1].input["prompt"].as_text().unwrap();
    assert!(prompt.contains("1.25") && prompt.contains("-0.001") && prompt.contains("arrived"));
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":outcome}),
        &"1".repeat(32),
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
}
#[test]
fn local_or_started_outcome_never_advances_a_plan() {
    for outcome in [
        json!({"source":"local","result":{"status":"done"}}),
        json!({"source":"observation","status":"started"}),
    ] {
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
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":outcome.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        assert_eq!(h.models.len(), 1);
        assert!(
            h.actions.iter().any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("uncertain"))
        );
    }
}
#[test]
fn cancellation_and_foreign_sources_cannot_publish_a_late_plan() {
    let mut h = MemoryHost::default();
    let req = h.request();
    assert!(
        h.event(USER, "model.result", json!({}), &"1".repeat(32))
            .is_err()
    );
    h.event(USER, "host.cancel", json!({}), &"1".repeat(32))
        .unwrap();
    h.plan(&req, json!({"skill":"come","args_json":"{}"}));
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
}
#[test]
fn rolling_dedupe_accepts_more_than_128_turns_without_replaying_old_sequences() {
    let mut h = MemoryHost::default();
    for i in 1..=260 {
        let corr = format!("{i:032x}");
        h.event(USER, "user.request", json!({"intent":"hello"}), &corr)
            .unwrap();
        let request = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":request,
            "decision_json":json!({"reply":"Hello","action":null}).to_string()}),
            &corr,
        )
        .unwrap();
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
    for (status, reason) in [
        ("failed", "no_path"),
        ("stuck", "navigation_stuck"),
        ("timed_out", "deadline"),
        ("timeout", "deadline"),
        ("cancelled", "stopped"),
        ("rejected", "not_in_claim"),
        ("error", "internal_error"),
    ] {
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
        let outcome = json!({"source":"adapter","result":{"status":status,"code":reason,"note":"adapter detail"}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":outcome.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();

        assert_eq!(h.models.len(), 2);
        let prompt: Value =
            serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        let receipt: Value =
            serde_json::from_str(prompt["adapter_receipts_json"][0].as_str().unwrap()).unwrap();
        assert_eq!(receipt["outcome"], outcome);
        let report = h
            .actions
            .iter()
            .rfind(|a| a.capability == "product.report")
            .unwrap();
        let progress = report.args["progress"].as_map().unwrap();
        let done = progress
            .iter()
            .find(|(k, _)| k.as_text() == Some("done"))
            .unwrap();
        assert_eq!(i128::from(done.1.as_integer().unwrap()), 0, "{status}");
        assert!(
            !h.actions
                .iter()
                .any(|a| a.args.get("status").and_then(|v| v.as_text()) == Some("uncertain"))
        );
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "minecraft.act")
                .count(),
            1
        );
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
    h.plan(
        &second,
        json!({"skill":"goto","args_json":"{\"x\":1,\"y\":70,\"z\":1}"}),
    );
    let second_action = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let rejected = json!({"source":"adapter","result":{"status":"rejected","code":"not_in_claim"}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":second_action,"outcome_json":rejected.to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    let third = h.models.last().unwrap().id.clone();
    h.plan(&third, json!(null));
    let reports: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "product.report")
        .collect();
    assert_eq!(
        reports.len(),
        2,
        "mission admission and needs help only; no per-action or round-trip reports"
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
    let last = &reports.last().unwrap().args;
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
        (
            Some(("come", "{}", "done")),
            Some("needs_help"),
            "needs_help",
            false,
        ),
        (Some(("come", "{}", "timed_out")), None, "needs_help", false),
        (
            Some(("come", "{}", "timed_out")),
            Some("done"),
            "needs_help",
            false,
        ),
        (
            Some(("query", r#"{"what":"inventory"}"#, "done")),
            None,
            "needs_help",
            false,
        ),
        (None, Some("unknown"), "working", false),
        (None, Some("done"), "needs_help", true),
        (
            Some(("come", "{}", "done")),
            Some("done"),
            "needs_help",
            true,
        ),
        (
            Some(("query", r#"{"what":"inventory"}"#, "done")),
            Some("done"),
            "needs_help",
            true,
        ),
    ] {
        let mut h = MemoryHost::default();
        let mut req = h.request();
        if let Some((skill, args_json, status)) = step {
            h.plan(&req, json!({"skill":skill,"args_json":args_json}));
            let action = h
                .actions
                .iter()
                .find(|a| a.capability == "minecraft.act")
                .unwrap();
            let receipt = json!({"source":"adapter","result":{"status":status}});
            h.event(
                BODY,
                "body.receipt",
                json!({"action_id":action.id,"outcome_json":receipt.to_string()}),
                &"1".repeat(32),
            )
            .unwrap();
            req = h.models.last().unwrap().id.clone();
        }
        let mut decision = json!({"reply":"Same reply for every disposition.","action":null,"construction_required":false});
        if silent {
            decision["reply"] = json!("");
        }
        if let Some(disposition) = disposition {
            decision["disposition"] = json!(disposition);
        }
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,
            "decision_json":decision.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        let last = h
            .actions
            .iter()
            .rfind(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(
            last.args["intent_status"].as_text(),
            Some(expected),
            "{step:?} {disposition:?} {silent}"
        );
        // A finished mission never reads as unfinished steps (an answer-only mission is 1/1, not 0/1).
        let progress = last.args["progress"].as_map().unwrap();
        let get = |name: &str| {
            i128::from(
                progress
                    .iter()
                    .find(|(k, _)| k.as_text() == Some(name))
                    .unwrap()
                    .1
                    .as_integer()
                    .unwrap(),
            )
        };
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
fn a_surprised_action_cannot_be_retried_or_claimed_complete() {
    for (second, expected) in [("come", "needs_help"), ("stop", "needs_help")] {
        let mut h = MemoryHost::default();
        let mut req = h.request();
        for (skill, status) in [("come", "rejected"), (second, "done")] {
            let count = h
                .actions
                .iter()
                .filter(|a| a.capability == "minecraft.act")
                .count();
            h.plan(&req, json!({"skill":skill,"args_json":"{}"}));
            if status == "done" && second == "come" {
                assert_eq!(
                    h.actions
                        .iter()
                        .filter(|a| a.capability == "minecraft.act")
                        .count(),
                    count
                );
                req = h.models.last().unwrap().id.clone();
                continue;
            }
            let action = h
                .actions
                .iter()
                .rfind(|a| a.capability == "minecraft.act")
                .unwrap()
                .id
                .clone();
            let receipt = json!({"source":"adapter","result":{"status":status}});
            h.event(
                BODY,
                "body.receipt",
                json!({"action_id":action,"outcome_json":receipt.to_string()}),
                &"1".repeat(32),
            )
            .unwrap();
            req = h.models.last().unwrap().id.clone();
        }
        let decision = json!({"reply":"All set.","action":null,"disposition":"done","construction_required":false});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        let last = h
            .actions
            .iter()
            .rfind(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(
            last.args["intent_status"].as_text(),
            Some(expected),
            "{second}"
        );
    }
}

#[test]
fn native_composites_and_owner_follow_match_the_wire_arguments() {
    let cases = [
        (
            "fill_area",
            "mc.fill_area",
            json!({"x":3,"y":70,"z":3,"x2":0,"y2":70,"z2":0,"block":"minecraft:oak_planks","hollow":false}),
        ),
        (
            "clear_area",
            "mc.clear_area",
            json!({"x":0,"y":72,"z":0,"x2":3,"y2":70,"z2":3,"blocks":["minecraft:dirt"],"floor_y":69}),
        ),
        (
            "blueprint",
            "mc.blueprint",
            json!({"x":0,"y":70,"z":0,"shape":"wall","block":"minecraft:oak_planks","size":{"x":4,"y":3,"z":1}}),
        ),
        ("follow", "mc.follow", json!({"dist":2,"seconds":60})),
    ];
    for (name, op, args) in cases {
        let mut h = MemoryHost::default();
        h.event(
            USER,
            "user.request",
            json!({"intent":"Help me","advertised_ops":[op]}),
            &"1".repeat(32),
        )
        .unwrap();
        let req = h.models[0].id.clone();
        h.plan(&req, json!({"skill": name, "args_json": args.to_string()}));
        let capability = if matches!(name, "clear_area" | "blueprint") {
            "actor.assign_program"
        } else {
            "minecraft.act"
        };
        let action = h
            .actions
            .iter()
            .find(|a| a.capability == capability)
            .unwrap();
        if name == "blueprint" {
            let wire: Value =
                serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
            assert_eq!(
                wire,
                json!({"program":"build_plan","params":{"steps":[{"op":op,"args":args}]}})
            );
            continue;
        }
        if name == "clear_area" {
            let wire: Value =
                serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
            assert_eq!(wire, json!({"program":"clear_area","params":args}));
            continue;
        }
        assert_eq!(action.args["op"].as_text(), Some(op));
        let mut expected = args.clone();
        if op == "mc.follow" {
            expected["seconds"] = json!(5);
        }
        assert_eq!(
            serde_json::from_str::<Value>(action.args["args_json"].as_text().unwrap()).unwrap(),
            expected
        );
    }
}

#[test]
fn native_composites_reject_invalid_arguments_and_geometry() {
    for s in [
        step(
            "fill_area",
            json!({"x":0,"y":70,"z":0,"x2":96,"y2":70,"z2":0,"block":"minecraft:stone"}),
        ),
        step(
            "fill_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"block":"minecraft:stone","hollow":"false"}),
        ),
        step(
            "fill_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":2048,"z2":0,"block":"minecraft:stone"}),
        ),
        step(
            "fill_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0}),
        ),
        step(
            "clear_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"floor_y":69,"blocks":["minecraft:dirt","minecraft:dirt"]}),
        ),
        step(
            "clear_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"floor_y":69,"blocks":[]}),
        ),
        step(
            "clear_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"floor_y":2048}),
        ),
        step(
            "blueprint",
            json!({"x":0,"y":70,"z":0,"shape":"roof","block":"minecraft:stone","size":{"x":2,"y":1,"z":2}}),
        ),
        step(
            "blueprint",
            json!({"x":0,"y":70,"z":0,"shape":"floor","block":"minecraft:stone","size":{"x":2,"y":2,"z":2}}),
        ),
        step(
            "blueprint",
            json!({"x":0,"y":70,"z":0,"shape":"floor","block":"minecraft:stone","size":{"x":2,"y":1,"z":2,"roof":false}}),
        ),
        step(
            "blueprint",
            json!({"x":30_000_000,"y":70,"z":0,"shape":"floor","block":"minecraft:stone","size":{"x":2,"y":1,"z":2}}),
        ),
        step("follow", json!({"player":"Dot","dist":3,"seconds":4})),
        step("follow", json!({"dist":9,"seconds":4})),
        step("follow", json!({"dist":3,"seconds":61})),
        step("follow", json!({"dist":3,"seconds":1.5})),
        step("follow", json!({"seconds":1})),
    ] {
        assert!(skill(&s).is_err(), "{s:?}");
    }
}

#[test]
fn silent_query_and_build_continue_within_the_turn_then_speak_explicitly() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a small platform","play_profile":"creative-sandbox",
        "advertised_ops":["mc.query","mc.fill_area"]}),
        &corr,
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["play_profile"], "creative-sandbox");
    let skills = prompt["catalog"]["skills"].as_array().unwrap();
    assert_eq!(
        skills
            .iter()
            .map(|skill| skill["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        [
            "request_capability",
            "query",
            "fill_area",
            "build_plan",
            "expand_build_brief",
            "compose_site_plan",
            "refine_build_details",
            "kb_search",
            "kb_read",
            "blueprint_plan",
            "knowledge_plan",
            "skill_search",
            "skill_read",
            "skill_run"
        ]
    );
    for (name, args, thought, code, evidence) in [
        (
            "query",
            json!({"what":"ground"}),
            "Checking ground",
            "queried",
            json!({"ground":{"pos":{"x":0,"y":69,"z":0},"block":"minecraft:stone"}}),
        ),
        (
            "fill_area",
            json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"block":"minecraft:stone"}),
            "Placing the platform",
            "area_filled",
            json!({"completed":2,"changed":[{"pos":{"x":0,"y":70,"z":0},"from":"minecraft:air","to":"minecraft:stone"},{"pos":{"x":1,"y":70,"z":0},"from":"minecraft:air","to":"minecraft:stone"}],"skipped":[]}),
        ),
    ] {
        let req = h.models.last().unwrap().id.clone();
        let decision = json!({"thought":thought,"reply":null,"action":{"skill":name,"args_json":args.to_string()}});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
        let status = h
            .actions
            .iter()
            .rfind(|a| a.capability == "product.thought")
            .unwrap();
        assert_eq!(status.args["text"].as_text(), Some(thought));
        let action = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let receipt =
            json!({"source":"adapter","result":{"status":"done","code":code,"evidence":evidence}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":receipt.to_string()}),
            &corr,
        )
        .unwrap();
        let prompt = h.models.last().unwrap().input["prompt"].as_text().unwrap();
        assert!(prompt.contains(code));
    }
    assert_eq!(h.models.len(), 3);
    assert!(
        h.models[2].input["prompt"]
            .as_text()
            .unwrap()
            .contains("queried")
    );
    let req = h.models[2].id.clone();
    let decision = json!({"reply":"I placed the two-block platform.","action":null});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &corr,
    )
    .unwrap();
    let replies: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .collect();
    assert_eq!(replies.len(), 1);
    assert_eq!(
        replies[0].args["text"].as_text(),
        Some("I placed the two-block platform.")
    );
}

#[test]
fn repeated_come_after_arrival_and_same_reply_finish_cleanly_without_spam() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Come here."}), &corr)
        .unwrap();
    let prompt = h.models[0].input["prompt"].as_text().unwrap();
    assert!(prompt.contains("or set action to null immediately once the request is satisfied"));
    assert!(prompt.contains("or null when the request is satisfied"));
    assert!(
        prompt.contains("Reply in English unless the player clearly asks for another language.")
    );
    let come = json!({"skill":"come","args_json":"{}"});
    let decide = |h: &mut MemoryHost, reply: &str, action: &Value| {
        let req = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":req,
            "decision_json":json!({"reply":reply,"action":action,"disposition":if h.models.len() == 1 { Value::Null } else { json!("done") },"construction_required":false}).to_string()}), &"1".repeat(32)).unwrap();
    };
    decide(&mut h, "Coming to you now.", &come);
    let action = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let receipt = json!({"source":"adapter","result":{"status":"done","code":"arrived"}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":receipt.to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(h.models.len(), 2);
    // The model repeats the already-succeeded come and the same reply.
    decide(&mut h, "Coming to you now.", &come);
    let says = |h: &MemoryHost| {
        h.actions
            .iter()
            .filter(|a| a.capability == "face.say")
            .count()
    };
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1,
        "duplicate come must not dispatch"
    );
    assert_eq!(says(&h), 1, "duplicate reply must not be spoken");
    assert_eq!(
        h.models.len(),
        2,
        "job finishes without another model round"
    );
    assert!(h.actions.iter().any(
        |a| a.capability == "product.report" && a.args["status"].as_text() == Some("answered")
    ));
    // A distinct final reply is still spoken once and the job stays finished.
    let state: Value = serde_json::from_slice(h.files.values().next().unwrap()).unwrap();
    assert!(state["active"].is_null());
}

#[test]
fn thought_with_omitted_reply_never_speaks() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let decision =
        json!({"thought":"Waiting for a visible target","action":null,"disposition":"needs_help"});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &"1".repeat(32),
    )
    .unwrap();
    assert!(h.actions.iter().any(|a| a.capability == "product.thought"));
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
}

#[test]
fn absent_composites_stay_unavailable_after_a_query() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a platform","advertised_ops":["mc.query","mc.place"]}),
        &corr,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    h.plan(
        &req,
        json!({"skill":"query","args_json":"{\"what\":\"ground\"}"}),
    );
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let result = json!({"source":"adapter","result":{"status":"done","code":"queried"}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":result.to_string()}),
        &corr,
    )
    .unwrap();
    let follow_up = &h.models[1];
    let prompt: Value = serde_json::from_str(follow_up.input["prompt"].as_text().unwrap()).unwrap();
    let skills = prompt["catalog"]["skills"].as_array().unwrap();
    assert_eq!(
        skills
            .iter()
            .map(|skill| skill["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        [
            "request_capability",
            "query",
            "place",
            "build_plan",
            "expand_build_brief",
            "compose_site_plan",
            "refine_build_details",
            "kb_search",
            "kb_read",
            "blueprint_plan",
            "knowledge_plan",
            "skill_search",
            "skill_read",
            "skill_run"
        ]
    );
    let req = follow_up.id.clone();
    let args = json!({"x":0,"y":70,"z":0,"x2":1,"y2":70,"z2":0,"block":"minecraft:stone"});
    h.plan(
        &req,
        json!({"skill":"fill_area","args_json":args.to_string()}),
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        1
    );
    assert_eq!(h.models.len(), 3);
}

#[test]
fn clear_accepts_sixteen_max_length_ids_with_a_bounded_argument_payload() {
    let blocks: Vec<_> = (0..16)
        .map(|i| format!("test:{i:02}{}", "a".repeat(121)))
        .collect();
    let args = json!({"x":-30000000,"y":2047,"z":30000000,"x2":-30000000,"y2":2047,"z2":30000000,
        "floor_y":2046,"blocks":blocks});
    let mut action = step("clear_area", args.clone());
    assert!(action.args_json.len() > 2048);
    assert_eq!(
        skill(&action).unwrap(),
        (
            "actor.assign_program",
            json!({"program":"clear_area","params":args})
        )
    );
    action
        .args_json
        .push_str(&" ".repeat(4096 - action.args_json.len()));
    assert!(skill(&action).is_ok());
    action.args_json.push(' ');
    assert!(skill(&action).is_err());
}

#[test]
fn native_clear_without_a_floor_is_refused_before_dispatch() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"Clear this structure","advertised_ops":["mc.clear_area"]}),
        &"1".repeat(32),
    )
    .unwrap();
    let req = h.models[0].id.clone();
    let args = json!({"x":0,"y":69,"z":0,"x2":0,"y2":71,"z2":0});
    h.plan(
        &req,
        json!({"skill":"clear_area","args_json":args.to_string()}),
    );
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert_eq!(h.models.len(), 2, "invalid clear replans without dispatch");
    assert!(
        prompt_json(&h, 1)["plan_validation_errors"][0]["reason"]
            .as_str()
            .unwrap()
            .contains("clear_area")
    );
}

#[test]
fn planner_distinguishes_command_snapshot_from_later_world_state() {
    let captured = json!({"pos":{"x":1.25,"y":70,"z":0},"looking_at":{"x":3,"y":70,"z":0}});
    let later = json!({"method":"mc.state","params":{"data":{"owner":{"snapshot":{"looking_at":{"x":9,"y":70,"z":0}}}}}}).to_string();
    for expected in [captured.clone(), Value::Null] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            craftmax_minecraft_product::WORLD,
            "world.observation",
            json!({"wire_json":later}),
            &corr,
        )
        .unwrap();
        let mut payload = json!({"intent":"Clear this","advertised_ops":["mc.query"]});
        if !expected.is_null() {
            payload["owner_snapshot_json"] = json!(captured.to_string());
        }
        h.event(USER, "user.request", payload, &corr).unwrap();
        let req = h.models[0].id.clone();
        h.plan(
            &req,
            json!({"skill":"query","args_json":"{\"what\":\"ground\"}"}),
        );
        let action = h
            .actions
            .iter()
            .find(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let outcome = json!({"source":"adapter","result":{"status":"done","code":"queried"}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":outcome.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(h.models.len(), 2);
        for model in h.models {
            let prompt: Value =
                serde_json::from_str(model.input["prompt"].as_text().unwrap()).unwrap();
            assert_eq!(prompt["command_owner_snapshot"], expected);
            assert_eq!(prompt["observation_wire_json"], later);
            let instruction = prompt["instruction"].as_str().unwrap();
            assert!(instruction.contains("treat the target as unknown and ask for clarification"));
            assert!(instruction.contains("Never substitute later gaze or position"));
        }
    }
}

#[test]
fn a_composite_receipt_with_skipped_cells_never_completes_the_mission() {
    for (evidence, expected) in [
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}},{"pos":{"x":1,"y":70,"z":0}}],"skipped":[]}),
            "done",
        ),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}],"skipped":[{"pos":"0,70,0","code":"occupied"}]}),
            "needs_help",
        ),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}],"skipped":[{"pos":"0,70,0","code":"already_air"},{"pos":"1,70,0","code":"filtered"}]}),
            "done",
        ),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}],"skipped":[{"pos":"0,70,0","code":"already_placed"}]}),
            "done",
        ),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}]}),
            "needs_help",
        ), // truncated projection dropped the skipped list
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}],"skipped":[],"truncated_receipt":true}),
            "done",
        ),
        (
            json!({"changed":[{"pos":{"x":0,"y":70,"z":0}}],"skipped":[{"pos":"0,70,0","code":"already_air"}],"truncated_receipt":true}),
            "needs_help",
        ), // prefix of a cut list
    ] {
        let mut h = MemoryHost::default();
        h.event(
            USER,
            "user.request",
            json!({"intent":"Fill it","advertised_ops":["mc.fill_area"]}),
            &"1".repeat(32),
        )
        .unwrap();
        let req = h.models[0].id.clone();
        h.plan(&req, json!({"skill":"fill_area","args_json":json!({"x":3,"y":70,"z":3,"x2":0,"y2":70,"z2":0,"block":"minecraft:oak_planks","hollow":false}).to_string()}));
        let action = h
            .actions
            .iter()
            .find(|a| a.capability == "minecraft.act")
            .unwrap();
        let mut evidence = evidence;
        let cut = evidence
            .as_object_mut()
            .unwrap()
            .remove("truncated_receipt")
            .is_some();
        let mut receipt =
            json!({"source":"adapter","result":{"status":"done","evidence":evidence}});
        if cut || evidence.get("skipped").is_none() {
            receipt["truncated"] = json!(true);
        }
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action.id,"outcome_json":receipt.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        let req = h.models.last().unwrap().id.clone();
        let decision = json!({"reply":"Both cells are filled.","action":null,"disposition":"done","construction_required":true,"completion_requirements":[]});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &"1".repeat(32),
        )
        .unwrap();
        let last = h
            .actions
            .iter()
            .rfind(|a| a.capability == "product.report")
            .unwrap();
        assert_eq!(
            last.args["intent_status"].as_text(),
            Some(expected),
            "{evidence}"
        );
    }
}

#[test]
fn architecture_plans_run_locally_survive_rounds_and_never_emit_block_actions() {
    for (intent, name, kind) in [
        ("build me a house", "expand_build_brief", "build_brief"),
        ("make a park", "compose_site_plan", "site_plan"),
        ("town square", "compose_site_plan", "site_plan"),
        ("mountain retreat center", "compose_site_plan", "site_plan"),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(USER, "user.request", json!({"intent":intent,"advertised_ops":[],"memory_context_json":json!({"world":{"builds":[{"materials":["minecraft:deepslate_bricks"]}]},"profile":{"preferences":["alpine"]}}).to_string()}), &corr).unwrap();
        let prompt: Value =
            serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(prompt["round"], 1);
        assert!(
            prompt["architecture_guidance"]
                .as_str()
                .unwrap()
                .contains("A separate planning round is optional")
        );
        assert!(
            prompt["catalog"]["skills"]
                .as_array()
                .unwrap()
                .iter()
                .any(|s| s["id"] == name)
        );
        let req = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"action":{"skill":name,"args_json":"{}"}}).to_string()}), &corr).unwrap();
        assert_eq!(h.models.len(), 2);
        let next: Value =
            serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(next["build_plan"]["kind"], kind);
        assert_eq!(next["build_plan"]["style"], "alpine");
        assert_eq!(
            next["build_plan"]["palette"][0],
            "minecraft:deepslate_bricks"
        );
        assert!(next["adapter_receipts_json"].as_array().unwrap().is_empty());
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "minecraft.act" || a.capability == "face.say")
        );
        assert!(
            h.actions
                .iter()
                .any(|a| a.capability == "product.thought" && a.args.contains_key("build_plan"))
        );
        let req = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":json!({"action":{"skill":"refine_build_details","args_json":"{}"}}).to_string()}), &corr).unwrap();
        let next: Value =
            serde_json::from_str(h.models[2].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(next["finishing_plan"]["kind"], "finishing_pass");
        assert_eq!(next["build_plan"]["kind"], kind);
        assert_eq!(next["build_plan"]["style"], "alpine");
        assert_eq!(
            next["build_plan"]["palette"][0],
            "minecraft:deepslate_bricks"
        );
    }
}

#[test]
fn manifest_wall_budget_tolerates_desktop_load() {
    // 50ms wedged the helper on a loaded desktop (53.7ms observation step); match minecraft-helper's 1000ms.
    let manifest: Value = serde_json::from_str(include_str!("../manifest.json")).unwrap();
    assert_eq!(manifest["budgets"]["wall_time_us"], 1_000_000);
}

#[test]
fn silent_intermediate_step_does_not_reenable_duplicate_speech() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.request();
    for (index, reply) in [Some("I am checking."), None, Some("I am checking.")]
        .into_iter()
        .enumerate()
    {
        let request_id = h.models.last().unwrap().id.clone();
        let action = if index < 2 {
            json!({"skill":"query","args_json":"{\"what\":\"ground\"}"})
        } else {
            Value::Null
        };
        let decision = json!({"reply":reply,"action":action});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":request_id,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        if index < 2 {
            let action_id = h
                .actions
                .iter()
                .rfind(|a| a.capability == "minecraft.act")
                .unwrap()
                .id
                .clone();
            h.event(
                BODY,
                "body.receipt",
                json!({"action_id":action_id,"outcome_json":"{\"source\":\"adapter\",\"result\":{\"status\":\"done\",\"code\":\"queried\"}}"}),
                &corr,
            )
            .unwrap();
        }
    }
    let speech: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "face.say")
        .collect();
    assert_eq!(speech.len(), 1);
    assert_eq!(speech[0].args["text"].as_text(), Some("I am checking."));
}

#[test]
fn kb_skills_are_host_local_validated_and_never_need_body_capabilities() {
    assert_eq!(
        skill(&step(
            "kb_search",
            json!({"q":"oak stairs","category":"block","k":3})
        ))
        .unwrap()
        .0,
        "kb.search"
    );
    assert_eq!(
        skill(&step("kb_read", json!({"id":"block:oak_stairs"})))
            .unwrap()
            .0,
        "kb.read"
    );
    for s in [
        step("kb_search", json!({})),
        step("kb_search", json!({"q":"x","k":11})),
        step("kb_search", json!({"q":1})),
        step("kb_search", json!({"q":"x","extra":1})),
        step("kb_read", json!({})),
        step("kb_read", json!({"id":"a\nb"})),
        step("kb_read", json!({"id":"x".repeat(121)})),
    ] {
        assert!(skill(&s).is_err(), "{s:?}");
    }
}
#[test]
fn kb_receipt_from_memory_minecraft_continues_but_other_sources_do_not() {
    for (source, continues) in [
        ("memory/minecraft", true),
        ("paper", false),
        ("adapter", false),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"what light does a lantern give","advertised_ops":["mc.query"]}),
            &corr,
        )
        .unwrap();
        let req = h.models[0].id.clone();
        let decision =
            json!({"reply":null,"action":{"skill":"kb_search","args_json":r#"{"q":"lantern"}"#}});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        let action = h
            .actions
            .iter()
            .find(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        assert_eq!(h.models.len(), 1);
        let receipt = json!({"source":source,"result":{"status":"done","code":"kb_searched"}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":receipt.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(h.models.len(), if continues { 2 } else { 1 });
    }
}

#[test]
fn request_capability_emits_structured_factory_ticket() {
    let mut h = MemoryHost::default();
    let req = h.request();
    let ticket = json!({"title":"Follow mobs", "requested_capability":"follow a mob",
        "user_intent":"follow that cow", "why_missing":"follow supports only the owner", "target_coglet":"product"});
    h.plan(
        &req,
        json!({"skill":"request_capability","args_json":ticket.to_string()}),
    );
    let action = h
        .actions
        .iter()
        .find(|a| a.capability == "factory.request")
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(action.args["args_json"].as_text().unwrap()).unwrap(),
        ticket
    );
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "minecraft.act" || a.capability == "face.say")
    );
    assert!(skill(&step("request_capability", json!({"title":"incomplete"}))).is_err());
}
fn prompt_json(h: &MemoryHost, i: usize) -> Value {
    serde_json::from_str(h.models[i].input["prompt"].as_text().unwrap()).unwrap()
}
#[test]
fn invalid_plan_retries_silently_with_reason_and_round_two_succeeds() {
    for (decision, reason) in [
        (
            json!({"action":{"skill":"query","args_json":"not JSON"}}).to_string(),
            "skill query: args_json is not JSON",
        ),
        (
            json!({"action":{"skill":"uninstalled","args_json":"{}"}}).to_string(),
            "uninstalled",
        ),
        (
            json!({"thought":"x".repeat(161),"action":null}).to_string(),
            "Decision.thought",
        ),
        ("{bad".into(), "Decision:"),
        (
            json!({"action":{"skill":"query","args_json":"{\"what\":\"xray\"}"}}).to_string(),
            "skill query: invalid arguments",
        ),
        (json!({"x".repeat(4096):true}).to_string(), "Decision:"),
    ] {
        let mut h = MemoryHost::default();
        let req = h.request();
        let initial_actions = h.actions.len();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision}),
            &"1".repeat(32),
        )
        .unwrap();
        assert_eq!(h.models.len(), 2);
        let p = prompt_json(&h, 1);
        assert_eq!(p["round"], 2);
        assert!(
            p["plan_validation_errors"][0]["reason"]
                .as_str()
                .unwrap()
                .chars()
                .count()
                <= 800
        );
        assert_eq!(p["owner_request"], prompt_json(&h, 0)["owner_request"]);
        assert!(
            p["plan_validation_errors"][0]["reason"]
                .as_str()
                .unwrap()
                .contains(reason),
            "{p}"
        );
        assert_eq!(p["adapter_receipts_json"], json!([]));
        assert_eq!(
            h.actions.len(),
            initial_actions,
            "rejected draft must not speak, publish progress or dispatch"
        );
        h.plan(&req, json!({"skill":"come","args_json":"{}"})); // stale first draft
        assert_eq!(h.actions.len(), initial_actions);
        let req = h.models[1].id.clone();
        h.plan(&req, json!({"skill":"come","args_json":"{}"}));
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "minecraft.act")
                .count(),
            1
        );
    }
}
#[test]
fn validation_retries_reset_after_a_valid_round() {
    let mut h = MemoryHost::default();
    h.request();
    for i in 0..4 {
        let req = h.models.last().unwrap().id.clone();
        h.plan(&req, json!({"skill":"query","args_json":"bad"}));
        assert_eq!(h.models.len(), [2, 4, 5, 5][i]);
        if i == 0 {
            // A valid round resets the consecutive-error budget.
            let req = h.models.last().unwrap().id.clone();
            h.plan(&req, json!({"skill":"expand_build_brief","args_json":"{}"}));
            assert_eq!(h.models.len(), 3);
        }
    }
    assert_eq!(h.models.len(), 5); // reset permits two new correction attempts
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("refused"))
    );
    let saved: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(saved["active"].is_null());
}
#[test]
fn furnished_cottage_guidance_uses_registry_ids_and_retries_no_item() {
    // Regression for craftmax#932: L2 cottage gave up after mc.place no_item
    // rejections and the verifier then refused for missing bed/table/chairs.
    let mut h = MemoryHost::default();
    h.request();
    let prompt = h.models[0].input["prompt"].as_text().unwrap();
    for needle in [
        "minecraft:red_bed",
        "minecraft:crafting_table",
        "minecraft:oak_stairs",
        "minecraft:spruce_door",
        "glass_pane",
        "no_item",
        "In the creative-sandbox profile, a mc.place rejected",
        "retry that cell once with a valid registry id from the adapter creative palette",
        "For other profiles, no_item can also mean missing or unsupported stock",
        "query inventory and confirm available stock and adapter support",
        "do not assume a registry id grants materials or permission",
        "all requested building features and furnishings have receipt-confirmed completion",
        "respect explicit exclusions such as no roof or no bed",
        "report unfinished requested work rather than claiming success",
    ] {
        assert!(prompt.contains(needle), "planner guidance lacks {needle}");
    }
}
