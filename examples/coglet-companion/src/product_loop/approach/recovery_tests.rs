use super::tests::*;
use super::*;

fn partial_clear_reach_failure(changed: usize) -> Value {
    clear_receipt("failed", "interrupted", 0, changed)
}

fn clear_args() -> Value {
    json!({"x": 0, "y": 79, "z": 0, "x2": 9, "y2": 80, "z2": 2, "floor_y": 79})
}

fn clear_receipt(status: &str, code: &str, start: usize, changed: usize) -> Value {
    let rows: Vec<Value> = (start..start + changed)
        .map(|cell_x| json!({"pos": {"x": cell_x, "y": 80, "z": 0}, "from": "minecraft:stone", "to": "minecraft:air"}))
        .collect();
    let skipped: Vec<Value> = if status == "done" {
        (0..3)
            .flat_map(|cell_z| (0..10).map(move |cell_x| (cell_x, cell_z)))
            .filter(|(cell_x, cell_z)| *cell_z != 0 || !(start..start + changed).contains(cell_x))
            .map(|(cell_x, cell_z)| json!({"pos": {"x": cell_x, "y": 80, "z": cell_z}, "code": "already_air"}))
            .collect()
    } else {
        Vec::new()
    };
    let note = match status {
        "failed" => "out_of_reach",
        "cancelled" => "task inactive",
        _ => "",
    };
    json!({"status": status, "code": code, "note": note,
           "evidence": {"changed": rows, "skipped": skipped, "completed": changed}})
}

fn run_clear_case(responses: Vec<Value>) -> (Value, Vec<Value>) {
    let mut idx = 0usize;
    run_creative_op_responder_with_budget(
        "mc.clear_area",
        Value::Null,
        clear_args(),
        move |_| {
            let r = responses
                .get(idx)
                .or_else(|| responses.last())
                .cloned()
                .unwrap();
            idx += 1;
            r
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    )
}

#[test]
fn clear_area_recovers_from_partial_progress_out_of_reach_failure() {
    let done = clear_receipt("done", "area_cleared", 3, 4);
    let (out, calls) = run_clear_case(vec![
        partial_clear_reach_failure(3),
        json!({"status": "done", "code": "arrived"}),
        done.clone(),
    ]);
    assert_eq!(out["result"]["status"], "done");
    assert_eq!(out["result"], done);
    assert_eq!(out["confirmed_cells"], 7);
    let methods: Vec<_> = calls
        .iter()
        .map(|c| c["method"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(methods, ["mc.clear_area", "mc.goto", "mc.clear_area"]);
    // Same bounds and floor are re-issued: nothing outside the owner's region.
    assert_eq!(calls[2]["params"]["args"], calls[0]["params"]["args"]);
}

#[test]
fn clear_area_partial_failure_recovery_is_bounded_and_non_reach_never_replays() {
    let responses = vec![
        partial_clear_reach_failure(3),
        json!({"status": "done", "code": "arrived"}),
        clear_receipt("failed", "interrupted", 3, 2),
    ];
    let (out, calls) = run_clear_case(responses);
    // Every retry stays out of reach: bounded candidate list, last refusal surfaces.
    assert!(
        calls.len() < 17,
        "approach retries must be bounded: {}",
        calls.len()
    );
    assert_eq!(out["result"]["status"], "failed");
    assert_eq!(out["confirmed_cells"], 5);
    assert_eq!(out["result"]["evidence"]["completed"], 2);

    let mut protected = partial_clear_reach_failure(1);
    protected["note"] = json!("not_in_claim");
    let (_, calls) = run_clear_case(vec![protected]);
    assert_eq!(
        calls.len(),
        1,
        "non-reach partial failures are never replayed"
    );

    let truncated = json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
        "evidence": {"changed": [], "skipped": [], "completed": 2, "truncated": true}});
    let (_, calls) = run_clear_case(vec![truncated]);
    assert_eq!(
        calls.len(),
        1,
        "truncated evidence is uncertain and never replayed"
    );
}

fn run_actor_case(
    responses: Vec<Value>,
    hook: impl FnMut(&Value, &Shared, &AtomicBool) + Send + 'static,
) -> (Value, Vec<Value>) {
    let mut responses = responses.into_iter();
    run_op_with_hook(
        "mc.clear_area",
        Value::Null,
        clear_args(),
        move |_| responses.next().expect("unexpected replay"),
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
        hook,
        true,
    )
}

#[test]
fn clear_actor_preserves_cumulative_progress_and_final_status() {
    for (status, code, count) in [
        ("done", "area_cleared", 4),
        ("done", "area_cleared", 0),
        ("failed", "interrupted", 2),
        ("cancelled", "stopped", 1),
    ] {
        let mut final_receipt = clear_receipt(status, code, 3, count);
        if status == "failed" {
            final_receipt["note"] = json!("not_in_claim");
        }
        let (out, calls) = run_actor_case(
            vec![
                partial_clear_reach_failure(3),
                json!({"status": "done", "code": "arrived"}),
                final_receipt.clone(),
            ],
            |_, _, _| {},
        );
        assert_eq!(calls.len(), 3);
        assert_eq!(out["result"]["status"], status);
        if status == "done" {
            assert_eq!(out["confirmed_cells"], 3 + count);
            assert_eq!(out["result"], final_receipt);
        } else {
            assert_eq!(out["result"]["evidence"]["completed_cells"], 3 + count);
        }
    }
}

#[test]
fn clear_actor_retains_progress_on_transport_loss_without_replay() {
    for during_retry in [false, true] {
        let mut responses = vec![partial_clear_reach_failure(3)];
        if during_retry {
            responses.push(json!({"status": "done", "code": "arrived"}));
        }
        responses.push(json!({"test_disconnect": true}));
        let (out, calls) = run_actor_case(responses, |_, _, _| {});
        assert_eq!(out["result"]["status"], "uncertain");
        assert_eq!(out["result"]["evidence"]["completed_cells"], 3);
        assert_eq!(calls.len(), if during_retry { 3 } else { 2 });
    }
}

#[test]
fn clear_recovery_timeout_keeps_confirmed_progress() {
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.clear_area",
        Value::Null,
        clear_args(),
        |req| {
            if req["method"] == "mc.clear_area" {
                partial_clear_reach_failure(3)
            } else {
                Value::Null
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::from_secs(20),
    );
    assert!(out["error"].as_str().unwrap().contains("effects uncertain"));
    assert_eq!(out["confirmed_cells"], 3);
    assert_eq!(calls.len(), 2);
}

#[test]
fn clear_actor_non_reach_failure_after_retry_is_not_replayed() {
    let mut protected = clear_receipt("failed", "interrupted", 3, 1);
    protected["note"] = json!("not_in_claim");
    let (out, calls) = run_actor_case(
        vec![
            partial_clear_reach_failure(3),
            json!({"status": "done", "code": "arrived"}),
            protected,
        ],
        |_, _, _| {},
    );
    assert_eq!(out["result"]["status"], "failed");
    assert_eq!(out["result"]["evidence"]["completed_cells"], 4);
    assert_eq!(calls.len(), 3);
}

#[test]
fn clear_actor_fences_stop_revocation_and_disconnect_in_receipt_gaps() {
    for gap in ["mc.clear_area", "mc.goto"] {
        for revoke in ["stop", "owner", "disconnect"] {
            let (out, calls) = run_actor_case(
                vec![
                    partial_clear_reach_failure(3),
                    json!({"status": "done", "code": "arrived"}),
                ],
                move |req, telemetry, paused| {
                    if req["method"] != gap {
                        return;
                    }
                    match revoke {
                        "stop" => paused.store(true, Ordering::SeqCst),
                        "owner" => {
                            telemetry.lock().unwrap().state["data"]["owner"]["online"] =
                                json!(false)
                        }
                        _ => telemetry.lock().unwrap().connected = false,
                    }
                },
            );
            assert_eq!(
                out["result"]["status"], "cancelled",
                "{gap} {revoke}: {out}"
            );
            assert_eq!(out["result"]["evidence"]["completed_cells"], 3);
            assert_eq!(calls.len(), if gap == "mc.goto" { 2 } else { 1 });
        }
    }
}

#[test]
fn clear_malformed_skips_fail_closed() {
    for skipped in [
        json!({"code": "not_in_claim"}),
        json!("already_air"),
        Value::Null,
    ] {
        for count in [0, 1] {
            let mut receipt = partial_clear_reach_failure(count);
            receipt["evidence"]["skipped"] = skipped.clone();
            assert!(!is_recoverable_reach_refusal(
                "mc.clear_area",
                &json!({"result": receipt})
            ));
            let (_, calls) = run_clear_case(vec![receipt]);
            assert_eq!(calls.len(), 1);
        }
    }
    let mut receipt = partial_clear_reach_failure(1);
    receipt["evidence"]
        .as_object_mut()
        .unwrap()
        .remove("skipped");
    assert!(is_recoverable_reach_refusal(
        "mc.clear_area",
        &json!({"result": receipt})
    ));
}

#[test]
fn clear_progress_is_bounded_to_receipted_cells() {
    let mut progress = ConfirmedProgress::default();
    for start in [0, 0, 3, 20] {
        progress.observe(
            "mc.clear_area",
            &clear_args(),
            &json!({"result": clear_receipt("failed", "interrupted", start, 3)}),
        );
    }
    assert_eq!(progress.completed, 9);
}

#[test]
fn clear_progress_rejects_noop_invalid_and_filter_excluded_transitions() {
    for from in [
        "",
        "stone",
        "minecraft:air",
        "minecraft:cave_air",
        "minecraft:void_air",
        "minecraft:stone",
    ] {
        let mut args = clear_args();
        args["blocks"] = json!(["minecraft:dirt"]);
        let mut receipt = clear_receipt("done", "area_cleared", 0, 1);
        receipt["evidence"]["changed"][0]["from"] = json!(from);
        let mut progress = ConfirmedProgress::default();
        progress.observe("mc.clear_area", &args, &json!({"result": receipt}));
        assert_eq!(progress.completed, 0, "invalid transition from {from}");
    }
    let mut args = clear_args();
    args["blocks"] = json!(["minecraft:stone"]);
    let mut progress = ConfirmedProgress::default();
    progress.observe(
        "mc.clear_area",
        &args,
        &json!({"result": clear_receipt("done", "area_cleared", 0, 1)}),
    );
    assert_eq!(progress.completed, 1);
}

#[test]
fn clear_progress_counts_each_confirmed_invocation_even_for_recleared_cells() {
    let final_receipt = clear_receipt("done", "area_cleared", 0, 4);
    let (out, calls) = run_actor_case(
        vec![
            partial_clear_reach_failure(3),
            json!({"status": "done", "code": "arrived"}),
            final_receipt.clone(),
        ],
        |_, _, _| {},
    );
    assert_eq!(calls.len(), 3);
    assert_eq!(out["confirmed_cells"], 7);
    assert_eq!(out["result"], final_receipt);
}

#[test]
fn clear_actor_keeps_recovery_progress_across_rate_limit_backoff() {
    let final_receipt = clear_receipt("done", "area_cleared", 3, 4);
    let (out, calls) = run_actor_case(
        vec![
            partial_clear_reach_failure(3),
            json!({"status": "done", "code": "arrived"}),
            json!({"status": "rejected", "code": "rate_limited", "evidence": {"retry_after_ms": 10}}),
            final_receipt.clone(),
        ],
        |_, _, _| {},
    );
    assert_eq!(calls.len(), 4);
    assert_eq!(out["confirmed_cells"], 7);
    assert_eq!(out["result"], final_receipt);
}

#[test]
fn partial_reach_recovery_is_limited_to_idempotent_area_ops() {
    let receipt = json!({"result": partial_clear_reach_failure(2)});
    assert!(is_recoverable_reach_refusal("mc.clear_area", &receipt));
    assert!(!is_recoverable_reach_refusal("mc.place", &receipt));
    assert!(is_recoverable_reach_refusal("mc.fill_area", &receipt));
}

#[test]
fn enclosed_cottage_roof_fill_recovers_from_interior_before_blocked_overhead() {
    // #1125: the roof fill is refused out_of_reach; the overhead flight above
    // the sealed roof times out. Only the interior column under the roof
    // centre is traversable, and it must be tried before the overhead flight.
    let args = json!({"x": 388, "y": 81, "z": 6, "x2": 392, "y2": 81, "z2": 10, "block": "minecraft:oak_planks"});
    let mut feet = (0, 0, 0);
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 392, "y": 77, "z": 8}),
        args.clone(),
        move |req| {
            if req["method"] == "mc.goto" {
                let t = &req["params"]["args"];
                feet = (
                    t["x"].as_i64().unwrap(),
                    t["y"].as_i64().unwrap(),
                    t["z"].as_i64().unwrap(),
                );
                return if feet == (390, 78, 8) {
                    json!({"status": "done", "code": "arrived"})
                } else {
                    json!({"status": "timed_out", "code": "deadline"})
                };
            }
            if feet == (390, 78, 8) {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 25}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    assert_eq!(
        gotos[0]["params"]["args"],
        json!({"x": 390, "y": 78, "z": 8, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}

#[test]
fn enclosed_hallway_roof_fill_recovers_from_interior_before_blocked_overhead() {
    // #1134: the one-wide hallway roof between two cottages is refused
    // out_of_reach; overhead and side stances are sealed, so the goto times
    // out. The interior column under the roof centre is the only reachable
    // stance and must be tried first, otherwise L2 hallway verification
    // refuses (two furnished buildings with an enclosed connected hallway).
    let args = json!({"x": 392, "y": 81, "z": 8, "x2": 396, "y2": 81, "z2": 8, "block": "minecraft:oak_planks"});
    let mut feet = (0, 0, 0);
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 388, "y": 77, "z": 8}),
        args.clone(),
        move |req| {
            if req["method"] == "mc.goto" {
                let t = &req["params"]["args"];
                feet = (
                    t["x"].as_i64().unwrap(),
                    t["y"].as_i64().unwrap(),
                    t["z"].as_i64().unwrap(),
                );
                return if feet == (394, 78, 8) {
                    json!({"status": "done", "code": "arrived"})
                } else {
                    json!({"status": "timed_out", "code": "deadline"})
                };
            }
            if feet == (394, 78, 8) {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 5}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    assert_eq!(
        gotos[0]["params"]["args"],
        json!({"x": 394, "y": 78, "z": 8, "r": 1})
    );
    assert_eq!(calls.last().unwrap()["params"]["args"], args);
}

#[test]
fn thin_area_keeps_short_probes_for_second_interior_and_overhead_flights() {
    // Regression: when thin_area_interior_targets prepends 2 interior probes
    // before an overhead approach_target, all 3 probes must keep deadline_s=1
    // so a blocked first probe does not burn the budget on the second probe.
    let args = json!({"x": 388, "y": 81, "z": 6, "x2": 392, "y2": 81, "z2": 10, "block": "minecraft:oak_planks"});
    let mut arrived_side = false;
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 392, "y": 77, "z": 8}),
        args.clone(),
        move |req| {
            if req["method"] == "mc.goto" {
                let y = req["params"]["args"]["y"].as_i64().unwrap();
                if matches!(y, 78 | 79 | 83) {
                    return json!({"status": "timed_out", "code": "deadline"});
                }
                arrived_side = true;
                return json!({"status": "done", "code": "arrived"});
            }
            if arrived_side {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 25}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    assert_eq!(gotos.len(), 4, "{gotos:?}");
    for (idx, expected_y) in [(0, 78), (1, 79), (2, 83)] {
        assert_eq!(gotos[idx]["params"]["args"]["y"], expected_y, "{gotos:?}");
        assert_eq!(gotos[idx]["params"]["deadline_s"], 1, "{gotos:?}");
    }
    assert_eq!(gotos[3]["params"]["args"]["y"], 81, "{gotos:?}");
    assert!(
        gotos[3]["params"]["deadline_s"].as_u64() > Some(1),
        "{gotos:?}"
    );
}

#[test]
fn resumed_hallway_fill_with_already_placed_skips_recovers_from_reach_interruption() {
    // #1145: re-issuing a hallway fill over cells an earlier attempt already filled is
    // skipped `already_placed` (idempotent resume), not `occupied`. A partial
    // out_of_reach interruption carrying only such skips must be recovered from a
    // reachable stance instead of failing the "enclosed connected hallway" verifier.
    // A foreign `occupied` skip stays fatal.
    let receipt = |skips: Value| {
        json!({"result": {"status": "failed", "code": "interrupted", "note": "out_of_reach",
            "evidence": {"changed": [{"pos": {"x": 395, "y": 81, "z": 8}}], "completed": 1, "skipped": skips}}})
    };
    let placed = json!([{"code": "already_placed", "pos": {"x": 393, "y": 81, "z": 8}}]);
    assert!(is_recoverable_reach_refusal(
        "mc.fill_area",
        &receipt(placed.clone())
    ));
    assert!(!is_recoverable_reach_refusal(
        "mc.fill_area",
        &receipt(json!([{"code": "occupied", "pos": {"x": 393, "y": 81, "z": 8}}]))
    ));

    let args = json!({"x": 392, "y": 81, "z": 8, "x2": 396, "y2": 81, "z2": 8, "block": "minecraft:oak_planks"});
    let mut fills = 0;
    let (out, _calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 388, "y": 77, "z": 8}),
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                return json!({"status": "done", "code": "arrived"});
            }
            fills += 1;
            if fills == 1 {
                receipt(placed.clone())["result"].clone()
            } else {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 4}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{out}");
}

#[test]
fn floor_layer_under_helper_is_approached_from_above_not_from_inside_terrain() {
    // #911: an L2 cottage floor fill at y=76 while the helper stands on it
    // (feet y=77). Side stances at the layer's own height, and interior
    // stances below it, are inside the ground: every such flight runs to its
    // deadline and the observation expires with "action not retried".
    let args = json!({"x": 392, "y": 76, "z": 8, "x2": 396, "y2": 76, "z2": 12, "block": "minecraft:cobblestone"});
    let mut arrived = false;
    let (out, calls) = run_creative_op_responder_with_budget(
        "mc.fill_area",
        json!({"x": 388.5, "y": 77.0, "z": 8.5}),
        args,
        move |req| {
            if req["method"] == "mc.goto" {
                if req["params"]["args"]["y"].as_i64().unwrap() <= 76 {
                    return json!({"status": "timed_out", "code": "deadline"});
                }
                arrived = true;
                return json!({"status": "done", "code": "arrived"});
            }
            if arrived {
                json!({"status": "done", "code": "area_filled", "evidence": {"completed": 25}})
            } else {
                json!({"status": "failed", "code": "interrupted", "note": "out_of_reach",
                    "evidence": {"changed": [], "skipped": [], "completed": 0}})
            }
        },
        std::time::Duration::from_secs(15),
        std::time::Duration::ZERO,
    );
    assert_eq!(out["result"]["code"], "area_filled", "{calls:?}");
    let gotos: Vec<_> = calls.iter().filter(|c| c["method"] == "mc.goto").collect();
    assert!(!gotos.is_empty(), "{calls:?}");
    for goto in &gotos {
        assert!(
            goto["params"]["args"]["y"].as_i64().unwrap() > 76,
            "{gotos:?}"
        );
    }
}
