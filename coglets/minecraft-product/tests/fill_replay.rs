//! A completed floor fill must not be replayed as if it were another story (#1167).
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const FILL: &str =
    r#"{"block":"minecraft:oak_planks","x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12}"#;

fn plan(h: &mut MemoryHost, corr: &str, args: &str) {
    let req = h.models.last().unwrap().id.clone();
    let d = json!({"completion_requirements":[],"action":{"skill":"fill_area","args_json":args}});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":d.to_string()}),
        corr,
    )
    .unwrap();
}
fn receipt(h: &mut MemoryHost, corr: &str, result: Value) {
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
}
fn start(h: &mut MemoryHost, corr: &str) {
    h.event(USER, "user.request", json!({"intent":"Add two fresh upper stories with traversable stairs","advertised_ops":["mc.fill_area","mc.goto","mc.place"]}), corr).unwrap();
}
fn acts(h: &MemoryHost) -> usize {
    h.actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count()
}

#[test]
fn completed_upper_floor_cannot_be_replayed_instead_of_building_the_other_story() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    plan(&mut h, &corr, FILL);
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","code":"area_filled","evidence":{"skipped":[]}}),
    );
    let (acted, asked) = (acts(&h), h.models.len());
    plan(&mut h, &corr, FILL);
    assert_eq!(
        acts(&h),
        acted,
        "identical completed fill must not be dispatched again"
    );
    assert_eq!(
        h.models.len(),
        asked + 1,
        "planner must be re-asked with feedback"
    );
    // A different story (higher y) is still accepted.
    plan(
        &mut h,
        &corr,
        &FILL.replace("\"y\":81,\"y2\":81", "\"y\":85,\"y2\":85"),
    );
    assert_eq!(acts(&h), acted + 1);
}

#[test]
fn partially_skipped_fill_remains_retryable() {
    for (status, skipped) in [("done", json!([{"code":"out_of_reach"}]))] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":status,"evidence":{"skipped":skipped}}),
        );
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted + 1, "{status} fill must stay retryable");
    }
}

#[test]
fn clear_then_refill_batch_and_mutating_receipts_reopen_the_cells() {
    let clear = json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()});
    let fill = json!({"skill":"fill_area","args_json":FILL});
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    h.event(
        USER,
        "user.request",
        json!({"intent":"Rebuild the floor","advertised_ops":["mc.fill_area","mc.clear_area"]}),
        &corr,
    )
    .unwrap();
    plan(&mut h, &corr, FILL);
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","code":"area_filled","evidence":{"skipped":[]}}),
    );
    let acted = acts(&h);
    let req = h.models.last().unwrap().id.clone();
    let d = json!({"completion_requirements":[],"action":null,"actions":[clear, fill]});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":d.to_string()}),
        &corr,
    )
    .unwrap();
    let clear_action = h.actions.last().unwrap();
    assert_eq!(clear_action.capability, "actor.assign_program");
    let id = clear_action.id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}), &corr).unwrap();
    assert_eq!(
        acts(&h),
        acted + 1,
        "refill must dispatch after clear completes"
    );
}
fn decision(h: &mut MemoryHost, corr: &str, actions: Value) {
    let req = h.models.last().unwrap().id.clone();
    let d = json!({"completion_requirements":[],"actions":actions});
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":req,"decision_json":d.to_string()}),
        corr,
    )
    .unwrap();
}

#[test]
fn equivalent_cuboids_and_nested_build_plans_cannot_replay_completed_fill() {
    for nested in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let acted = h.actions.len();
        let mut args: Value = serde_json::from_str(FILL).unwrap();
        args["x"] = json!(396);
        args["x2"] = json!(393);
        args["hollow"] = json!(false);
        let step = json!({"skill":"fill_area","args_json":args.to_string()});
        let actions = if nested {
            json!([{"skill":"build_plan","args_json":json!({"steps":[step]}).to_string()}])
        } else {
            json!([step])
        };
        decision(&mut h, &corr, actions);
        assert_eq!(
            h.actions.len(),
            acted,
            "equivalent replay (nested={nested}) must not dispatch"
        );
    }
}

#[test]
fn disjoint_clear_cannot_license_replay_in_batch_or_build_plan() {
    for nested in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(
            USER,
            "user.request",
            json!({"intent":"Rebuild the floor","advertised_ops":["mc.fill_area","mc.clear_area"]}),
            &corr,
        )
        .unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let acted = h.actions.len();
        let steps = json!([
            {"skill":"clear_area","args_json":json!({"x":400,"x2":403,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()},
            {"skill":"fill_area","args_json":FILL}
        ]);
        let actions = if nested {
            json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}])
        } else {
            steps
        };
        decision(&mut h, &corr, actions);
        assert_eq!(
            h.actions.len(),
            acted,
            "disjoint clear (nested={nested}) must not bypass replay guard"
        );
    }
}
#[test]
fn only_overlapping_clear_receipts_reopen_a_completed_fill() {
    for (x, allowed) in [(393, true), (400, false)] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(
            USER,
            "user.request",
            json!({"intent":"Rebuild the floor","advertised_ops":["mc.fill_area","mc.clear_area"]}),
            &corr,
        )
        .unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        decision(
            &mut h,
            &corr,
            json!([{"skill":"clear_area","args_json":json!({"x":x,"x2":x+3,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()}]),
        );
        let a = h.actions.last().unwrap();
        assert_eq!(a.capability, "actor.assign_program");
        let id = a.id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}), &corr).unwrap();
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted + usize::from(allowed), "clear at x={x}");
    }
}
#[test]
fn completed_build_plan_fill_cannot_be_replayed() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    decision(
        &mut h,
        &corr,
        json!([{"skill":"build_plan","args_json":json!({"steps":[{"skill":"fill_area","args_json":FILL}]}).to_string()}]),
    );
    let a = h.actions.last().unwrap();
    assert_eq!(a.capability, "actor.assign_program");
    let id = a.id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
    let acted = acts(&h);
    plan(&mut h, &corr, FILL);
    assert_eq!(
        acts(&h),
        acted,
        "completed Actor fill is not fresh progress"
    );
}
fn age_receipts(h: &mut MemoryHost, corr: &str) {
    for x in 1..=5 {
        decision(
            h,
            corr,
            json!([{"skill":"goto","args_json":json!({"x":x,"y":81,"z":0,"r":1}).to_string()}]),
        );
        receipt(h, corr, json!({"status":"done","code":"arrived"}));
    }
}

#[test]
fn compacted_actor_geometry_keeps_completed_fills_and_overlapping_clears() {
    for clear in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
        if clear {
            plan(&mut h, &corr, FILL);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
        }
        let mut steps = vec![if clear {
            json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()})
        } else {
            json!({"skill":"fill_area","args_json":FILL})
        }];
        for x in 10..18 {
            steps.push(
                json!({"skill":"goto","args_json":json!({"x":x,"y":81,"z":0,"r":1}).to_string()}),
            );
        }
        decision(
            &mut h,
            &corr,
            json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
        );
        let a = h.actions.last().unwrap();
        assert_eq!(a.capability, "actor.assign_program");
        let id = a.id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
        age_receipts(&mut h, &corr);
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(
            acts(&h),
            acted + usize::from(clear),
            "compacted clear={clear}"
        );
    }
}
#[test]
fn duplicate_fill_steps_are_rejected_even_after_clear() {
    for clear in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(
            USER,
            "user.request",
            json!({"intent":"Build floor","advertised_ops":["mc.fill_area","mc.clear_area"]}),
            &corr,
        )
        .unwrap();
        let acted = h.actions.len();
        let mut steps = Vec::new();
        if clear {
            steps.push(json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()}));
        }
        for _ in 0..2 {
            steps.push(json!({"skill":"fill_area","args_json":FILL}));
        }
        decision(
            &mut h,
            &corr,
            json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
        );
        assert_eq!(h.actions.len(), acted);
    }
}

#[test]
fn hollow_shell_does_not_invalidate_interior_fill() {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let shell = json!({"block":"minecraft:oak_planks","x":392,"x2":397,"y":80,"y2":82,"z":8,"z2":13,"hollow":true});
        plan(&mut h, &corr, &shell.to_string());
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted, "shell does not touch interior, age={age}");
    }
}
#[test]
fn interior_mutation_does_not_reopen_hollow_shell_in_history_or_batch() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        let shell = json!({"block":"minecraft:oak_planks","x":393,"x2":396,"y":80,"y2":82,"z":9,"z2":12,"hollow":true}).to_string();
        let inner =
            json!({"block":"minecraft:oak_planks","x":394,"x2":395,"y":81,"y2":81,"z":10,"z2":11})
                .to_string();
        plan(&mut h, &corr, &shell);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([{"skill":"fill_area","args_json":inner},{"skill":"fill_area","args_json":shell}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            plan(&mut h, &corr, &inner);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            let acted = acts(&h);
            plan(&mut h, &corr, &shell);
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn placement_on_completed_floor_does_not_license_replay() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let place = json!({"skill":"place","args_json":json!({"x":393,"y":81,"z":9,"block":"minecraft:stone"}).to_string()});
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([place,{"skill":"fill_area","args_json":FILL}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            decision(&mut h, &corr, json!([place]));
            receipt(&mut h, &corr, json!({"status":"failed","code":"occupied"}));
            let acted = acts(&h);
            plan(&mut h, &corr, FILL);
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn enclosing_hut_does_not_reopen_interior_fill() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Build floor and hut","advertised_ops":["mc.fill_area","mc.blueprint","mc.goto"]}), &corr).unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let hut = json!({"skill":"blueprint","args_json":json!({"x":392,"y":80,"z":8,"size":{"x":6,"y":3,"z":6},"shape":"hut","block":"minecraft:stone"}).to_string()});
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([hut,{"skill":"fill_area","args_json":FILL}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            decision(&mut h, &corr, json!([hut]));
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            age_receipts(&mut h, &corr);
            let acted = acts(&h);
            plan(&mut h, &corr, FILL);
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn thin_hollow_and_solid_fills_are_equivalent() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        let mut hollow: serde_json::Value = serde_json::from_str(FILL).unwrap();
        hollow["hollow"] = json!(true);
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([{"skill":"fill_area","args_json":FILL},{"skill":"fill_area","args_json":hollow.to_string()}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            plan(&mut h, &corr, FILL);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            let acted = acts(&h);
            plan(&mut h, &corr, &hollow.to_string());
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn filtered_clear_must_match_completed_material() {
    for batch in [false, true] {
        for matching in [false, true] {
            let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
            h.event(USER, "user.request", json!({"intent":"Build floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
            plan(&mut h, &corr, FILL);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            let clear = json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80,"blocks":[if matching { "minecraft:oak_planks" } else { "minecraft:spruce_leaves" }]}).to_string()});
            let acted;
            if batch {
                acted = acts(&h);
                decision(
                    &mut h,
                    &corr,
                    json!([clear,{"skill":"fill_area","args_json":FILL}]),
                );
                if matching {
                    let id = h.actions.last().unwrap().id.clone();
                    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done"}}).to_string()}), &corr).unwrap();
                }
            } else {
                decision(&mut h, &corr, json!([clear]));
                let id = h.actions.last().unwrap().id.clone();
                h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
                age_receipts(&mut h, &corr);
                acted = acts(&h);
                plan(&mut h, &corr, FILL);
            }
            assert_eq!(
                acts(&h) > acted,
                matching,
                "batch={batch}, matching={matching}"
            );
        }
    }
}
#[test]
fn same_material_subset_does_not_reopen_completed_fill() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let subset =
            json!({"block":"minecraft:oak_planks","x":393,"x2":393,"y":81,"y2":81,"z":9,"z2":9})
                .to_string();
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([{"skill":"fill_area","args_json":subset},{"skill":"fill_area","args_json":FILL}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            plan(&mut h, &corr, &subset);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            let acted = acts(&h);
            plan(&mut h, &corr, FILL);
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn different_material_overlay_cannot_reopen_occupied_floor() {
    for batch in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let overlay = FILL.replace("oak_planks", "stone");
        if batch {
            let acted = acts(&h);
            decision(
                &mut h,
                &corr,
                json!([{"skill":"fill_area","args_json":overlay},{"skill":"fill_area","args_json":FILL}]),
            );
            assert_eq!(acts(&h), acted);
        } else {
            plan(&mut h, &corr, &overlay);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[{"code":"occupied"}]}}),
            );
            let acted = acts(&h);
            plan(&mut h, &corr, FILL);
            assert_eq!(acts(&h), acted);
        }
    }
}
#[test]
fn overlapping_clear_lookahead_stages_refill_until_receipt() {
    for status in ["done", "failed"] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Build floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        decision(
            &mut h,
            &corr,
            json!([{"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()}]),
        );
        let clear_id = h.actions.last().unwrap().id.clone();
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted, "refill waits for clear");
        h.event(BODY, "body.receipt", json!({"action_id":clear_id,"outcome_json":json!({"source":"actor","result":{"status":status}}).to_string()}), &corr).unwrap();
        if status == "failed" {
            // Failure handling discards the staged queue and replans.
            plan(&mut h, &corr, FILL);
        }
        assert!(
            acts(&h) > acted,
            "possibly partial removal licenses repair, status={status}"
        );
    }
}
#[test]
fn staged_fill_is_rechecked_after_live_clear_then_fill_program() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
    plan(&mut h, &corr, FILL);
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","evidence":{"skipped":[]}}),
    );
    let clear = json!({"skill":"clear_area","args_json":json!({"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}).to_string()});
    let fill = json!({"skill":"fill_area","args_json":FILL});
    decision(
        &mut h,
        &corr,
        json!([{"skill":"build_plan","args_json":json!({"steps":[clear,fill]}).to_string()}]),
    );
    let id = h.actions.last().unwrap().id.clone();
    let acted = acts(&h);
    plan(&mut h, &corr, FILL);
    assert_eq!(acts(&h), acted, "lookahead must remain staged");
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
    assert_eq!(
        acts(&h),
        acted,
        "completed program must fence the staged replay"
    );
}
#[test]
fn parcel_lookahead_rechecks_every_fill_after_live_program() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    h.event(USER, "user.request", json!({"intent":"Rebuild floors","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"],"parcel_workers":true}), &corr).unwrap();
    let a: serde_json::Value = serde_json::from_str(FILL).unwrap();
    let mut b = a.clone();
    b["x"] = json!(403);
    b["x2"] = json!(406);
    plan(&mut h, &corr, &b.to_string());
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","evidence":{"skipped":[]}}),
    );
    let mut ca = a.clone();
    ca.as_object_mut().unwrap().remove("block");
    ca["floor_y"] = json!(80);
    let mut cb = b.clone();
    cb.as_object_mut().unwrap().remove("block");
    cb["floor_y"] = json!(80);
    decision(
        &mut h,
        &corr,
        json!([{"skill":"build_plan","args_json":json!({"steps":[
        {"skill":"clear_area","args_json":ca.to_string()},
        {"skill":"clear_area","args_json":cb.to_string()},
        {"skill":"fill_area","args_json":b.to_string()}
    ]}).to_string()}]),
    );
    assert_eq!(h.actions.last().unwrap().capability, "actor.assign_program");
    let id = h.actions.last().unwrap().id.clone();
    let acted = acts(&h);
    h.event(
        USER,
        "user.steer",
        json!({"text":"Also finish both floors"}),
        &corr,
    )
    .unwrap();
    decision(
        &mut h,
        &corr,
        json!([{"skill":"fill_area","args_json":FILL},{"skill":"fill_area","args_json":b.to_string()}]),
    );
    assert_eq!(acts(&h), acted);
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
    assert_eq!(
        acts(&h),
        acted,
        "a completed second parcel must fence the stale plan"
    );
}
#[test]
fn completed_secondary_parcel_cannot_be_replayed() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    h.event(USER, "user.request", json!({"intent":"Build two fresh upper stories", "advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"], "parcel_workers":true}), &corr).unwrap();
    let mut b: Value = serde_json::from_str(FILL).unwrap();
    b["x"] = json!(403);
    b["x2"] = json!(406);
    decision(
        &mut h,
        &corr,
        json!([{"skill":"fill_area","args_json":FILL},{"skill":"fill_area","args_json":b.to_string()}]),
    );
    let id = h.actions.last().unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"coordinator","result":{"status":"done","evidence":{"skipped":[]}}}).to_string()}), &corr).unwrap();
    let acted = acts(&h);
    plan(&mut h, &corr, &b.to_string());
    assert_eq!(
        acts(&h),
        acted,
        "secondary parcel completion must survive into history"
    );
}
#[test]
fn completed_actor_prefix_remains_confirmed_after_later_failure() {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        start(&mut h, &corr);
        decision(
            &mut h,
            &corr,
            json!([
                {"skill":"fill_area","args_json":FILL},
                {"skill":"goto","args_json":"{\"x\":392,\"y\":81,\"z\":11,\"r\":1}"}
            ]),
        );
        let id = h.actions.last().unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"timed_out","evidence":{"completed_steps":1,"failed_step":1}}}).to_string()}), &corr).unwrap();
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted, "completed prefix replayed, age={age}");
    }
}

#[test]
fn zero_cell_clear_cannot_reopen_a_completed_floor() {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        decision(
            &mut h,
            &corr,
            json!([{"skill":"clear_area","args_json":"{\"x\":393,\"x2\":396,\"y\":81,\"y2\":81,\"z\":9,\"z2\":12,\"floor_y\":80}"}]),
        );
        assert_eq!(h.actions.last().unwrap().capability, "actor.assign_program");
        let id = h.actions.last().unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"needs_help","evidence":{"completed_cells":0,"completed_steps":0,"skipped":[{"code":"out_of_reach"}]}}}).to_string()}), &corr).unwrap();
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(acts(&h), acted, "zero-cell clear reopened fill, age={age}");
    }
}

#[test]
fn undispatched_actor_steps_cannot_reopen_a_completed_fill() {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto","mc.place"]}), &corr).unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let steps = json!([
            {"skill":"place","args_json":"{\"block\":\"minecraft:stone\",\"x\":500,\"y\":80,\"z\":500}"},
            {"skill":"goto","args_json":"{\"x\":392,\"y\":81,\"z\":11,\"r\":1}"},
            {"skill":"clear_area","args_json":"{\"x\":393,\"x2\":396,\"y\":81,\"y2\":81,\"z\":9,\"z2\":12,\"floor_y\":80}"}
        ]);
        decision(
            &mut h,
            &corr,
            json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
        );
        assert_eq!(h.actions.last().unwrap().capability, "actor.assign_program");
        let id = h.actions.last().unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"timed_out","evidence":{"completed_steps":1,"failed_step":1,"completed_cells":1}}}).to_string()}), &corr).unwrap();
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(
            acts(&h),
            acted,
            "undispatched clear reopened fill, age={age}"
        );
    }
}

/// The Actor counts dispatched parcels in `completed_steps`; a sliced fill makes that
/// larger than the plan-step index, so a later clear must not be treated as executed.
#[test]
fn sliced_parcels_do_not_make_undispatched_plan_steps_look_executed() {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto"]}), &corr).unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        let steps = json!([
            {"skill":"fill_area","args_json":r#"{"block":"minecraft:stone","x":0,"x2":19,"y":81,"y2":81,"z":0,"z2":19}"#},
            {"skill":"clear_area","args_json":r#"{"x":393,"x2":396,"y":81,"y2":81,"z":9,"z2":12,"floor_y":80}"#}
        ]);
        decision(
            &mut h,
            &corr,
            json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
        );
        assert_eq!(h.actions.last().unwrap().capability, "actor.assign_program");
        let id = h.actions.last().unwrap().id.clone();
        // Three parcels of the first plan step finished; the fourth failed. No plan step completed.
        let ev = json!({"completed_steps":3,"completed_plan_steps":0,"failed_step":3,"completed_cells":288});
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"timed_out","evidence":ev}}).to_string()}), &corr).unwrap();
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(
            acts(&h),
            acted,
            "undispatched clear reopened fill via parcel count, age={age}"
        );
    }
}

/// An unrelated placement counts toward `completed_cells`, but only cells actually
/// removed by clears can reopen a completed fill; a clear that removed nothing
/// (zero-cell, or a sliced clear whose failure precedes any removal) must not.
#[test]
fn unrelated_actor_changes_and_failed_sliced_clear_do_not_reopen_floor() {
    for age in [false, true] {
        for removed in [Some(0), None] {
            let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
            h.event(USER, "user.request", json!({"intent":"Rebuild floor","advertised_ops":["mc.fill_area","mc.clear_area","mc.goto","mc.place"]}), &corr).unwrap();
            plan(&mut h, &corr, FILL);
            receipt(
                &mut h,
                &corr,
                json!({"status":"done","evidence":{"skipped":[]}}),
            );
            let steps = json!([
                {"skill":"place","args_json":"{\"block\":\"minecraft:stone\",\"x\":500,\"y\":80,\"z\":500}"},
                {"skill":"clear_area","args_json":"{\"x\":393,\"x2\":396,\"y\":81,\"y2\":81,\"z\":9,\"z2\":12,\"floor_y\":80}"}
            ]);
            decision(
                &mut h,
                &corr,
                json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
            );
            assert_eq!(h.actions.last().unwrap().capability, "actor.assign_program");
            let id = h.actions.last().unwrap().id.clone();
            let mut ev = json!({"completed_steps":1,"failed_step":1,"completed_cells":1});
            if let Some(n) = removed {
                ev["removed_cells"] = json!(n);
            }
            h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"timed_out","evidence":ev}}).to_string()}), &corr).unwrap();
            if age {
                age_receipts(&mut h, &corr);
            }
            let acted = acts(&h);
            plan(&mut h, &corr, FILL);
            if removed.is_some() {
                assert_eq!(acts(&h), acted, "untouched floor reopened, age={age}");
            } else {
                // Legacy receipts without removal evidence stay conservative: replay allowed.
                assert_eq!(
                    acts(&h),
                    acted + 1,
                    "unknown removal must stay retryable, age={age}"
                );
            }
        }
    }
}

fn check_floor_retry(steps: Value, result: Value, retry: bool) {
    for age in [false, true] {
        let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
        h.event(
            USER,
            "user.request",
            json!({"intent":"Rebuild floor",
            "advertised_ops":["mc.fill_area","mc.dig","mc.clear_area","mc.goto"]}),
            &corr,
        )
        .unwrap();
        plan(&mut h, &corr, FILL);
        receipt(
            &mut h,
            &corr,
            json!({"status":"done","evidence":{"skipped":[]}}),
        );
        if steps.is_array() {
            decision(
                &mut h,
                &corr,
                json!([{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}]),
            );
            let action = h.actions.last().unwrap();
            assert_eq!(action.capability, "actor.assign_program");
            let outcome = json!({"source":"actor","result":result});
            h.event(
                BODY,
                "body.receipt",
                json!({"action_id":action.id,"outcome_json":outcome.to_string()}),
                &corr,
            )
            .unwrap();
        } else {
            decision(&mut h, &corr, json!([steps]));
            assert_eq!(acts(&h), 2);
            receipt(&mut h, &corr, result.clone());
        }
        if age {
            age_receipts(&mut h, &corr);
        }
        let acted = acts(&h);
        plan(&mut h, &corr, FILL);
        assert_eq!(
            acts(&h),
            acted + usize::from(retry),
            "age={age}, result={result}"
        );
    }
}

#[test]
fn successful_actor_dig_reopens_floor_even_with_legacy_zero_total() {
    let args = json!({"x":393,"y":81,"z":9});
    let steps = json!([{"skill":"dig","args_json":args.to_string()}]);
    check_floor_retry(
        steps.clone(),
        json!({"status":"done","evidence":{"completed_plan_steps":1,
        "removed_cells":1,"removals":[{"step":0,"op":"mc.dig","args":args,"removed_cells":1}]}}),
        true,
    );
    check_floor_retry(
        steps,
        json!({"status":"done","evidence":{"removed_cells":0}}),
        true,
    );
}

fn clear_strip(x: i32, x2: i32) -> Value {
    json!({"x":x,"x2":x2,"y":81,"y2":81,"z":9,"z2":9,"floor_y":80})
}

#[test]
fn unrelated_removal_cannot_turn_zero_cell_clear_into_floor_removal() {
    let other = clear_strip(100, 101);
    let floor = clear_strip(393, 396);
    let steps = json!([{"skill":"clear_area","args_json":other.to_string()},
                       {"skill":"clear_area","args_json":floor.to_string()}]);
    check_floor_retry(
        steps,
        json!({"status":"timed_out","evidence":{"completed_steps":1,
        "completed_plan_steps":1,"removed_cells":1,"removals":[
            {"step":0,"op":"mc.clear_area","args":other,"removed_cells":1},
            {"step":1,"op":"mc.clear_area","args":floor,"removed_cells":0}]}}),
        false,
    );
}

#[test]
fn sliced_clear_stops_before_floor() {
    let steps = json!([{"skill":"clear_area","args_json":clear_strip(200,396).to_string()}]);
    check_floor_retry(
        steps,
        json!({"status":"timed_out","evidence":{"completed_steps":1,
        "completed_plan_steps":0,"removed_cells":1,"removals":[
            {"step":0,"op":"mc.clear_area","args":clear_strip(200,295),"removed_cells":1},
            {"step":0,"op":"mc.clear_area","args":clear_strip(296,391),"removed_cells":0}]}}),
        false,
    );
}

#[test]
fn rejected_direct_dig_preserves_floor() {
    for code in ["target_changed", "occupied"] {
        check_floor_retry(
            json!({"skill":"dig","args_json":json!({"x":393,"y":81,"z":9,
            "expectedBlock":"minecraft:stone"}).to_string()}),
            json!({"status":"rejected","code":code}),
            false,
        );
    }
}

#[test]
fn evicted_removals_keep_overlapping_clear_retryable() {
    let steps = json!([{"skill":"clear_area","args_json":clear_strip(393,396).to_string()}]);
    check_floor_retry(
        steps,
        json!({"status":"timed_out","evidence":{"completed_steps":0,
        "completed_plan_steps":0,"removed_cells":0,"removals":null}}),
        true,
    );
}

const WALL: &str =
    r#"{"block":"minecraft:spruce_planks","x":390,"x2":397,"y":83,"y2":84,"z":7,"z2":7}"#;

// #1219: a fill that finished `done` but skipped occupied cells was replayed verbatim forever
// (area_filled each time), so the second story and its stairs were never built.
#[test]
fn fill_with_occupied_skips_is_not_replayed_verbatim() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    plan(&mut h, &corr, WALL);
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","code":"area_filled","evidence":{"skipped":[
        {"x":393,"y":83,"z":7,"code":"occupied"},{"x":394,"y":83,"z":7,"code":"already_placed"}]}}),
    );
    let (acted, asked) = (acts(&h), h.models.len());
    plan(&mut h, &corr, WALL);
    assert_eq!(
        acts(&h),
        acted,
        "identical no-progress fill must not be dispatched again"
    );
    assert_eq!(
        h.models.len(),
        asked + 1,
        "planner must be re-asked with feedback"
    );
    // The next story at a higher y is still accepted.
    plan(
        &mut h,
        &corr,
        &WALL.replace("\"y\":83,\"y2\":84", "\"y\":86,\"y2\":87"),
    );
    assert_eq!(acts(&h), acted + 1);
}

// Transient skips (e.g. out of reach) stay retryable.
#[test]
fn fill_with_transient_skips_may_be_retried() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    plan(&mut h, &corr, WALL);
    receipt(
        &mut h,
        &corr,
        json!({"status":"done","code":"area_filled","evidence":{"skipped":[
        {"x":393,"y":83,"z":7,"code":"out_of_reach"}]}}),
    );
    let acted = acts(&h);
    plan(&mut h, &corr, WALL);
    assert_eq!(acts(&h), acted + 1);
}

// #1237: out_of_reach is transient (one retry), but an identical retry that is again `done` with the
// same unconfirmed cells made no progress; replaying it a third time looped until the observation
// deadline ("Observation timed out; action not retried").
#[test]
fn repeated_fill_with_unchanged_transient_skips_stops_after_one_retry() {
    let (mut h, corr) = (MemoryHost::default(), "1".repeat(32));
    start(&mut h, &corr);
    let skipped = json!({"status":"done","code":"area_filled","evidence":{"skipped":[{"x":393,"y":83,"z":7,"code":"out_of_reach"}]}});
    plan(&mut h, &corr, WALL);
    receipt(&mut h, &corr, skipped.clone());
    let first = acts(&h);
    plan(&mut h, &corr, WALL);
    assert_eq!(acts(&h), first + 1, "first transient skip stays retryable");
    receipt(&mut h, &corr, skipped);
    let (acted, asked) = (acts(&h), h.models.len());
    plan(&mut h, &corr, WALL);
    assert_eq!(
        acts(&h),
        acted,
        "second identical no-progress fill must not be dispatched again"
    );
    assert_eq!(
        h.models.len(),
        asked + 1,
        "planner must be re-asked with feedback"
    );
    plan(
        &mut h,
        &corr,
        &WALL.replace("\"y\":83,\"y2\":84", "\"y\":86,\"y2\":87"),
    );
    assert_eq!(
        acts(&h),
        acted + 1,
        "a fresh higher story is still accepted"
    );
}
