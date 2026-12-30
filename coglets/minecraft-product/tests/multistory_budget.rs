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
    model_result_within_budget(multistory::workload());
}

#[test]
#[ignore = "build the release wasm32-wasip1 product first; set CRAFTMAX_PRODUCT_WASM"]
fn long_history_model_result_stays_within_wamr_compute_budget() {
    model_result_within_budget(multistory::scaled(5, 8, 50));
}

fn model_result_within_budget((host, event): (common::MemoryHost, Value)) {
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
    assert!(!saved["active"]["queue"].as_array().unwrap().is_empty());
}
