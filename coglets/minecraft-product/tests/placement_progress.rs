mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const CORR: &str = "11111111111111111111111111111111";
fn plan(h: &mut MemoryHost, skill: &str, args: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":json!({"action":{"skill":skill,"args_json":args.to_string()}}).to_string()}), CORR).unwrap();
}
fn receipt(h: &mut MemoryHost, changed: Value) {
    let id = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "minecraft.act")
        .unwrap()
        .id
        .clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done","code":"placed","evidence":{"changed":changed}}}).to_string()}), CORR).unwrap();
}
fn prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
fn start() -> MemoryHost {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"OK but now there is no door","advertised_ops":["mc.place","mc.query"]}),
        CORR,
    )
    .unwrap();
    h
}
fn door() -> Value {
    json!({"block":"minecraft:spruce_door","x":0,"y":89,"z":-33,"state":"half=lower"})
}
#[test]
fn interleaved_queries_do_not_reset_noop_diagnostic_or_round_budget() {
    let mut h = start();
    let p = prompt(&h).to_string();
    assert!(p.contains("half=lower automatically places both halves"));
    assert!(p.contains("Never emit a second mc.place for half=upper"));
    for i in 0..8 {
        if i % 2 == 0 {
            plan(&mut h, "place", door());
        } else {
            plan(
                &mut h,
                "query",
                json!({"what":"voxel_projection","min":{"x":0,"y":89,"z":-33},"max":{"x":0,"y":90,"z":-33}}),
            );
        }
        receipt(&mut h, json!([]));
        if i == 2 {
            assert!(
                prompt(&h)["plan_validation_errors"]
                    .to_string()
                    .contains("noop_placement")
            );
        }
    }
    assert_eq!(
        h.models.len(),
        8,
        "no ninth slow planner call without progress"
    );
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        8
    );
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("bounded"))
    );
}
#[test]
fn changed_placement_resets_nonprogress_budget() {
    let mut h = start();
    for i in 0..12 {
        let mut args = door();
        args["x"] = json!(i);
        plan(&mut h, "place", args);
        receipt(
            &mut h,
            if i == 6 {
                json!([{"x":6,"y":89,"z":-33,"block":"minecraft:spruce_door"}])
            } else {
                json!([])
            },
        );
    }
    assert_eq!(h.models.len(), 13);
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("bounded"))
    );
}
#[test]
fn eighth_round_actor_waits_for_progress_before_lookahead() {
    for changed in [false, true] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"build a wall", "play_profile":"creative-sandbox", "advertised_ops":["mc.place","mc.query","mc.clear_area"]}), CORR).unwrap();
        for _ in 0..7 {
            plan(&mut h, "place", door());
            receipt(&mut h, json!([]));
        }
        assert_eq!(h.models.len(), 8);
        plan(
            &mut h,
            "clear_area",
            json!({"x":0,"y":89,"z":-33,"x2":1,"y2":90,"z2":-32,"floor_y":88}),
        );
        let flight = h
            .actions
            .iter()
            .rev()
            .find(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        assert_eq!(
            h.models.len(),
            8,
            "do not launch ninth lookahead before actor progress"
        );
        let evidence = if changed {
            json!({"completed_cells":1})
        } else {
            json!({"changed":[],"completed":0})
        };
        h.event(BODY, "body.receipt", json!({"action_id":flight,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":evidence}}).to_string()}), CORR).unwrap();
        let bounded = h.actions.iter().any(|a| {
            a.capability == "product.report" && a.args["status"].as_text() == Some("bounded")
        });
        assert_eq!(bounded, !changed);
        assert_eq!(h.models.len(), if changed { 9 } else { 8 });
    }
}

#[test]
fn placement_only_build_plan_with_zero_removed_cells_resets_round_budget() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"build a wall", "play_profile":"creative-sandbox", "advertised_ops":["mc.place","mc.fill_area","mc.query"]}),
        CORR,
    )
    .unwrap();
    for _ in 0..7 {
        plan(&mut h, "place", door());
        receipt(&mut h, json!([]));
    }
    assert_eq!(h.models.len(), 8);
    plan(
        &mut h,
        "build_plan",
        json!({"steps":[{"skill":"place","args_json":door()}]}),
    );
    let flight = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        BODY,
        "body.receipt",
        json!({
            "action_id": flight,
            "outcome_json": json!({
                "source": "actor",
                "result": {
                    "status": "done",
                    "code": "build_plan_completed",
                    "evidence": {
                        "changed": [{"pos": {"x": 0, "y": 89, "z": -33}, "to": "minecraft:spruce_door"}],
                        "completed_cells": 2,
                        "completed_steps": 1,
                        "removed_cells": 0
                    }
                }
            })
            .to_string()
        }),
        CORR,
    )
    .unwrap();
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("bounded"))
    );
    assert_eq!(h.models.len(), 9);
}

#[test]
fn clear_only_build_plan_with_empty_changed_and_positive_removed_cells_resets_budget() {
    let mut h = MemoryHost::default();
    h.event(
        USER,
        "user.request",
        json!({"intent":"clear the yard", "play_profile":"creative-sandbox", "advertised_ops":["mc.place","mc.clear_area","mc.query"]}),
        CORR,
    )
    .unwrap();
    for _ in 0..7 {
        plan(&mut h, "place", door());
        receipt(&mut h, json!([]));
    }
    assert_eq!(h.models.len(), 8);
    plan(
        &mut h,
        "clear_area",
        json!({"x":0,"y":89,"z":-33,"x2":4,"y2":92,"z2":-29,"floor_y":88}),
    );
    let flight = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(
        BODY,
        "body.receipt",
        json!({
            "action_id": flight,
            "outcome_json": json!({
                "source": "actor",
                "result": {
                    "status": "done",
                    "code": "build_plan_completed",
                    "evidence": {
                        "changed": [],
                        "completed_cells": 50,
                        "completed_steps": 2,
                        "removed_cells": 50
                    }
                }
            })
            .to_string()
        }),
        CORR,
    )
    .unwrap();
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "product.report"
                && a.args["status"].as_text() == Some("bounded"))
    );
    assert_eq!(h.models.len(), 9);
}
