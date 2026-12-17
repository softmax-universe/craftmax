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
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":intent,"play_profile":"creative-sandbox"}), corr).unwrap();
    for (i, (skill, args, result)) in receipts.iter().enumerate() {
        let id = h.models.last().unwrap().id.clone();
        let mut d = json!({"action":{"skill":skill,"args_json":args}});
        if brief && i == 0 { d["build_brief"] = json!("round stone-brick fountain"); }
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), corr).unwrap();
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
    }
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,
        "decision_json":json!({"reply":"Done.","action":null,"disposition":"done"}).to_string()}), corr).unwrap();
    h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap().args["status"].as_text().unwrap().into()
}

const FOUNTAIN: &str = "Build a round stone-brick fountain here with a water basin.";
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
fn planned_build_zero_change_placement_needs_help() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query(), place(json!([]))]), "needs_help");
}

#[test]
fn planned_build_with_changed_placement_is_answered() {
    assert_eq!(settle(FOUNTAIN, &"8".repeat(32), true, &[query(), place(json!([{"pos":{"x":1,"y":70,"z":0}}]))]), "answered");
}

#[test]
fn unplanned_question_after_query_still_answers() {
    assert_eq!(settle("What block am I looking at?", &"7".repeat(32), false, &[query()]), "answered");
}
