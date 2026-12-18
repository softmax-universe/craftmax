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
