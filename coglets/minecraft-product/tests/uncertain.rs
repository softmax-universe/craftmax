//! Authored planner decisions exercise continuation, not live-model behavior.
use craftmax_minecraft_product::{BODY, PLANNER};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn uncertain_adapter_receipts_return_to_slow_for_query_then_remaining_work() {
    for status in ["uncertain", "timed_out", "timeout"] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        let req = h.request();
        let place = json!({"skill":"place","args_json":r#"{"x":0,"y":70,"z":0,"block":"minecraft:oak_planks"}"#});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,
            "decision_json":json!({"actions":[place,place]}).to_string()}),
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
        let outcome = json!({"source":"adapter","result":{"status":status,"code":"deadline"}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":flight,"outcome_json":outcome.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(h.models.len(), 2);
        assert_eq!(
            h.actions
                .iter()
                .filter(|a| a.capability == "minecraft.act")
                .count(),
            1,
            "no automatic replay or batch continuation"
        );
        assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
        let prompt: Value =
            serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        let receipt: Value =
            serde_json::from_str(prompt["adapter_receipts_json"][0].as_str().unwrap()).unwrap();
        assert_eq!(receipt["outcome"], outcome);
        let instruction = prompt["instruction"].as_str().unwrap();
        assert!(instruction.contains("Verify the affected blocks or inventory with mc.query"));
        assert!(instruction.contains("Never blindly retry"));
        let req = h.models.last().unwrap().id.clone();
        h.plan(
            &req,
            json!({"skill":"query","args_json":r#"{"what":"nearest_blocks"}"#}),
        );
        let query = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap();
        assert_eq!(query.args["op"].as_text(), Some("mc.query"));
        let query_id = query.id.clone();
        // A stale receipt cannot consume the verification query.
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":flight,"outcome_json":outcome.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(h.models.len(), 2);
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":query_id,"outcome_json":json!({"source":"adapter",
            "result":{"status":"done","code":"queried","evidence":{"blocks":[]}}}).to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(h.models.len(), 3);
        let req = h.models.last().unwrap().id.clone();
        h.plan(&req, json!({"skill":"place","args_json":r#"{"x":1,"y":70,"z":0,"block":"minecraft:oak_planks"}"#}));
        let next = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap();
        assert_eq!(next.args["op"].as_text(), Some("mc.place"));
        assert!(
            next.args["args_json"]
                .as_text()
                .unwrap()
                .contains("\"x\":1")
        );
    }
}
