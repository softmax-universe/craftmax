//! A completed floor fill must not be replayed as if it were another story (#1167).
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const FILL: &str = r#"{"block":"minecraft:oak_planks","x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12}"#;

fn plan(h: &mut MemoryHost, corr: &str, args: &str) {
    let req = h.models.last().unwrap().id.clone();
    let d = json!({"completion_requirements":[],"action":{"skill":"fill_area","args_json":args}});
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":d.to_string()}), corr).unwrap();
}
fn receipt(h: &mut MemoryHost, corr: &str, result: Value) {
    let id = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
}
fn start(h: &mut MemoryHost, corr: &str) {
    h.event(USER, "user.request", json!({"intent":"Add two fresh upper stories with traversable stairs","advertised_ops":["mc.fill_area","mc.goto","mc.place"]}), corr).unwrap();
}
fn acts(h: &MemoryHost) -> usize { h.actions.iter().filter(|a| a.capability == "minecraft.act").count() }

#[test]
fn completed_upper_floor_cannot_be_replayed_instead_of_building_the_other_story() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    plan(&mut h, &corr, FILL);
    receipt(&mut h, &corr, json!({"status":"done","code":"area_filled","evidence":{"skipped":[]}}));
    let (acted, asked) = (acts(&h), h.models.len());
    plan(&mut h, &corr, FILL);
    assert_eq!(acts(&h), acted, "identical completed fill must not be dispatched again");
    assert_eq!(h.models.len(), asked + 1, "planner must be re-asked with feedback");
    // A different story (higher y) is still accepted.
    plan(&mut h, &corr, &FILL.replace("\"y\":81,\"y2\":81", "\"y\":85,\"y2\":85"));
    assert_eq!(acts(&h), acted + 1);
}

#[test]
fn partially_skipped_fill_remains_retryable() {
    for (status, skipped) in [("done", json!([{"code":"out_of_reach"}]))] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(&mut h, &corr, json!({"status":status,"evidence":{"skipped":skipped}}));
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted + 1, "{status} fill must stay retryable");
    }
}

#[test]
fn clear_then_refill_batch_and_mutating_receipts_reopen_the_cells() {
    let clear = json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()});
    let fill = json!({"skill":"fill_area","args_json":FILL});
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    h.event(USER, "user.request", json!({"intent":"Rebuild the floor","advertised_ops":["mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    plan(&mut h, &corr, FILL);
    receipt(&mut h, &corr, json!({"status":"done","code":"area_filled","evidence":{"skipped":[]}}));
    let acted = acts(&h);
    let req = h.models.last().unwrap().id.clone();
    let d = json!({"completion_requirements":[],"action":null,"actions":[clear, fill]});
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":d.to_string()}), &corr).unwrap();
    let clear_action = h.actions.last().unwrap();
    assert_eq!(clear_action.capability, "actor.assign_program");
    let id = clear_action.id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}), &corr).unwrap();
    assert_eq!(acts(&h), acted + 1, "refill must dispatch after clear completes");
}
