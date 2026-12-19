//! A confirmed blocked side flight must not starve the opposite side (#1143).
use super::*;

#[test]
fn upper_story_air_cut_recovers_after_first_side_times_out() {
    // L2 stories trace: every interior probe times out, the overhead stance
    // arrives but still cannot reach, and the east side stance is blocked.
    // The west side stance is open and must still be tried.
    let args = json!({"x": 395, "y": 93, "z": 11, "block": "minecraft:air"});
    let at = std::sync::Arc::new(std::sync::Mutex::new(json!(null)));
    let seen = at.clone();
    let (out, calls) = run_creative_place_responder(Value::Null, args.clone(), move |req| {
        if req["method"] == "mc.goto" {
            let target = req["params"]["args"].clone();
            *seen.lock().unwrap() = target.clone();
            let open = matches!(
                (
                    target["x"].as_i64(),
                    target["y"].as_i64(),
                    target["z"].as_i64()
                ),
                (Some(395), Some(95), Some(11)) | (Some(393), Some(93), Some(11))
            );
            return if open {
                json!({"status": "done", "code": "arrived"})
            } else {
                json!({"status": "timed_out", "code": "deadline"})
            };
        }
        if *seen.lock().unwrap() == json!({"x": 393, "y": 93, "z": 11, "r": 1}) {
            json!({"status": "done", "code": "placed"})
        } else {
            rej("out_of_reach")
        }
    });
    assert_eq!(out["result"]["code"], "placed");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    let east = gotos
        .iter()
        .position(|c| c["params"]["args"] == json!({"x": 397, "y": 93, "z": 11, "r": 1}))
        .expect("east side stance was tried");
    assert!(gotos[east]["params"]["deadline_s"].as_u64().unwrap() <= 3);
    assert_eq!(
        gotos.last().unwrap()["params"]["args"],
        json!({"x": 393, "y": 93, "z": 11, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}

#[test]
fn hallway_clear_area_recovers_after_blocked_west_side_times_out() {
    // #1134 L2 hallway trace: the clear_area box abuts the first cottage, so
    // the overhead stance (400,86,10) and the west side stance (395,84,10)
    // both time out. The west flight must be bounded so the open east side
    // is still reached and the clear completes.
    let args = json!({"floor_y": 76, "x": 397, "x2": 404, "y": 77, "y2": 84, "z": 7, "z2": 13});
    let mut feet = (0, 0, 0);
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.clear_area",
        Value::Null,
        args.clone(),
        move |req| {
            if req["method"] == "mc.goto" {
                let t = &req["params"]["args"];
                feet = (
                    t["x"].as_i64().unwrap(),
                    t["y"].as_i64().unwrap(),
                    t["z"].as_i64().unwrap(),
                );
                return if feet == (406, 84, 10) {
                    json!({"status": "done", "code": "arrived"})
                } else {
                    json!({"status": "timed_out", "code": "deadline"})
                };
            }
            if feet == (406, 84, 10) {
                json!({"status": "done", "code": "area_cleared", "evidence": {"completed": 40}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_cleared", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    let west = gotos
        .iter()
        .position(|c| c["params"]["args"] == json!({"x": 395, "y": 84, "z": 10, "r": 1}))
        .expect("west side stance was tried");
    assert!(gotos[west]["params"]["deadline_s"].as_u64().unwrap() <= 3);
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}
