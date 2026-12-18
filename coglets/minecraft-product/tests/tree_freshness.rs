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
