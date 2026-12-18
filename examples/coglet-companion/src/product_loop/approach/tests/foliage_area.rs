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
                // The canopy blocks the interior column (y < 78) and the
                // overhead stance (y 80); only the tier-height side is open.
                if target["y"] != 78 {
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
    assert_eq!(calls.len(), 6, "{calls:?}");
    for call in &calls[1..4] {
        assert_eq!(call["params"]["deadline_s"], 1, "{calls:?}");
    }
    assert_eq!(calls[4]["params"]["args"]["y"], 78);
}

#[test]
fn ceiling_area_keeps_full_lateral_flight() {
    // approach_target already picks a lateral stance at the world ceiling, so
    // the short overhead probe must not shorten that first flight.
    let args = json!({"x": 342, "y": 318, "z": 6,
        "x2": 346, "y2": 319, "z2": 10, "block": "minecraft:spruce_leaves"});
    let mut fills = 0;
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        Value::Null,
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                return json!({"status": "done", "code": "arrived"});
            }
            fills += 1;
            if fills == 1 {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "completed": 1, "skipped": []}})
            } else {
                json!({"status": "done", "code": "area_filled", "evidence": {"changed": [], "completed": 1}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::from_secs(1),
    );
    assert_eq!(out["result"]["status"], "done", "{calls:?}");
    assert_eq!(calls[1]["method"], "mc.goto");
    assert!(
        calls[1]["params"]["deadline_s"].as_u64() > Some(1),
        "{calls:?}"
    );
}
