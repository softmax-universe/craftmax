//! Upper-story `mc.place` approach-recovery tests (split from approach.rs for LOC).
use super::*;

#[test]
fn upper_story_place_stands_in_room_below_when_overhead_and_sides_are_occluded() {
    // #1052: L2 stories. Every overhead/side stance for an upper-floor cell is
    // occluded, so the placement is only reachable from inside the room below
    // (feet two cells under the cell). The fake Fabric models that geometry.
    let args = json!({"x": 390, "y": 81, "z": 8, "block": "minecraft:oak_planks"});
    let stance = std::sync::Arc::new(std::sync::Mutex::new(json!(null)));
    let seen = stance.clone();
    let (out, calls) = run_creative_place_responder(Value::Null, args.clone(), move |req| {
        if req["method"] == "mc.goto" {
            *seen.lock().unwrap() = req["params"]["args"].clone();
            return if req["params"]["args"]["y"] == 79 {
                json!({"status": "done", "code": "arrived"})
            } else {
                // Confirmed blocked flights must not starve the room below.
                json!({"status": "timed_out", "code": "deadline"})
            };
        }
        let at = seen.lock().unwrap().clone();
        if at["y"] == 79 && at["x"] == 390 && at["z"] == 8 {
            json!({"status": "done", "code": "placed"})
        } else {
            rej("out_of_reach")
        }
    });
    assert_eq!(out["result"]["code"], "placed");
    let last_goto = calls
        .iter()
        .rev()
        .find(|c| c["method"] == "mc.goto")
        .unwrap();
    assert_eq!(
        last_goto["params"]["args"],
        json!({"x": 390, "y": 79, "z": 8, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}
