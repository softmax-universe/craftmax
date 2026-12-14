//! Offline guest macro admission. Host tests exercise the installed JS policies.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, Step, skill};
use serde_json::{Value, json};

#[test]
fn macro_shape_is_bounded_and_not_a_path_or_arbitrary_program() {
    for args in [json!({"skill":"../evil", "params":{}}), json!({"skill":"gather-wood", "params":[]}),
        json!({"skill":"gather-wood", "params":{}, "code":"evil"}), json!({"params":{}})] {
        assert!(skill(&Step { skill:"run_skill".into(), args_json:args.to_string() }).is_err());
    }
    for id in ["gather-wood", "fell-and-replant"] {
        assert_eq!(skill(&Step { skill:"run_skill".into(), args_json:json!({"skill":id,"params":{}}).to_string() }).unwrap().0, "mc.run_skill");
    }
}

#[test]
fn slow_macro_is_committed_once_and_accepts_host_skill_receipt() {
    for id in ["gather-wood", "fell-and-replant"] {
        let mut h = MemoryHost::default();
        let corr = "2".repeat(32);
        h.event(USER, "user.request", json!({"intent":"Collect 100 wood", "advertised_ops":["mc.query","mc.collect","mc.goto","mc.dig","mc.place"]}), &corr).unwrap();
        let req = h.models[0].id.clone();
        let args = json!({"skill":id,"params":if id == "gather-wood" {json!({"count":100})} else {json!({"at":{"x":1,"y":64,"z":0}})}});
        let decision = json!({"action":{"skill":"run_skill","args_json":args.to_string()}});
        h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":decision.to_string()}),&corr).unwrap();
        let acts: Vec<_> = h.actions.iter().filter(|a|a.capability=="minecraft.act").collect();
        assert_eq!(acts.len(),1);
        assert_eq!(acts[0].args["op"].as_text().unwrap(),"mc.run_skill");
        let action=acts[0].id.clone();
        let receipt=json!({"source":"skill","result":{"status":"done","code":"skill_done","evidence":{"skill":id}}});
        h.event(BODY,"body.receipt",json!({"action_id":action,"outcome_json":receipt.to_string()}),&corr).unwrap();
        assert_eq!(h.models.len(),2);
        let prompt:Value=serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        assert!(prompt["adapter_receipts_json"].to_string().contains("skill_done"));
        let req=h.models[1].id.clone();
        let decision=json!({"action":null,"reply":"Finished.","disposition":"done"});
        h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":decision.to_string()}),&corr).unwrap();
        let report=h.actions.iter().rev().find(|a|a.capability=="product.report").unwrap();
        assert_eq!(report.args["status"].as_text().unwrap(),"answered");
    }
}
