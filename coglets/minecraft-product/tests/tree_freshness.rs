//! #967: real planner prompt/receipt continuation, not live inference or world proof.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}

#[test]
fn tree_query_continuation_requires_new_construction_not_a_done_claim() {
    let mut h = MemoryHost::default();
    let corr = "9".repeat(32);
    let snapshot = json!({"pos":{"x":340.5,"y":77,"z":8.5},
        "looking_at":{"x":344,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &corr).unwrap();
    // Reproduce the observed Stop/Query-only prefix. Neither receipt builds a tree.
    for (skill, args, code) in [("stop", "{}", "stopped"),
        ("query", "{\"what\":\"ground\"}", "queried")] {
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,
            "decision_json":json!({"action":{"skill":skill,"args_json":args}}).to_string()
        }), &corr).unwrap();
        let action = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap();
        let id = action.id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":code}}).to_string()
        }), &corr).unwrap();
    }
    let p = prompt(&h);
    assert_eq!(p["command_owner_snapshot"], snapshot);
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "For a new tree request, a query or Stop receipt is not construction evidence",
        "zero-change or skipped placements do not prove a fresh tree",
        "After inspection, continue the same request with grounded trunk, foliage and decoration placements",
        "Track actual changed blocks in successful adapter receipts across rounds",
        "If existing blocks obstruct the tree footprint, report the obstruction; do not overwrite or relocate without permission",
    ] {
        assert!(instruction.contains(rule), "missing tree freshness continuation rule: {rule}");
    }
    // Authored continuation verifies ordinary placement still dispatches at the command gaze.
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,
        "decision_json":json!({"action":{"skill":"place","args_json":json!({
            "x":344,"y":77,"z":8,"block":"minecraft:spruce_log"}).to_string()}}).to_string()
    }), &corr).unwrap();
    let action = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap();
    assert_eq!(action.args["op"].as_text(), Some("mc.place"));
    let args: Value = serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(args, json!({"x":344,"y":77,"z":8,"block":"minecraft:spruce_log"}));
}

/// #1010: independent verification refused "build must be fresh construction" after the planner
/// claimed done on a Stop/Query-only prefix. Such a claim must continue planning, not settle.
#[test]
fn tree_done_claim_after_stop_and_query_only_continues_planning() {
    let mut h = MemoryHost::default();
    let corr = "9".repeat(32);
    h.event(USER, "user.request", json!({
        "intent":"Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.",
        "play_profile":"creative-sandbox"
    }), &corr).unwrap();
    for (skill, args, code) in [("stop", "{}", "stopped"), ("query", "{\"what\":\"ground\"}", "queried")] {
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({
            "construction_required":true,"completion_requirements":[],"action":{"skill":skill,"args_json":args}}).to_string()}), &corr).unwrap();
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":code}}).to_string()}), &corr).unwrap();
    }
    let reports = |h: &MemoryHost| h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = (h.models.len(), reports(&h));
    let done = json!({"reply":"The tree is already there.","action":null,"disposition":"done","construction_required":true,"completion_requirements":[]});
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":done.to_string()}), &corr).unwrap();
    assert_eq!(h.models.len(), before.0 + 1, "a no-construction done claim must re-plan");
    let p = prompt(&h);
    assert!(p["plan_validation_errors"].to_string().contains("construction_missing"), "{}", p["plan_validation_errors"]);
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"
        && a.args["text"].as_text() == Some("The tree is already there.")),
        "a bounced completion claim must not be spoken to the owner");
    // The planner now builds; the placement dispatches.
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({
        "action":{"skill":"place","args_json":"{\"x\":344,\"y\":77,\"z\":8,\"block\":\"minecraft:spruce_log\"}"}}).to_string()}), &corr).unwrap();
    assert_eq!(h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().args["op"].as_text(), Some("mc.place"));
    // Persistent refusal is bounded: after the nudges, the claim settles as needs_help.
    for _ in 0..3 {
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":"placed","evidence":{"changed":[]}}}).to_string()}), &corr).unwrap();
        let id = h.models.last().unwrap().id.clone();
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":done.to_string()}), &corr).unwrap();
        if h.actions.iter().rev().find(|a| a.capability == "product.report").is_some_and(|a| a.args["status"].as_text() != Some("planning")) { break; }
    }
    let last = h.actions.iter().rev().find(|a| a.capability == "product.report").unwrap();
    // The tree-foliage gate (#987) may refuse the unchanged claim before it settles as needs_help;
    // either way it never settles as done.
    assert!(matches!(last.args["status"].as_text(), Some("needs_help" | "refused")), "{:?}", last.args["status"]);
    assert!(reports(&h) > before.1);
}
