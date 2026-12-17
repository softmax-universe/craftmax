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
