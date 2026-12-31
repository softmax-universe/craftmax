//! Offline authored planner workload, not live inference or Minecraft completion proof.
mod common;
#[path = "common/multistory.rs"]
mod multistory;
use serde_json::{Value, json};

/// One `decision()` over five stories and fifty prior receipts, then the failed receipt
/// that sends the run back through `request()`.
#[test]
fn five_story_plan_over_fifty_receipts_completes_decision_and_request() {
    let (mut host, event) = multistory::scaled(5, 8, 50);
    let corr = event["correlation_id"].as_str().unwrap();
    host.event(event["source"].as_str().unwrap(), "model.result", event["payload"].clone(), corr).unwrap();
    let saved: Value = serde_json::from_slice(&host.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(saved["active"]["validation_errors"], json!([]));
    assert!(!saved["active"]["queue"].as_array().unwrap().is_empty(), "{saved}");
    assert_eq!(saved["active"]["receipts"].as_array().unwrap().len(), 50);

    let outcome = json!({"source":"actor","result":{"status":"failed","code":"interrupted"}});
    host.event(craftmax_minecraft_product::BODY, "body.receipt",
        json!({"action_id":saved["active"]["flight"]["id"],"outcome_json":outcome.to_string()}), corr).unwrap();
    assert_eq!(host.models.len(), 2, "the failed receipt must reach the planner");
    let next: Value = serde_json::from_slice(&host.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(next["active"]["receipts"].as_array().unwrap().len(), 51);
}

#[test]
fn large_plan_with_receipt_history_stages_without_validation_errors() {
    let (mut host, event) = multistory::workload();
    host.event(event["source"].as_str().unwrap(), "model.result", event["payload"].clone(),
        event["correlation_id"].as_str().unwrap()).unwrap();
    let saved: Value = serde_json::from_slice(&host.files["/data/minecraft-product.json"]).unwrap();
    assert_eq!(saved["active"]["validation_errors"], json!([]));
    assert!(!saved["active"]["queue"].as_array().unwrap().is_empty(), "{saved}");
    assert_eq!(host.models.len(), 1, "valid plan must not request a repair");
}

// Match the companion's build-only normalization, retaining actual native admission.
#[path = "../../../examples/coglet-companion/src/normalize.rs"]
mod normalize;

#[test]
#[ignore = "build the release wasm32-wasip1 product first; set CRAFTMAX_PRODUCT_WASM"]
fn multistory_model_result_stays_within_wamr_compute_budget() {
    let saved = model_result_within_budget(multistory::workload());
    assert!(!saved["active"]["queue"].as_array().unwrap().is_empty());
}

#[test]
#[ignore = "build the release wasm32-wasip1 product first; set CRAFTMAX_PRODUCT_WASM"]
fn long_history_model_result_stays_within_wamr_compute_budget() {
    let saved = model_result_within_budget(multistory::scaled(5, 8, 50));
    assert!(!saved["active"]["queue"].as_array().unwrap().is_empty());
}

#[test]
#[ignore = "build the release wasm32-wasip1 product first; set CRAFTMAX_PRODUCT_WASM"]
fn df7fdf05_rebuild_stays_within_wamr_compute_budget() {
    use craftmax_minecraft_product::{PLANNER, USER};
    let mut h = common::MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Build me a house\nAlso do this (keep all earlier unfinished work): make the walls red\nAlso do this (keep all earlier unfinished work): I said to make the walls red",
        "advertised_ops":["mc.fill_area","mc.clear_area","mc.place"]}), &corr).unwrap();
    let mut saved: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let fake_steps = |n: usize| -> Vec<Value> {
        (0..n).map(|i| if i < 10 {
            json!({"op":"mc.fill_area","args":{"x":-64,"x2":-56,"y":97,"y2":100,"z":9,"z2":19,"block":"minecraft:red_concrete","mode":"overwrite"}})
        } else {
            json!({"op":"mc.place","args":{"x":-65,"y":101,"z":8 + (i % 13) as i64,"block":"minecraft:oak_stairs"}})
        }).collect()
    };
    let receipts = vec![
        json!({"op":"mc.query","args_json":"{\"what\":\"heightmap\"}","verified":true,"outcome":{"source":"adapter","result":{"status":"done"}}}).to_string(),
        json!({"op":"actor.assign_program","args_json":json!({"program":"clear_area","params":{"x":-64,"y":97,"z":9,"x2":-56,"y2":104,"z2":19,"floor_y":96}}).to_string(),"verified":true,"outcome":{"source":"actor","result":{"status":"done","code":"area_cleared","evidence":{"completed":23}}}}).to_string(),
        json!({"op":"actor.assign_program","args_json":json!({"program":"build_plan","steps":187,"summarized":true}).to_string(),"fill_geometry":fake_steps(187),"verified":false,"outcome":{"source":"actor","result":{"status":"failed","code":"interrupted"}}}).to_string(),
        json!({"op":"actor.assign_program","args_json":json!({"program":"build_plan","steps":160,"summarized":true}).to_string(),"fill_geometry":fake_steps(160),"verified":false,"outcome":{"source":"actor","result":{"status":"failed","code":"interrupted"}}}).to_string(),
        json!({"op":"mc.query","args_json":"{\"what\":\"voxel_projection\"}","verified":true,"outcome":{"source":"adapter","result":{"status":"done"}}}).to_string(),
        json!({"op":"actor.assign_program","args_json":json!({"program":"build_plan","steps":218,"summarized":true}).to_string(),"fill_geometry":fake_steps(218),"verified":false,"outcome":{"source":"actor","result":{"status":"failed","code":"interrupted"}}}).to_string(),
    ];
    saved["active"]["receipts"] = json!(receipts);
    h.files.insert("/data/minecraft-product.json".into(), serde_json::to_vec(&saved).unwrap());
    let decision = json!({
        "completion_requirements":[],
        "action":{"skill":"build_plan","args_json":{"name":"red_house_finish","steps":[
            {"skill":"clear_area","args_json":{"x":-66,"y":97,"z":8,"x2":-55,"y2":104,"z2":20,"floor_y":96}},
            {"skill":"hollow_box","args_json":{"x":-64,"y":97,"z":9,"width":9,"depth":11,"height":5,"wall":"minecraft:red_concrete","floor":"minecraft:oak_planks","roof":"minecraft:oak_planks"}},
            {"skill":"cut_opening","args_json":{"x":-60,"y":98,"z":9,"x2":-60,"y2":99,"z2":9}},
            {"skill":"place","args_json":{"x":-60,"y":98,"z":9,"block":"minecraft:spruce_door","state":"[facing=south,half=lower]"}},
            {"skill":"cut_opening","args_json":{"x":-62,"y":98,"z":9,"x2":-61,"y2":98,"z2":9}},
            {"skill":"place","args_json":{"x":-62,"y":98,"z":9,"block":"minecraft:glass_pane"}},
            {"skill":"place","args_json":{"x":-61,"y":98,"z":9,"block":"minecraft:glass_pane"}},
            {"skill":"pitched_roof","args_json":{"x":-65,"y":101,"z":8,"width":11,"depth":13,"ridge_axis":"z","stair_block":"minecraft:oak_stairs","gable_block":"minecraft:oak_planks","overhang":1}}
        ]}}
    });
    let event = json!({"source":PLANNER,"kind":"model.result","seq":2,"logical_time":2,
        "correlation_id":corr,"payload":{"request_id":h.models.last().unwrap().id,"decision_json":decision.to_string()}});
    let saved = model_result_within_budget((h, event));
    assert!(saved["active"]["flight"].is_object(), "{saved}");
}

fn model_result_within_budget((host, event): (common::MemoryHost, Value)) -> Value {
    use coglet_runtime::{NativeEngine, Runtime, cbor, digest};
    let wasm = std::fs::read(std::env::var("CRAFTMAX_PRODUCT_WASM").expect("CRAFTMAX_PRODUCT_WASM required")).unwrap();
    let code = normalize::canonicalize(&wasm).unwrap();
    let manifest: Value = serde_json::from_str(include_str!("../manifest.json")).unwrap();
    assert_eq!(manifest["budgets"]["compute"], 100_000_000);
    let provenance = json!({"version":"2.0","source_tree":digest(b"offline product budget fixture"),
        "recipe_sha256":digest(b"release opt-level=z lto=true codegen-units=1"),
        "policy_sha256":digest(b"offline test"),"original_sha256":digest(&wasm),
        "rewritten_sha256":digest(&code),"transform_sha256":digest(include_bytes!("../../../examples/coglet-companion/src/normalize.rs"))});
    let mut files = serde_json::Map::new();
    files.insert("/code/bin/step.wasm".into(), json!(hex::encode(&code)));
    files.insert("/code/build/provenance.cbor".into(), json!(hex::encode(cbor(&provenance).unwrap())));
    for (path, bytes) in &host.files { files.insert(path.clone(), json!(hex::encode(bytes))); }
    let setup = json!({"manifest":manifest,"initial_files":files,
        "initial_effect_ids":{"actions":[],"timers":[],"llm_requests":[]},
        "initial_inbox_wakes":[],"initial_timers":[],"initial_llm_requests":[],"initial_actions":[],
        "inputs":{"trace_id":"0123456789abcdef0123456789abcdef"}});
    let mut runtime = Runtime::from_fixture(&setup).unwrap();
    let mut engine = NativeEngine::new(code, &manifest["budgets"], 32_000_000, 262_144).unwrap();
    let inputs = json!({"trace_id":"0123456789abcdef0123456789abcdef","coglet":manifest["id"],
        "step":0,"logical_time":2,"seed":7,"previous":null,"boundary":[],
        "budgets":manifest["budgets"],"grants":manifest["required_capabilities"],"events":[event]});
    let result = runtime.step(&inputs, &mut engine).unwrap();
    let journal = &result["journal"];
    assert_eq!(journal["status"], "committed", "failure={} usage={}", journal["failure"], journal["usage"]);
    let compute = journal["usage"]["compute"].as_u64().unwrap();
    eprintln!("multi-story model.result compute: {compute} / 100000000");
    assert!(compute > 0 && compute < 75_000_000, "retain at least 25% compute headroom: {compute}");
    let saved: Value = serde_json::from_slice(&hex::decode(journal["output_files"]["/data/minecraft-product.json"].as_str().unwrap()).unwrap()).unwrap();
    assert_eq!(saved["active"]["validation_errors"], json!([]));
    saved
}
