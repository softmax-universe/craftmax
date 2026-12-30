//! Offline receipt/planner regressions; not live world or model evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn plan(h: &mut MemoryHost, decision: Value, corr: &str) {
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":req,"decision_json":decision.to_string()}), corr).unwrap();
}

#[test]
fn successful_harvest_then_duplicate_target_changed_preserves_done_reply() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Harvest that","advertised_ops":["mc.dig"]}), &corr).unwrap();
    // The later rows compact the first success, including its verified flag.
    for (y, status, code) in [(88,"done","broken"), (89,"done","broken"),
        (90,"done","broken"), (91,"done","broken"),
        (91,"rejected","target_changed"), (92,"done","broken")] {
        plan(&mut h, json!({"construction_required":false,"action":{"skill":"dig",
            "args_json":json!({"x":1,"y":y,"z":-35}).to_string()}}), &corr);
        let id = h.actions.iter().rev().find(|a| a.capability=="minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter",
            "result":{"status":status,"code":code}}).to_string()}),&corr).unwrap();
    }
    plan(&mut h, json!({"reply":"Done.","action":null,"disposition":"done",
        "construction_required":false,"completion_requirements":[]}), &corr);
    let report = h.actions.iter().rev().find(|a| a.capability=="product.report").unwrap();
    assert_eq!(report.args["status"].as_text(),Some("answered"));
    let spoken: Vec<_> = h.actions.iter().filter(|a|a.capability=="face.say")
        .filter_map(|a|a.args["text"].as_text()).collect();
    assert_eq!(spoken.last(),Some(&"Done."));
    assert!(!spoken.iter().any(|s|s.contains("I cannot confirm completion")));
}

#[test]
fn two_tall_plant_and_column_recovery_digs_settle_after_compaction() {
    let mut h = MemoryHost::default();
    let corr = "2".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Pick all these flowers","advertised_ops":["mc.dig"]}), &corr).unwrap();
    // Bottom half at y=87 breaks both (1,87,5) and (1,88,5) to air; top half dig at y=88 then hits target_changed.
    plan(&mut h, json!({"construction_required":false,"action":{"skill":"dig","args_json":json!({"x":1,"y":87,"z":5}).to_string()}}), &corr);
    let id = h.actions.iter().rev().find(|a| a.capability=="minecraft.act").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"done","code":"broken","evidence":{"changed":[
            {"pos":{"x":1,"y":87,"z":5},"from":"minecraft:rose_bush","to":"minecraft:air"},
            {"pos":{"x":1,"y":88,"z":5},"from":"minecraft:rose_bush","to":"minecraft:air"}]}}}).to_string()}),&corr).unwrap();
    // Off-by-1 column probe at (-11,87,7) interrupted with note=target_changed, then resolved by (-11,88,7) done/broken.
    for (args, result) in [
        (json!({"x":1,"y":88,"z":5}), json!({"status":"rejected","code":"target_changed","note":"block rule refused"})),
        (json!({"x":-11,"y":87,"z":7}), json!({"status":"failed","code":"interrupted","note":"target_changed"})),
        (json!({"x":-11,"y":88,"z":7}), json!({"status":"done","code":"broken","evidence":{"changed":[
            {"pos":{"x":-11,"y":88,"z":7},"from":"minecraft:rose_bush","to":"minecraft:air"}]}})),
        // Push earlier receipts past FULL_RECEIPTS compaction boundary.
        (json!({"x":2,"y":87,"z":5}), json!({"status":"done","code":"broken"})),
        (json!({"x":3,"y":87,"z":5}), json!({"status":"done","code":"broken"})),
        (json!({"x":4,"y":87,"z":5}), json!({"status":"done","code":"broken"})),
    ] {
        plan(&mut h, json!({"construction_required":false,"action":{"skill":"dig","args_json":args.to_string()}}), &corr);
        let id = h.actions.iter().rev().find(|a| a.capability=="minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":result}).to_string()}),&corr).unwrap();
    }
    plan(&mut h, json!({"reply":"Done.","action":null,"disposition":"done",
        "construction_required":false,"completion_requirements":[]}), &corr);
    let report = h.actions.iter().rev().find(|a| a.capability=="product.report").unwrap();
    let state = String::from_utf8_lossy(&h.files["/data/minecraft-product.json"]);
    assert_eq!(report.args["status"].as_text(), Some("answered"), "state={state}");
}
