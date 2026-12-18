//! Deterministic recovery/geometry fixture, not a live curriculum verdict.
use super::*;
use std::collections::BTreeSet;

#[test]
fn two_fresh_upper_floors_and_connected_stairs_survive_blocked_flights() {
    // An existing ground floor at 73 must not count as a fresh upper story.
    let before: BTreeSet<(i64, i64, i64)> = (390..395)
        .flat_map(|x| (8..11).map(move |z| (x, 73, z)))
        .collect();
    let mut after = before.clone();
    let mut plan = Vec::new();
    for y in [77, 81] {
        for x in 390..395 {
            for z in 8..11 {
                plan.push((x, y, z));
            }
        }
    }
    // Two stair flights terminate on the two upper floors. Each consecutive
    // tread rises one block and moves one cell horizontally (walk/jump path).
    let stairs: Vec<_> = (1..=8).map(|step| (386 + step, 73 + step, 11)).collect();
    plan.extend(stairs.iter().copied());
    for (x, y, z) in plan {
        let target = json!({"x":x,"y":y,"z":z,"block":"minecraft:oak_planks"});
        let mut at = Value::Null;
        let (out, calls) = run_creative_place_responder_with_budget(
            Value::Null,
            target,
            move |req| {
                if req["method"] == "mc.goto" {
                    at = req["params"]["args"].clone();
                    assert_eq!(req["params"]["deadline_s"], 1);
                    if at["x"] == x && at["y"] == y - 2 && at["z"] == z {
                        json!({"status":"done","code":"arrived"})
                    } else {
                        json!({"status":"timed_out","code":"deadline"})
                    }
                } else if at["x"] == x && at["y"] == y - 2 && at["z"] == z {
                    json!({"status":"done","code":"placed"})
                } else {
                    rej("out_of_reach")
                }
            },
            std::time::Duration::from_secs(8),
            std::time::Duration::from_secs(1),
        );
        assert_eq!(out["result"]["code"], "placed", "cell {x},{y},{z}");
        assert_eq!(calls.iter().filter(|c| c["method"] == "mc.goto").count(), 6);
        // Only confirmed mutations enter the independent geometry check.
        after.insert((x, y, z));
    }
    for y in [77, 81] {
        assert_eq!(
            after
                .difference(&before)
                .filter(|(x, cy, z)| *cy == y && (390..395).contains(x) && (8..11).contains(z))
                .count(),
            15
        );
    }
    let mut prev: (i64, i64, i64) = (386, 73, 11);
    for tread in stairs {
        assert!(after.contains(&tread));
        assert_eq!(tread.1 - prev.1, 1);
        assert_eq!((tread.0 - prev.0).abs() + (tread.2 - prev.2).abs(), 1);
        // Stair path remains clear for a two-block-tall walker.
        assert!(!after.contains(&(tread.0, tread.1 + 1, tread.2)));
        assert!(!after.contains(&(tread.0, tread.1 + 2, tread.2)));
        prev = tread;
    }
    // Each stair landing is adjacent to a fresh floor cell.
    assert!(after.contains(&(390, 77, 10)) && after.contains(&(394, 81, 10)));
}
