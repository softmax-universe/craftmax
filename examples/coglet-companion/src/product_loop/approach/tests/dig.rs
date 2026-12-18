//! Creative `mc.dig` approach-recovery tests (split from approach.rs for LOC).
use super::*;

#[test]
fn dig_recovery_uses_target_height_and_lower_cardinal_stances() {
    let args = json!({"x": 10, "y": 80, "z": 5});
    assert_eq!(
        approach_target("mc.dig", &args),
        Some(json!({"x": 10, "y": 82, "z": 5, "r": 1}))
    );
    let (out, calls) = run_op_responder(
        "mc.dig",
        true,
        Value::Null,
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                json!({"status": "done", "code": "arrived"})
            } else {
                rej("out_of_reach")
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "out_of_reach");
    let stances: Vec<Value> = calls
        .iter()
        .filter(|c| c["method"] == "mc.goto")
        .map(|c| c["params"]["args"].clone())
        .collect();
    for y in [80, 79] {
        assert!(
            stances.contains(&json!({"x": 12, "y": y, "z": 5, "r": 1})),
            "missing stance y={y}: {stances:?}"
        );
    }
}

#[test]
fn dig_recovery_is_creative_only_and_never_replays_changed_cells() {
    for (creative, refusal, expected) in [
        (true, rej("out_of_reach"), 3),
        (false, rej("out_of_reach"), 1),
        (
            true,
            json!({"status":"failed", "code":"out_of_reach", "evidence":{"completed":1,"changed":[{"to":"minecraft:air"}]}}),
            1,
        ),
        (true, rej("occupied"), 1),
    ] {
        let mut first = true;
        let (_, calls) = run_op_responder(
            "mc.dig",
            creative,
            Value::Null,
            json!({"x": 10, "y": 80, "z": 5}),
            move |_| {
                if first {
                    first = false;
                    refusal.clone()
                } else {
                    json!({"status":"done", "code":"ok"})
                }
            },
            std::time::Duration::from_secs(15),
            std::time::Duration::ZERO,
        );
        assert_eq!(calls.len(), expected);
        if expected == 3 {
            assert_eq!(calls[1]["method"], "mc.goto");
            assert_eq!(calls[2]["method"], "mc.dig");
        }
    }
}

#[test]
fn approach_target_respects_ceiling_and_world_border() {
    assert_eq!(
        approach_target("mc.place", &json!({"x": 10, "y": 318, "z": 5})),
        Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target("mc.place", &json!({"x": -30_000_000, "y": 319, "z": 5})),
        Some(json!({"x": -29_999_998, "y": 319, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.blueprint",
            &json!({"x": 10, "y": 318, "z": 5, "size": {"x": 3, "y": 1, "z": 3}})
        ),
        Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.fill_area",
            &json!({"x": 341, "y": 78, "z": 5, "x2": 347, "y2": 80, "z2": 11})
        ),
        Some(json!({"x": 344, "y": 82, "z": 8, "r": 1}))
    );
    assert_eq!(
        approach_target(
            "mc.fill_area",
            &json!({"x": 15, "y": 318, "z": 5, "x2": 10, "y2": 319, "z2": 9})
        ),
        Some(json!({"x": 8, "y": 319, "z": 7, "r": 1}))
    );
    assert!(!is_zero_change_reach_refusal(&json!({
        "result": {
            "status": "failed",
            "code": "interrupted",
            "note": "out_of_reach",
            "evidence": {"changed": [], "completed": 0, "skipped": [{"code": "occupied", "pos": {"x": 341, "y": 78, "z": 5}}]}
        }
    })));
    assert!(is_zero_change_reach_refusal(&json!({
        "result": {
            "status": "failed",
            "code": "interrupted",
            "note": "out_of_reach",
            "evidence": {"changed": [], "completed": 0, "skipped": []}
        }
    })));
}
