//! Offline batching and receipt-compaction tests. Authored completions are not live-model evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, MAX_BATCH, PLANNER, USER, compact_receipts};
use serde_json::{Value, json};

fn place(x: i64) -> Value {
    json!({"skill":"place","args_json":json!({"x":x,"y":70,"z":0,"block":"minecraft:stone"}).to_string()})
}
fn done(h: &mut MemoryHost, corr: &str, status: &str) {
    let action = h
        .actions
        .iter()
        .rfind(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    let receipt = json!({"source":"adapter","result":{"status":status,"code":"x","evidence":{}}});
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":action,"outcome_json":receipt.to_string()}),
        corr,
    )
    .unwrap();
}
fn acts(h: &MemoryHost) -> usize {
    h.actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count()
}
fn build_job() -> (MemoryHost, String) {
    let mut h = MemoryHost::default();
    let corr = "2".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a wall","play_profile":"creative-sandbox"}),
        &corr,
    )
    .unwrap();
    (h, corr)
}

#[test]
fn local_planning_cannot_be_batched_with_physical_actions() {
    for name in [
        "expand_build_brief",
        "compose_site_plan",
        "refine_build_details",
    ] {
        for steps in [
            vec![place(0), json!({"skill":name,"args_json":"{}"})],
            vec![json!({"skill":name,"args_json":"{}"}), place(0)],
        ] {
            let (mut h, corr) = build_job();
            let req = h.models[0].id.clone();
            let decision = json!({"action":null,"actions":steps});
            h.event(
                PLANNER,
                "model.result",
                json!({"request_id":req,"decision_json":decision.to_string()}),
                &corr,
            )
            .unwrap();
            assert_eq!(acts(&h), 0);
            assert_eq!(
                h.models.len(),
                2,
                "rejected batch must replan, never partially dispatch"
            );
            let p: Value =
                serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
            assert!(
                p["plan_validation_errors"][0]["reason"]
                    .as_str()
                    .unwrap()
                    .contains(name)
            );
        }

        let (mut h, corr) = build_job();
        let req = h.models[0].id.clone();
        let decision = json!({"action":null,"actions":[{"skill":name,"args_json":"{}"}]});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(acts(&h), 0);
        assert_eq!(h.models.len(), 2);
        let p: Value =
            serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(p["plan_validation_errors"], json!([]));
    }
}

#[test]
fn refine_build_details_can_share_batch_with_readonly_query_without_dropping_guards() {
    let vox = || json!({"skill":"query","args_json":{"what":"voxel_projection","min":{"x":0,"y":70,"z":0},"max":{"x":4,"y":72,"z":4}}});
    let refine =
        json!({"skill":"refine_build_details","args_json":{"missing_details":["verify hull"]}});

    // Mixed [query(voxel_projection), refine_build_details] runs refine locally and dispatches mc.query in the same turn.
    let (mut h, corr) = build_job();
    let req = h.models[0].id.clone();
    let decision = json!({"action":null,"actions":[vox(), refine]});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(
        acts(&h),
        1,
        "mc.query must dispatch immediately alongside refine_build_details"
    );
    assert_eq!(h.models.len(), 1);
    assert!(h.actions.iter().any(|a| a.capability == "product.thought"
        && a.args["skill"].as_text() == Some("refine_build_details")));

    // Completing mc.query provides both finishing_plan and the voxel_projection receipt.
    done(&mut h, &corr, "done");
    assert_eq!(h.models.len(), 2);
    let p: Value = serde_json::from_str(h.models[1].input["prompt"].as_text().unwrap()).unwrap();
    assert!(p["finishing_plan"].is_object());

    // [refine_build_details, query, query] does not clear fresh_queries at refine_build_details.
    let (mut h2, corr2) = build_job();
    let req2 = h2.models[0].id.clone();
    let dup = json!({"action":null,"actions":[refine, vox(), vox()]});
    h2.event(
        PLANNER,
        "model.result",
        json!({"request_id":req2,"decision_json":dup.to_string()}),
        &corr2,
    )
    .unwrap();
    assert_eq!(acts(&h2), 0);
    let p2: Value = serde_json::from_str(h2.models[1].input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        p2["plan_validation_errors"][0]["reason"]
            .as_str()
            .unwrap()
            .contains("duplicate_fresh_query")
    );

    // Mixed [query, refine_build_details] still counts toward MAX_QUERY_ROUNDS (6).
    let (mut h3, corr3) = build_job();
    for i in 0..6 {
        let req_i = h3.models.last().unwrap().id.clone();
        let q = json!({"skill":"query","args_json":{"what":"voxel_projection","min":{"x":i,"y":70,"z":0},"max":{"x":i+2,"y":72,"z":2}}});
        let dec = json!({"action":null,"actions":[q, refine]});
        h3.event(
            PLANNER,
            "model.result",
            json!({"request_id":req_i,"decision_json":dec.to_string()}),
            &corr3,
        )
        .unwrap();
        done(&mut h3, &corr3, "done");
    }
    let req_7 = h3.models.last().unwrap().id.clone();
    let q7 = json!({"skill":"query","args_json":{"what":"voxel_projection","min":{"x":7,"y":70,"z":0},"max":{"x":9,"y":72,"z":2}}});
    h3.event(PLANNER, "model.result", json!({"request_id":req_7,"decision_json":json!({"action":null,"actions":[q7, refine]}).to_string()}), &corr3).unwrap();
    let p7: Value =
        serde_json::from_str(h3.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        p7["plan_validation_errors"][0]["reason"]
            .as_str()
            .unwrap()
            .contains("query_loop")
    );

    // With a suspended goal on the stack and resume_suspended != false, [query, refine_build_details] rejects instead of clearing goal_stack.
    let (mut h4, corr4) = build_job();
    h4.event(
        USER,
        "user.steer",
        json!({"text":"why are we building that","supersede":true}),
        &corr4,
    )
    .unwrap();
    let req_s = h4.models.last().unwrap().id.clone();
    h4.event(PLANNER, "model.result", json!({"request_id":req_s,"decision_json":json!({"action":null,"actions":[vox(), refine]}).to_string()}), &corr4).unwrap();
    let ps: Value =
        serde_json::from_str(h4.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        !ps["suspended_goals"].as_array().unwrap().is_empty(),
        "suspended goal must not be cleared"
    );
    assert!(
        ps["plan_validation_errors"][0]["reason"]
            .as_str()
            .unwrap()
            .contains("suspended goal")
    );
}

#[test]
fn multi_op_batch_runs_sequentially_without_a_model_round_trip() {
    let (mut h, corr) = build_job();
    let req = h.models[0].id.clone();
    assert_eq!(MAX_BATCH, 32);
    let decision = json!({"reply":null,"build_brief":"Stone walls, timber trim, pitched roof; keep doorway clear.","action":null,"actions":(0..32).map(place).collect::<Vec<_>>()});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(acts(&h), 1);
    for expected in 2..=32 {
        done(&mut h, &corr, "done");
        assert_eq!(acts(&h), expected);
        assert_eq!(h.models.len(), 1);
    }
    assert_eq!(h.models.len(), 1, "no planner call between batched steps");
    done(&mut h, &corr, "done");
    assert_eq!(h.models.len(), 2, "planner resumes once the batch drains");
    let reports: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "product.report")
        .collect();
    assert_eq!(
        reports.len(),
        1,
        "dispatch and returning to planning must not repeat the mission report"
    );
    assert_eq!(reports[0].args["status"].as_text(), Some("planning"));
    assert_eq!(reports[0].args["intent_status"].as_text(), Some("working"));
    let progress: Vec<Value> = h
        .actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .map(|a| serde_json::from_str::<Value>(&serde_json::to_string(&a.args).unwrap()).unwrap())
        .collect();
    for (index, action) in progress.iter().enumerate() {
        assert_eq!(action["progress"]["done"], index);
        assert_eq!(action["progress"]["phase"], "acting");
    }
    let ops: Vec<_> = h
        .actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .map(|a| a.args["args_json"].as_text().unwrap().to_string())
        .collect();
    for (x, args) in ops.iter().enumerate() {
        assert_eq!(serde_json::from_str::<Value>(args).unwrap()["x"], x);
    }
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(prompt["build_plan"]["kind"], "inline_build_brief");
    assert_eq!(prompt["build_plan"]["advisory"], true);
    assert!(
        prompt["build_plan"]["summary"]
            .as_str()
            .unwrap()
            .contains("doorway")
    );
}

#[test]
fn batch_stops_at_first_non_done_receipt_and_returns_to_the_planner() {
    let (mut h, corr) = build_job();
    let req = h.models[0].id.clone();
    let decision = json!({"action":null,"actions":[place(0), place(1), place(2)]});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &corr,
    )
    .unwrap();
    done(&mut h, &corr, "rejected");
    assert_eq!(acts(&h), 1);
    assert_eq!(h.models.len(), 2);
}

#[test]
fn batch_is_bounded_validated_and_exclusive_with_single_action() {
    for decision in [
        json!({"action":null,"actions":(0..=MAX_BATCH as i64).map(place).collect::<Vec<_>>()}),
        json!({"action":place(0),"actions":[place(1)]}),
        json!({"action":null,"actions":[place(0), {"skill":"mc.place","args_json":"{}"}]}),
    ] {
        let (mut h, corr) = build_job();
        let req = h.models[0].id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        assert_eq!(acts(&h), 0, "{decision}");
    }
    let (mut h, corr) = build_job();
    let req = h.models[0].id.clone();
    let max = json!({"action":null,"actions":(0..MAX_BATCH as i64).map(place).collect::<Vec<_>>()});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":max.to_string()}),
        &corr,
    )
    .unwrap();
    assert_eq!(acts(&h), 1);
}

#[test]
fn old_adapter_receipts_compact_to_one_line_keeping_the_last_three_full() {
    let (mut h, corr) = build_job();
    let req = h.models[0].id.clone();
    let big = "z".repeat(600);
    let decision = json!({"action":null,"actions":(0..6).map(place).collect::<Vec<_>>()});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":decision.to_string()}),
        &corr,
    )
    .unwrap();
    for _ in 0..6 {
        let action = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let receipt = json!({"source":"adapter","result":{"status":"done","code":"placed","evidence":{"blob":big}}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":receipt.to_string()}),
            &corr,
        )
        .unwrap();
    }
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let receipts = prompt["adapter_receipts_json"].as_array().unwrap();
    assert_eq!(receipts.len(), 6);
    for (i, r) in receipts.iter().enumerate() {
        let r = r.as_str().unwrap();
        if i < 3 {
            assert!(
                r.starts_with("[summary]") && r.len() < 240 && !r.contains(&big),
                "{r}"
            );
        } else {
            assert!(r.contains(&big), "recent receipt keeps full detail");
        }
    }
}

#[test]
fn compact_receipts_is_idempotent_and_bounds_prompt_size() {
    let full = |i: i64| {
        json!({"action_id":i.to_string(),"op":"mc.place","args_json":"{}",
        "outcome":{"source":"adapter","result":{"status":"done","code":"placed","evidence":{"changed":vec![0; 200]}}}}).to_string()
    };
    let mut r: Vec<String> = (0..20).map(full).collect();
    let before: usize = r.iter().map(String::len).sum();
    compact_receipts(&mut r);
    let once = r.clone();
    compact_receipts(&mut r);
    assert_eq!(once, r);
    assert!(
        r[..17]
            .iter()
            .all(|x| x.starts_with("[summary]") && x.contains("changed=200"))
    );
    assert!(r[17..].iter().all(|x| x.starts_with('{')));
    assert!(r.iter().map(String::len).sum::<usize>() < before / 3);
}

#[test]
fn large_builds_are_not_cut_off_at_sixteen_rounds() {
    let (mut h, corr) = build_job();
    for x in 0..40 {
        let req = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":json!({"action":place(x)}).to_string()}),
            &corr,
        )
        .unwrap();
        let action = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap()
            .id
            .clone();
        let receipt = json!({"source":"adapter","result":{"status":"done","code":"placed","evidence":{"changed":[{"x":x,"y":70,"z":0,"block":"minecraft:stone"}]}}});
        h.event(
            BODY,
            "body.receipt",
            json!({"action_id":action,"outcome_json":receipt.to_string()}),
            &corr,
        )
        .unwrap();
    }
    assert!(h.models.len() > 17);
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
}

#[test]
fn repeated_movement_is_skipped_at_the_head_and_within_a_batch() {
    let come = json!({"skill":"come","args_json":"{}"});
    for already_arrived in [true, false] {
        let (mut h, corr) = build_job();
        if already_arrived {
            let req = h.models.last().unwrap().id.clone();
            let decision = json!({"action":come});
            h.event(
                PLANNER,
                "model.result",
                json!({"request_id":req,"decision_json":decision.to_string()}),
                &corr,
            )
            .unwrap();
            done(&mut h, &corr, "done");
        }
        let req = h.models.last().unwrap().id.clone();
        let decision = json!({"action":null,"actions":[come, come, place(0)]});
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":req,"decision_json":decision.to_string()}),
            &corr,
        )
        .unwrap();
        if !already_arrived {
            assert_eq!(acts(&h), 1);
            done(&mut h, &corr, "done");
        }
        assert_eq!(acts(&h), 2);
        let action = h
            .actions
            .iter()
            .rfind(|a| a.capability == "minecraft.act")
            .unwrap();
        assert_eq!(action.args["op"].as_text(), Some("mc.place"));
    }
}

#[test]
fn compact_receipts_preserve_completed_and_mark_retained_samples() {
    let full = json!({"op":"mc.clear_area","args_json":"{}","outcome":{
        "source":"adapter","truncated":true,"result":{"status":"failed","code":"interrupted",
        "evidence":{"completed":96,"changed":vec![0; 83]}}}})
    .to_string();
    let mut receipts = vec![full; 4];
    compact_receipts(&mut receipts);
    assert!(
        receipts[0].contains("completed=96 truncated=true changed_samples=83"),
        "{}",
        receipts[0]
    );
}

#[test]
fn compact_receipts_keep_target_when_block_filters_are_long() {
    let args = json!({"blocks":["minecraft:stone_bricks","minecraft:deepslate_tiles","minecraft:polished_andesite","minecraft:oak_planks","minecraft:smooth_quartz"],
        "x":10,"y":64,"z":-20,"x2":18,"y2":70,"z2":-12,"floor_y":63}).to_string();
    let full = json!({"op":"mc.clear_area","args_json":args,"outcome":{"source":"adapter",
        "result":{"status":"done","evidence":{"completed":40}}}})
    .to_string();
    let mut receipts = vec![full; 4];
    compact_receipts(&mut receipts);
    let line = &receipts[0];
    for want in ["x=10", "z2=-12", "floor_y=63", "blocks=[5]", "completed=40"] {
        assert!(line.contains(want), "{want} missing from {line}");
    }
}

#[test]
fn compact_receipts_keep_blueprint_geometry_before_long_block_id() {
    let args = json!({"x":29999990,"y":2000,"z":-29999990,"size":{"x":4,"y":3,"z":8},
        "block":"minecraft:polished_blackstone_brick_stairs"})
    .to_string();
    let full = json!({"op":"mc.blueprint","args_json":args,"outcome":{"result":{"status":"done"}}})
        .to_string();
    let mut receipts = vec![full; 4];
    compact_receipts(&mut receipts);
    for want in [
        "x=29999990",
        "y=2000",
        "z=-29999990",
        "size={\"x\":4,\"y\":3,\"z\":8}",
    ] {
        assert!(
            receipts[0].contains(want),
            "{want} missing from {}",
            receipts[0]
        );
    }
}

#[test]
fn parcel_group_requires_host_opt_in_and_stops_at_the_first_overlapping_footprint() {
    let fill = |x, x2| {
        json!({"skill":"fill_area","args_json":json!({
        "x": x, "x2": x2, "y": 70, "y2": 70, "z": 0, "z2": 0, "block":"minecraft:stone",
    }).to_string()})
    };
    for enabled in [false, true] {
        let mut host = MemoryHost::default();
        let correlation = "3".repeat(32);
        host.event(USER, "user.request", json!({
            "intent":"Build two strips, then finish the first", "advertised_ops":["mc.fill_area"],
            "parcel_workers":enabled
        }), &correlation).unwrap();
        let decision = json!({"actions":[fill(2, 1), fill(3, 4), fill(2, 2)]});
        let model = host.models[0].id.clone();
        host.event(
            PLANNER,
            "model.result",
            json!({
                "request_id":model, "decision_json":decision.to_string()
            }),
            &correlation,
        )
        .unwrap();
        let action = host
            .actions
            .iter()
            .find(|a| a.capability == "minecraft.act")
            .unwrap();
        assert_eq!(acts(&host), 1);
        if enabled {
            let Some(coglet_types::Value::Array(parcels)) = action.args.get("parcels") else {
                panic!("expected an independent committed parcel");
            };
            assert_eq!(
                parcels.len(),
                1,
                "reversed X corners still overlap the third box"
            );
            let id = action.id.clone();
            let receipt = json!({"source":"coordinator","result":{
                "status":"cancelled","code":"parcel_incomplete","evidence":{"completed":2}
            }});
            host.event(
                BODY,
                "body.receipt",
                json!({
                    "action_id":id, "outcome_json":receipt.to_string()
                }),
                &correlation,
            )
            .unwrap();
            assert_eq!(
                acts(&host),
                1,
                "partial group cannot release its dependent successor"
            );
            let prompt: Value =
                serde_json::from_str(host.models[1].input["prompt"].as_text().unwrap()).unwrap();
            assert!(
                prompt["adapter_receipts_json"][0]
                    .as_str()
                    .unwrap()
                    .contains("parcel_incomplete")
            );
        } else {
            assert!(action.args.get("parcels").is_none());
            done(&mut host, &correlation, "done");
            assert_eq!(acts(&host), 2);
        }
    }
}
