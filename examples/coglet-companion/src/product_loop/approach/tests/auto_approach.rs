//! `auto_approach_block` capability: Java BlockApproach owns single-block stances.
use super::*;
use std::cell::Cell as Flag;

thread_local! {
    pub(super) static AUTO: Flag<bool> = const { Flag::new(false) };
}

fn run_with_auto(auto: bool, op: &'static str) -> (Value, Vec<Value>) {
    AUTO.set(auto);
    let out = run_op_responder(
        op,
        true,
        Value::Null,
        json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"}),
        |req| match req["method"].as_str() {
            Some("mc.goto") => json!({"status": "done", "code": "arrived"}),
            _ => rej("out_of_reach"),
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    AUTO.set(false);
    out
}

#[test]
fn auto_approach_block_skips_rust_single_block_retries() {
    for op in ["mc.place", "mc.dig"] {
        let (out, calls) = run_with_auto(true, op);
        assert_eq!(out["result"]["code"], "out_of_reach", "{op}");
        assert_eq!(
            calls.len(),
            1,
            "{op}: adapter already approached; no goto/retry"
        );
        assert_eq!(calls[0]["method"], op);
    }
}

#[test]
fn without_auto_approach_block_rust_still_retries_candidates() {
    for op in ["mc.place", "mc.dig"] {
        let (out, calls) = run_with_auto(false, op);
        assert_eq!(out["result"]["code"], "out_of_reach", "{op}");
        assert!(
            calls.iter().any(|c| c["method"] == "mc.goto"),
            "{op}: legacy retry preserved"
        );
    }
}

#[test]
fn capability_resolves_through_binding_body_only() {
    let tmp = tempfile::tempdir().unwrap();
    let telemetry = Telemetry::open(tmp.path()).unwrap();
    {
        let mut t = telemetry.lock().unwrap();
        t.bodies = json!([
            {"body": "h_1", "data": {"capabilities": {"auto_approach_block": false}}},
            {"body": "h_2", "data": {"capabilities": {"auto_approach_block": true}}}
        ]);
        t.binding = json!({"body": "h_1"});
    }
    assert!(!body_auto_approaches_block(&telemetry));
    telemetry.lock().unwrap().binding = json!({"body": "h_2"});
    assert!(body_auto_approaches_block(&telemetry));
    telemetry.lock().unwrap().binding = json!({"body": "h_3"});
    assert!(!body_auto_approaches_block(&telemetry));
}
