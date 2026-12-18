//! #1122: area recovery must reach side stances after a blocked canopy flight.
//! Loopback receipt fixture, not a claim of physical Fabric acceptance.
use super::area_integration_tests::run_creative_op_responder_with_budget;
use super::*;

#[test]
fn foliage_fill_recovers_after_blocked_overhead_probe() {
    let args = json!({"x": 342, "y": 78, "z": 6,
        "x2": 346, "y2": 78, "z2": 10, "block": "minecraft:spruce_leaves"});
    let original = args.clone();
    let change = |x| {
        json!({"pos": {"x": x, "y": 78, "z": 6},
        "from": "minecraft:air", "to": "minecraft:spruce_leaves"})
    };
    let mut side = false;
    let mut fills = 0;
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        Value::Null,
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                let target = &req["params"]["args"];
                if target["y"] == 80 {
                    return json!({"status": "timed_out", "code": "deadline"});
                }
                side = true;
                return json!({"status": "done", "code": "arrived"});
            }
            assert_eq!(
                req["params"]["args"], original,
                "never clear or move the tier"
            );
            fills += 1;
            if side {
                json!({"status": "done", "code": "area_filled", "evidence": {
                    "changed": [change(343)], "completed": 1,
                    "skipped": [{"pos": {"x": 342, "y": 78, "z": 6}, "code": "occupied"}]}})
            } else {
                assert_eq!(fills, 1);
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [change(342)], "completed": 1, "skipped": []}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::from_secs(1),
    );
    assert_eq!(out["result"]["status"], "done", "{calls:?}");
    assert_eq!(out["result"]["evidence"]["completed"], 2);
    assert_eq!(
        out["result"]["evidence"]["changed"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(calls.len(), 4);
    assert_eq!(calls[1]["params"]["deadline_s"], 1);
    assert_eq!(calls[2]["params"]["args"]["y"], 78);
}

/// Review of #1123: at the world ceiling the first stance is already lateral, so
/// it must keep the full recovery allowance (a slow flight is not a timeout).
#[test]
fn ceiling_area_lateral_stance_keeps_full_flight_allowance() {
    let args = json!({"x": 342, "y": 318, "z": 6,
        "x2": 346, "y2": 319, "z2": 10, "block": "minecraft:spruce_leaves"});
    let mut side = false;
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        Value::Null,
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                side = true;
                return json!({"status": "done", "code": "arrived"});
            }
            if side {
                json!({"status": "done", "code": "area_filled",
                    "evidence": {"changed": [], "completed": 0, "skipped": []}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "completed": 0, "skipped": []}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::from_millis(1),
    );
    assert_eq!(out["result"]["status"], "done", "{calls:?}");
    assert!(
        calls[1]["params"]["deadline_s"].as_u64().unwrap() > 1,
        "{calls:?}"
    );
}
