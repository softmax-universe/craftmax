//! #890: planner prompt/receipt contract, not live-model or Fabric completion proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}

#[test]
fn fountain_requires_new_construction_not_recognition_after_a_query() {
    let mut h = MemoryHost::default();
    let corr = "9".repeat(32);
    let snapshot = json!({"pos":{"x":292.5,"y":77,"z":8.5},
        "looking_at":{"x":296,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a round stone-brick fountain here with a water basin, a central pedestal and a spout on top.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &corr).unwrap();
    for round in 0..2 {
        let p = prompt(&h);
        assert_eq!(p["command_owner_snapshot"], snapshot);
        let guidance = p["architecture_guidance"].as_str().unwrap();
        for rule in ["Build a fresh fountain", "newly placed floor, rim and pedestal",
            "new water sources", "An existing fountain is not completion",
            "A query or Stop receipt is not construction evidence",
            "zero-change or skipped placements do not prove fresh construction",
            "report the obstruction", "do not overwrite or relocate without permission"] {
            assert!(guidance.contains(rule), "missing fountain freshness rule: {rule}");
        }
        // Authored query result exercises continuation, not model compliance.
        if round == 0 {
            let id = h.models.last().unwrap().id.clone();
            h.event(PLANNER, "model.result", json!({"request_id":id,
                "decision_json":json!({"action":{"skill":"query","args_json":"{\"what\":\"ground\"}"}}).to_string()
            }), &corr).unwrap();
            let a = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap();
            assert_eq!(a.args["op"].as_text(), Some("mc.query"));
            let id = a.id.clone();
            h.event(BODY, "body.receipt", json!({"action_id":id,
                "outcome_json":json!({"source":"adapter","result":{"status":"done","code":"queried"}}).to_string()
            }), &corr).unwrap();
            assert_eq!(h.models.len(), 2);
        }
    }
}

/// #956: a planner `done` claim for a planned build after only a query receipt must not settle
/// as answered; the independent verifier refused such runs ("build must be fresh construction").
fn settle(intent: &str, corr: &str, brief: bool, receipts: &[(&str, &str, Value)]) -> String {
    settle_classified(intent, corr, brief, Some(true), receipts)
}
fn settle_classified(intent: &str, corr: &str, brief: bool, requirement: Option<bool>, receipts: &[(&str, &str, Value)]) -> String {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":intent,"play_profile":"creative-sandbox"}), corr).unwrap();
    for (i, (skill, args, result)) in receipts.iter().enumerate() {
        let id = h.models.last().unwrap().id.clone();
        let mut d = json!({"construction_required":requirement,"action":{"skill":skill,"args_json":args}});
        if brief && i == 0 { d["build_brief"] = json!("round stone-brick fountain"); }
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), corr).unwrap();
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
    }
    // #1010: a no-placement done claim is bounced back to the planner a bounded number of times
    // before it settles, so the planner repeats the claim until a report appears.
    for _ in 0..4 {
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,
            "decision_json":json!({"reply":"Done.","action":null,"disposition":"done","construction_required":requirement.map(|_| false),"completion_requirements":[]}).to_string()}), corr).unwrap();
        if h.actions.iter().rev().find(|a| a.capability == "product.report").is_some_and(|a| a.args["status"].as_text() != Some("planning")) { break; }
    }
    let status = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap().args["status"].as_text().unwrap();
    let speech = h.actions.iter().rev().find(|a| a.capability == "face.say").unwrap();
    assert_eq!(speech.args["text"].as_text() == Some("Done."), status == "answered",
        "owner speech must agree with receipt-backed completion");
    status.into()
}

#[test]
fn fountain_prompt_requires_water_evidence_not_just_successful_stone_fill() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":FOUNTAIN}), &"3".repeat(32)).unwrap();
    let p = prompt(&h);
    let contract = p["output"]["completion_requirements"].as_str().unwrap();
    assert!(contract.contains("water basin"));
    assert!(contract.contains("minecraft:water"));
    assert!(contract.contains("stone placements alone"));
    let guidance = p["architecture_guidance"].as_str().unwrap();
    assert!(guidance.contains("Declare a separate water feature"));
    assert!(guidance.contains("If water placement is missing, refused, skipped or unconfirmed"));
}

// Dry on purpose: these tests exercise construction-evidence rules; water enforcement (#1226) lives in fountain_missing_water.rs.
const FOUNTAIN: &str = "Build a round dry stone-brick fountain here.";
fn query() -> (&'static str, &'static str, Value) { ("query", "{\"what\":\"ground\"}", json!({"status":"done","code":"queried"})) }
fn place(changed: Value) -> (&'static str, &'static str, Value) {
    ("place", "{\"x\":1,\"y\":70,\"z\":0,\"block\":\"minecraft:stone_bricks\"}",
        json!({"status":"done","code":"placed","evidence":{"changed":changed}}))
}

#[test]
fn planned_build_done_after_query_only_needs_help() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query()]), "needs_help");
}

#[test]
fn build_brief_cannot_be_downgraded_to_inspection_after_query() {
    // #1007: recognizing a fountain after querying is not new construction,
    // even when the planner incorrectly copies the nonconstruction example.
    assert_eq!(settle_classified(FOUNTAIN, &"8".repeat(32), true, Some(false), &[query()]), "needs_help");
}

#[test]
fn planned_build_zero_change_placement_needs_help() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query(), place(json!([]))]), "needs_help");
}

#[test]
fn planned_build_with_changed_placement_is_answered() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query(), place(json!([{"pos":{"x":1,"y":70,"z":0}}]))]), "answered");
}

#[test]
fn build_without_optional_brief_after_query_needs_help() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), false, &[query()]), "needs_help");
}

#[test]
fn missing_or_malformed_changes_do_not_prove_construction() {
    for changed in [Value::Null, json!(false), json!("placed"), json!(0), json!([null]), json!([{}]), json!([{"pos":{"x":"1","y":70,"z":0}}])] {
        assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query(), place(changed)]), "needs_help");
    }
}

#[test]
fn compaction_preserves_positive_and_negative_construction_evidence() {
    for (changed, expected) in [(json!([]), "needs_help"), (json!([{"pos":{"x":1,"y":70,"z":0}}]), "answered")] {
        let mut receipts = vec![place(changed)];
        // Move the placement beyond FULL_RECEIPTS. Distinct queries avoid duplicate-query admission.
        for what in ["ground", "inventory", "owner", "entities", "helpers"] {
            receipts.push(("query", match what {
                "ground" => "{\"what\":\"ground\"}",
                "inventory" => "{\"what\":\"inventory\"}",
                "owner" => "{\"what\":\"owner\"}",
                "entities" => "{\"what\":\"entities\"}",
                _ => "{\"what\":\"helpers\"}",
            }, json!({"status":"done","code":"queried"})));
        }
        assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &receipts), expected);
    }
}

#[test]
fn unplanned_question_after_query_still_answers() {
    assert_eq!(settle_classified("What block am I looking at?", &"7".repeat(32), false, Some(false), &[query()]), "answered");
}

#[test]
fn omitted_obligation_cannot_complete_query_only_request() {
    assert_eq!(settle_classified(FOUNTAIN, &"6".repeat(32), false, None, &[query()]), "needs_help");
}

#[test]
fn construction_obligation_cannot_be_downgraded_by_done() {
    // The helper's final decision always attempts false; the first true must stick.
    assert_eq!(settle_classified(FOUNTAIN, &"6".repeat(32), false, Some(true), &[query()]), "needs_help");
}

#[test]
fn movement_needs_no_construction_evidence() {
    let movement = ("goto", "{\"x\":1,\"y\":70,\"z\":0}", json!({"status":"done","code":"arrived"}));
    assert_eq!(settle_classified("Move there.", &"6".repeat(32), false, Some(false), &[movement]), "answered");
}

#[test]
fn placement_dispatch_upgrades_false_obligation() {
    assert_eq!(settle_classified(FOUNTAIN, &"6".repeat(32), false, Some(false), &[place(json!([]))]), "needs_help");
}

#[test]
fn local_plan_makes_construction_sticky() {
    // Cold review: a plan from expand_build_brief must not let the planner later classify the build as false.
    let mut h = MemoryHost::default();
    let corr = "5".repeat(32);
    h.event(USER, "user.request", json!({"intent":FOUNTAIN,"play_profile":"creative-sandbox"}), &corr).unwrap();
    let id = h.models.last().unwrap().id.clone();
    let d = json!({"construction_required":false,"action":{"skill":"expand_build_brief","args_json":"{}"}});
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), &corr).unwrap();
    // Allow the bounded construction correction loop before checking terminal settlement.
    for _ in 0..4 {
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,
            "decision_json":json!({"reply":"Done.","action":null,"disposition":"done","construction_required":false,"completion_requirements":[]}).to_string()}), &corr).unwrap();
        if h.actions.iter().rev().find(|a| a.capability == "product.report").is_some_and(|a| a.args["status"].as_text() != Some("planning")) { break; }
    }
    let status = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap().args["status"].as_text().unwrap();
    assert_eq!(status, "needs_help");
}

#[test]
fn done_claim_alongside_an_action_is_not_spoken() {
    for (skill, args, _) in [query(), place(json!([]))] {
        for required in [true, false] {
            let mut h = MemoryHost::default();
            let corr = "4".repeat(32);
            h.event(USER, "user.request", json!({"intent":FOUNTAIN,"play_profile":"creative-sandbox"}), &corr).unwrap();
            let id = h.models.last().unwrap().id.clone();
            let d = json!({"reply":"All finished!","disposition":"done","construction_required":required,
                "action":{"skill":skill,"args_json":args}});
            h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), &corr).unwrap();
            assert!(!h.actions.iter().any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("All finished!")),
                "premature completion spoken for {skill} with construction_required={required}");
        }
    }
}
