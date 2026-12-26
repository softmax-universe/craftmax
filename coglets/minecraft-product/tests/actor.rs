//! Offline Brain/Actor protocol tests; not live-model or Paper proof.
use craftmax_minecraft_product::{BODY, PLANNER, Step, USER, skill};
use serde_json::{Value, json};
mod common;
use common::MemoryHost;

#[test]
fn clear_needs_help_returns_receipt_to_planner_for_explicit_completion() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Clear the whole site","advertised_ops":["mc.clear_area"]}),
        &corr,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    let params = json!({"x":0,"y":1,"z":0,"x2":31,"y2":4,"z2":31,"floor_y":0});
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"construction_required":false,"disposition":"needs_help","reply":null,"action":{"skill":"clear_area","args_json":params.to_string()}}).to_string()}),&corr).unwrap();
    let a = h
        .actions
        .iter()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap();
    let wire: Value = serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(wire, json!({"program":"clear_area","params":params}));
    let id = a.id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"done","completed":1024}}).to_string()}),&corr).unwrap();
    assert_eq!(
        h.models.len(),
        2,
        "actor completion must return to the planner"
    );
    assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"].is_object());
    assert!(state["settled"].is_null());
    assert!(!h.actions.iter().any(|a| a.capability == "face.say"));
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        prompt.to_string().contains("completed"),
        "receipt is returned to the planner"
    );
    let req = h.models.last().unwrap().id.clone();
    h.event(PLANNER,"model.result",json!({"request_id":req,"decision_json":json!({"reply":"Done.","action":null,"disposition":"done","construction_required":false,"completion_requirements":[]}).to_string()}),&corr).unwrap();
    let report = h
        .actions
        .iter()
        .rev()
        .find(|a| a.capability == "product.report")
        .unwrap();
    assert_eq!(report.args["status"].as_text(), Some("answered"));
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "face.say" && a.args["text"].as_text() == Some("Done."))
    );
}

#[test]
fn build_plan_validates_every_primitive_and_preserves_order() {
    let steps:Vec<_>=(0..20).map(|x|json!({"skill":"place","args_json":json!({"x":x,"y":1,"z":0,"block":"minecraft:stone"}).to_string()})).collect();
    let (op, args) = skill(&Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":steps}).to_string(),
    })
    .unwrap();
    assert_eq!(op, "actor.assign_program");
    assert_eq!(args["params"]["steps"].as_array().unwrap().len(), 20);
    assert_eq!(args["params"]["steps"][19]["args"]["x"], 19);
    assert!(
        skill(&Step {
            skill: "build_plan".into(),
            args_json: json!({"steps":[{"skill":"stop","args_json":"{}"}]}).to_string()
        })
        .is_err()
    );
}

#[test]
fn actor_refusal_returns_to_brain_instead_of_claiming_done() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Follow me","advertised_ops":["mc.follow"]}),
        &corr,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    h.plan(
        &req,
        json!({"skill":"follow_owner","args_json":"{\"dist\":2}"}),
    );
    let id = h
        .actions
        .iter()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{"status":"needs_help","code":"refused"}}).to_string()}),&corr).unwrap();
    assert_eq!(h.models.len(), 2);
}
#[test]
fn clear_area_blocks_reject_duplicates_without_hashset() {
    let args = |blocks| {
        json!({"x":0,"y":1,"z":0,"x2":1,"y2":1,"z2":1,"floor_y":0,"blocks":blocks}).to_string()
    };
    let step = |blocks| Step {
        skill: "clear_area".into(),
        args_json: args(blocks),
    };
    assert!(skill(&step(json!(["minecraft:dirt", "minecraft:stone"]))).is_ok());
    assert!(skill(&step(json!(["minecraft:dirt", "minecraft:dirt"]))).is_err());
    let src = include_str!("../src/actor.rs");
    assert!(
        !src.contains("std::collections::HashSet"),
        "HashSet pulls WASI random_get into the product guest"
    );
}
#[test]
fn clear_area_include_crafted_must_be_boolean() {
    let step = |v: Value| Step {
        skill: "clear_area".into(),
        args_json: json!({"x":0,"y":1,"z":0,"x2":1,"y2":1,"z2":1,"floor_y":0,"include_crafted":v})
            .to_string(),
    };
    assert!(skill(&step(json!(true))).is_ok());
    assert!(skill(&step(json!(false))).is_ok());
    assert!(skill(&step(json!("yes"))).is_err());
}
#[test]
fn messy_voice_actor_contract_routes_one_assignment() {
    for (intent, name, args) in [
        (
            "pip clear 50 x 50 area, make a flat spot",
            "level_area",
            json!({"x":0,"y":60,"z":0,"x2":49,"y2":80,"z2":49,"floor_y":64}),
        ),
        (
            "clear a 20x20 area",
            "clear_area",
            json!({"x":0,"y":65,"z":0,"x2":19,"y2":80,"z2":19,"floor_y":64}),
        ),
        ("follow me", "follow_owner", json!({"dist":2})),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":intent,"advertised_ops":["mc.clear_area","mc.fill_area","mc.follow"]}),
            &corr,
        )
        .unwrap();
        let prompt: Value =
            serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        assert_eq!(prompt["active_request"], intent);
        assert!(
            prompt["instruction"]
                .as_str()
                .unwrap()
                .contains("never 10-strip")
        );
        let catalog = prompt["catalog"]["skills"].as_array().unwrap();
        assert!(
            catalog
                .iter()
                .any(|s| s["id"] == name && s["op"] == "actor.assign_program")
        );
        // Authored model decision tests the live prompt/schema dispatch contract;
        // it is not evidence that a live model selected the correct program.
        let req = h.models[0].id.clone();
        h.plan(&req, json!({"skill":name,"args_json":args.to_string()}));
        let a = h
            .actions
            .iter()
            .find(|a| a.capability == "actor.assign_program")
            .unwrap();
        let wire: Value = serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
        assert_eq!(wire["program"], name);
        assert_eq!(wire["params"], args);
        assert_eq!(h.models.len(), 1);
        assert!(!h.actions.iter().any(|a| a.capability == "minecraft.act"));
    }
}
#[test]
fn level_area_requires_both_primitives_and_valid_fill_bounds() {
    let args = json!({"x":0,"y":60,"z":0,"x2":19,"y2":80,"z2":19,"floor_y":64});
    for extra in [
        json!({"floor_y":90}),
        json!({"y":-2048}),
        json!({"fill_block":"minecraft:water"}),
        json!({"blocks":["minecraft:stone"]}),
        json!({"x2":30000000}),
    ] {
        let mut invalid = args.clone();
        invalid
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        assert!(
            skill(&Step {
                skill: "level_area".into(),
                args_json: invalid.to_string()
            })
            .is_err()
        );
    }
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"level this pad","advertised_ops":["mc.clear_area"]}),
        &corr,
    )
    .unwrap();
    let prompt: Value =
        serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        !prompt["catalog"]["skills"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s["id"] == "level_area")
    );
    let req = h.models[0].id.clone();
    h.plan(
        &req,
        json!({"skill":"level_area","args_json":args.to_string()}),
    );
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "actor.assign_program")
    );
}
#[test]
fn level_admission_counts_drain_and_fill_before_effects() {
    let step = |z2| Step {
        skill: "level_area".into(),
        args_json: json!({"x":0,"y":1,"z":0,"x2":0,"y2":2,"z2":z2,"floor_y":2}).to_string(),
    };
    assert!(skill(&step(50000)).is_err());
    assert!(skill(&step(25000)).is_err());
    assert!(skill(&step(24999)).is_ok());
    let mixed = |y2| Step {
        skill: "level_area".into(),
        args_json: json!({"x":1,"y":y2,"z":9999,"x2":0,"y2":1,"z2":0,"floor_y":2}).to_string(),
    };
    assert!(skill(&mixed(6)).is_ok());
    assert!(skill(&mixed(7)).is_err());
}
#[test]
fn blueprint_dispatch_uses_actor_build_program() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"build a pillar","advertised_ops":["mc.blueprint"]}),
        &corr,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    let args = json!({"x":0,"y":65,"z":0,"shape":"pillar","block":"minecraft:stone","size":{"x":1,"y":3,"z":1}});
    h.plan(
        &req,
        json!({"skill":"blueprint","args_json":args.to_string()}),
    );
    let a = h
        .actions
        .iter()
        .find(|a| a.capability == "actor.assign_program")
        .unwrap();
    let wire: Value = serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
    assert_eq!(
        wire,
        json!({"program":"build_plan","params":{"steps":[{"op":"mc.blueprint","args":args}]}})
    );
}
#[test]
fn build_plan_admits_clear_area_and_large_fill_area_with_advertised_ops_gating() {
    let clear = json!({"x":-4,"y":65,"z":10,"x2":12,"y2":76,"z2":22,"floor_y":64});
    let slab =
        json!({"x":-3,"y":65,"z":11,"x2":11,"y2":65,"z2":21,"block":"minecraft:stone_bricks"});
    let steps = json!([
        {"skill":"clear_area","args_json":clear.to_string()},
        {"skill":"fill_area","args_json":slab.to_string()}
    ]);
    let (op, wire) = skill(&Step {
        skill: "build_plan".into(),
        args_json: json!({"steps":steps}).to_string(),
    })
    .unwrap();
    assert_eq!(op, "actor.assign_program");
    assert_eq!(
        wire,
        json!({"program":"build_plan","params":{"steps":[
            {"op":"mc.clear_area","args":clear},
            {"op":"mc.fill_area","args":slab}
        ]}})
    );

    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a farmhouse","advertised_ops":["mc.fill_area","mc.place"]}),
        &corr,
    )
    .unwrap();
    let req = h.models[0].id.clone();
    h.plan(
        &req,
        json!({"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}),
    );
    assert!(
        !h.actions
            .iter()
            .any(|a| a.capability == "actor.assign_program")
    );
    let prompt_err: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        prompt_err["plan_validation_errors"]
            .to_string()
            .contains("unadvertised")
    );

    // A 4097..=8192-byte build_plan surfaces the real schema error rather than a false byte-limit error.
    let invalid_steps: Vec<Value> = (0..64).map(|i| json!({"skill":"place","args_json":json!({"x":i,"y":65,"z":0,"block":"minecraft:stone"}).to_string()}))
        .chain(std::iter::once(json!({"skill":"stop","args_json":"{}"})))
        .collect();
    let invalid_payload = json!({"steps":invalid_steps}).to_string();
    assert!(invalid_payload.len() > 4096 && invalid_payload.len() <= 8192);
    let mut h2 = MemoryHost::default();
    h2.event(
        USER,
        "user.request",
        json!({"intent":"Build","advertised_ops":["mc.place","mc.stop"]}),
        &corr,
    )
    .unwrap();
    let req2 = h2.models[0].id.clone();
    h2.plan(
        &req2,
        json!({"skill":"build_plan","args_json":invalid_payload}),
    );
    let prompt_err2: Value =
        serde_json::from_str(h2.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = prompt_err2["plan_validation_errors"][0]["reason"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(!reason.contains("exceeds byte limit"), "{reason}");
}

#[test]
fn build_plan_preserves_part_identity_outside_adapter_arguments() {
    let compile = |part: &str| {
        let steps: Vec<_> = (0..2)
            .map(|x| {
                json!({"part_id":part,"skill":"place",
            "args_json":json!({"x":x,"y":1,"z":0,"block":"minecraft:stone"}).to_string()})
            })
            .collect();
        skill(&Step {
            skill: "build_plan".into(),
            args_json: json!({"steps":steps}).to_string(),
        })
    };
    let (_, args) = compile("Roof").unwrap();
    for step in args["params"]["steps"].as_array().unwrap() {
        assert_eq!(step["part_id"], "Roof");
        assert!(step["args"].get("part_id").is_none());
    }
    assert!(compile(" ").is_err());
    assert!(compile(&"x".repeat(65)).is_err());
}
#[test]
fn nested_step_objects_and_dig_are_supported_but_actions_inside_action_remain_strict() {
    let args = json!({"steps":[{"skill":"dig","args_json":{"x":0,"y":1,"z":0}},
        {"skill":"place","args_json":"{\"x\":0,\"y\":1,\"z\":0,\"block\":\"minecraft:stone\"}"}]});
    let (_, wire) = skill(&Step {
        skill: "build_plan".into(),
        args_json: args.to_string(),
    })
    .unwrap();
    assert_eq!(wire["params"]["steps"][0]["op"], "mc.dig");
    let clear = json!({"x":0,"y":1,"z":0,"x2":1,"y2":2,"z2":1,"floor_y":2});
    assert!(
        skill(&Step {
            skill: "clear_area".into(),
            args_json: clear.to_string()
        })
        .is_err()
    );
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.request();
    for action in [json!({"actions":[]})] {
        let id = h.models.last().unwrap().id.clone();
        h.event(
            PLANNER,
            "model.result",
            json!({"request_id":id,"decision_json":json!({"action":action}).to_string()}),
            &corr,
        )
        .unwrap();
        let p: Value =
            serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap())
                .unwrap();
        assert!(
            p["plan_validation_errors"]
                .to_string()
                .contains("Decision root")
        );
    }
}
#[test]
fn clear_only_build_plan_and_empty_clear_return_to_planner() {
    for (program, evidence) in [
        ("clear_area", json!({"completed_cells":0})),
        ("build_plan", json!({"completed_cells":4})),
    ] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(
            USER,
            "user.request",
            json!({"intent":"clear this","advertised_ops":["mc.clear_area","mc.dig"]}),
            &corr,
        )
        .unwrap();
        let clear = json!({"x":0,"y":1,"z":0,"x2":1,"y2":2,"z2":1,"floor_y":0});
        let args = if program == "build_plan" {
            json!({"steps":[{"skill":"clear_area","args_json":clear}]})
        } else {
            clear
        };
        let id = h.models[0].id.clone();
        h.event(PLANNER,"model.result",json!({"request_id":id,"decision_json":json!({"construction_required":false,"action":{"skill":program,"args_json":args.to_string()}}).to_string()}),&corr).unwrap();
        let a = h
            .actions
            .iter()
            .find(|a| a.capability == "actor.assign_program")
            .unwrap()
            .id
            .clone();
        h.event(BODY,"body.receipt",json!({"action_id":a,"outcome_json":json!({"source":"actor","result":{"status":"done","evidence":evidence}}).to_string()}),&corr).unwrap();
        assert_eq!(h.models.len(), 2);
    }
}
#[test]
fn deterministic_floor_guards_and_refusal_reason() {
    for nested in [false, true] {
        let mut h = MemoryHost::default();
        let corr = "1".repeat(32);
        h.event(USER,"user.request",json!({"intent":"clear this tree","advertised_ops":["mc.clear_area","mc.query"],"owner_snapshot_json":json!({"looking_at":{"x":0,"y":1,"z":0,"block":"minecraft:oak_log"}}).to_string()}),&corr).unwrap();
        let clear = json!({"x":0,"y":1,"z":0,"x2":1,"y2":5,"z2":1,"floor_y":1});
        let action = if nested {
            json!({"skill":"build_plan","args_json":json!({"steps":[{"skill":"clear_area","args_json":clear}]}).to_string()})
        } else {
            json!({"skill":"clear_area","args_json":clear.to_string()})
        };
        for _ in 0..3 {
            let id = h.models.last().unwrap().id.clone();
            h.plan(&id, action.clone());
        }
        let report = h
            .actions
            .iter()
            .rev()
            .find(|a| {
                a.capability == "product.report" && a.args["status"].as_text() == Some("refused")
            })
            .unwrap();
        assert!(
            report.args["reason"]
                .as_text()
                .unwrap()
                .contains("clear_floor_excludes_target")
        );
        assert!(
            !h.actions
                .iter()
                .any(|a| a.capability == "actor.assign_program")
        );
    }
    let mut h = MemoryHost::default();
    h.request();
    let id = h.models[0].id.clone();
    h.plan(&id,json!({"skill":"query","args_json":json!({"what":"structure","seed":{"x":0,"y":1,"z":0},"floor_y":1}).to_string()}));
    let p: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        p["plan_validation_errors"]
            .to_string()
            .contains("structure_floor_above_seed")
    );
}

#[test]
fn clear_floor_allows_construction_site_prep_and_out_of_bounds_gaze() {
    // 1) Construction build_plan clearing above floor_y=92 while gaze hits canopy leaves at y=92.
    let mut h = MemoryHost::default();
    let corr = "2".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({
            "intent": "Build a second house nearby. Make it out of sand.",
            "advertised_ops": ["mc.clear_area", "mc.fill_area", "mc.place", "mc.query"],
            "owner_snapshot_json": json!({"looking_at": {"x": -60, "y": 92, "z": 0, "block": "minecraft:birch_leaves"}}).to_string()
        }),
        &corr,
    )
    .unwrap();
    let id = h.models[0].id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": id,
            "decision_json": json!({
                "construction_required": true,
                "action": {
                    "skill": "build_plan",
                    "args_json": json!({
                        "steps": [
                            {"skill": "clear_area", "args_json": {"x": -68, "y": 93, "z": -5, "x2": -58, "y2": 100, "z2": 5, "floor_y": 92}},
                            {"skill": "hollow_box", "args_json": {"x": -66, "y": 93, "z": -3, "width": 7, "depth": 7, "height": 5, "wall": "minecraft:sand"}}
                        ]
                    }).to_string()
                }
            }).to_string()
        }),
        &corr,
    )
    .unwrap();
    assert!(
        h.actions
            .iter()
            .any(|a| a.capability == "actor.assign_program")
    );

    // 2) Non-construction clear_area whose bounds (even reversed x > x2 / z > z2) do not include looking_at (x=-60, z=0).
    let mut h2 = MemoryHost::default();
    let corr2 = "3".repeat(32);
    h2.event(
        USER,
        "user.request",
        json!({
            "intent": "clear the yard",
            "advertised_ops": ["mc.clear_area", "mc.query"],
            "owner_snapshot_json": json!({"looking_at": {"x": -60, "y": 92, "z": 0, "block": "minecraft:oak_log"}}).to_string()
        }),
        &corr2,
    )
    .unwrap();
    let id2 = h2.models[0].id.clone();
    h2.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": id2,
            "decision_json": json!({
                "action": {
                    "skill": "clear_area",
                    "args_json": json!({"x": -61, "y": 93, "z": 2, "x2": -71, "y2": 100, "z2": -8, "floor_y": 92}).to_string()
                }
            }).to_string()
        }),
        &corr2,
    )
    .unwrap();
    assert!(
        h2.actions
            .iter()
            .any(|a| a.capability == "actor.assign_program")
    );

    // 3) In-bounds non-construction clear_area over vegetation still rejects floor_y >= looking_at.y.
    let mut h3 = MemoryHost::default();
    let corr3 = "4".repeat(32);
    h3.event(
        USER,
        "user.request",
        json!({
            "intent": "clear this tree",
            "advertised_ops": ["mc.clear_area", "mc.query"],
            "owner_snapshot_json": json!({"looking_at": {"x": -65, "y": 92, "z": -3, "block": "minecraft:oak_log"}}).to_string()
        }),
        &corr3,
    )
    .unwrap();
    let id3 = h3.models[0].id.clone();
    h3.event(
        PLANNER,
        "model.result",
        json!({
            "request_id": id3,
            "decision_json": json!({
                "action": {
                    "skill": "clear_area",
                    "args_json": json!({"x": -61, "y": 93, "z": 2, "x2": -71, "y2": 100, "z2": -8, "floor_y": 92}).to_string()
                }
            }).to_string()
        }),
        &corr3,
    )
    .unwrap();
    let p3: Value =
        serde_json::from_str(h3.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        p3["plan_validation_errors"]
            .to_string()
            .contains("clear_floor_excludes_target")
    );
}

#[test]
fn orbit_owner_compiles_defaults_and_rejects_bad_args() {
    let orbit = |args: Value| {
        skill(&Step {
            skill: "orbit_owner".into(),
            args_json: args.to_string(),
        })
    };
    let (op, wire) = orbit(json!({})).unwrap();
    assert_eq!(op, "actor.assign_program");
    assert_eq!(
        wire,
        json!({"program":"orbit_owner","params":{"radius":4,"height_offset":2,"laps":3}})
    );
    let (_, wire) = orbit(json!({"radius":12,"height_offset":0,"laps":10})).unwrap();
    assert_eq!(
        wire["params"],
        json!({"radius":12,"height_offset":0,"laps":10})
    );
    for bad in [
        json!({"radius":1}),
        json!({"radius":13}),
        json!({"height_offset":9}),
        json!({"laps":0}),
        json!({"laps":11}),
        json!({"dist":3}),
        json!({"radius":"4"}),
    ] {
        assert!(orbit(bad.clone()).is_err(), "{bad}");
    }
}

#[test]
fn build_plan_and_level_area_surface_actionable_field_diagnostics() {
    let mut h = MemoryHost::default();
    let corr = "1".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"repair and build","advertised_ops":["mc.clear_area","mc.fill_area","mc.place","mc.dig"]}),
        &corr,
    ).unwrap();

    // 1) level_area floor_y below y..y2 range surfaces exact bounds guidance.
    let id = h.models.last().unwrap().id.clone();
    h.plan(&id, json!({
        "skill":"level_area",
        "args_json":json!({"x":-20,"y":86,"z":-10,"x2":-10,"y2":100,"z2":0,"floor_y":85}).to_string()
    }));
    let p: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = p["plan_validation_errors"][0]["reason"].as_str().unwrap();
    assert!(
        reason.contains("floor_y (85)") && reason.contains("[86..=100]"),
        "{reason}"
    );

    // 2) build_plan with >32-char name surfaces name constraint instead of generic contract.
    let id = h.models.last().unwrap().id.clone();
    h.plan(&id, json!({
        "skill":"build_plan",
        "args_json":json!({"name":"repair_hole_and_clear_remaining_trees","steps":[{"skill":"fill_area","args_json":{"x":0,"y":64,"z":0,"x2":1,"y2":64,"z2":1,"block":"minecraft:grass_block"}}]}).to_string()
    }));
    let p: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let reason = p["plan_validation_errors"][1]["reason"].as_str().unwrap();
    assert!(
        reason.contains("invalid build_plan name")
            && reason.contains("37 chars")
            && reason.contains("[a-z0-9_-]"),
        "{reason}"
    );

    // 3) Nested fill_area with minecraft:air preserves steps[i] + AIR_FILL_HINT and skill() stays InvalidArgument.
    let bad_plan = json!({"steps":[{"skill":"fill_area","args_json":{"x":0,"y":64,"z":0,"x2":1,"y2":64,"z2":1,"block":"minecraft:air"}}]});
    assert!(
        skill(&Step {
            skill: "build_plan".into(),
            args_json: bad_plan.to_string()
        })
        .is_err()
    );
}
