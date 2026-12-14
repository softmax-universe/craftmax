//! Offline host-envelope validation; wire chunking is exercised in native-clear.test.mjs.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER, Step, skill};
use serde_json::{Value, json};
fn args() -> Value { json!({"x":0,"y":64,"z":0,"x2":11,"y2":71,"z2":11,"floor_y":64}) }
#[test]
fn clear_geometry_has_a_separate_host_envelope() {
    for (x2, y2, z2, accepted) in [(11,71,11,true),(23,79,15,true),(24,79,15,false)] {
        let mut a=args(); a["x2"]=json!(x2); a["y2"]=json!(y2); a["z2"]=json!(z2);
        assert_eq!(skill(&Step {skill:"clear_area".into(),args_json:a.to_string()}).is_ok(),accepted);
        a["block"]=json!("minecraft:stone"); a.as_object_mut().unwrap().remove("floor_y");
        assert!(skill(&Step {skill:"fill_area".into(),args_json:a.to_string()}).is_err());
    }
}
#[test]
fn bulk_clear_is_creative_only_and_accepts_one_coordinator_receipt_without_team_opt_in() {
    for creative in [false,true] {
        let mut h=MemoryHost::default(); let corr="1".repeat(32);
        let mut request=json!({"intent":"Clear the site","advertised_ops":["mc.clear_area"]});
        if creative { request["play_profile"]=json!("creative-sandbox"); }
        h.event(USER,"user.request",request,&corr).unwrap();
        let req=h.models[0].id.clone();
        h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"action":{
            "skill":"clear_area","args_json":args().to_string()}}).to_string()}),&corr).unwrap();
        let flight=h.actions.iter().find(|a| a.capability=="minecraft.act");
        assert_eq!(flight.is_some(),creative);
        if let Some(flight)=flight {
            let id=flight.id.clone();
            h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"coordinator",
                "result":{"status":"done","code":"area_cleared","evidence":{"completed":1008}}}).to_string()}),&corr).unwrap();
            assert_eq!(h.models.len(),2);
            let prompt:Value=serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
            assert!(prompt["system"].as_str().unwrap_or("").contains("ONE full-volume") || prompt.to_string().contains("ONE full-volume"));
        }
    }
}
