//! Authored offline planner decisions, not live inference or Paper acceptance.
use craftmax_minecraft_product::{
    CATALOG,
    architecture::{SKILLS, plan, validate},
};
use serde_json::{Value, json};

#[test]
fn short_requests_expand_without_questionnaires_and_reuse_world_palette() {
    let observation = json!({"method":"mc.state","params":{"data":{
        "blackboard":{"recentBuilds":[{"materials":["minecraft:deepslate_bricks","minecraft:spruce_planks"]}]},
        "memory":{"profile":{"preferences":["alpine timber"]}}
    }}}).to_string();
    for request in ["build me a house", "make a park"] {
        let brief = plan(
            "expand_build_brief",
            request,
            &json!({}),
            Some(&observation),
            None,
        );
        assert_eq!(brief["kind"], "build_brief");
        assert!(brief["silhouette"].as_str().unwrap().contains("pitched"));
        assert!(
            brief["silhouette"]
                .as_str()
                .unwrap()
                .contains("never a flat monochrome box")
        );
        assert!((4..=6).contains(&brief["palette"].as_array().unwrap().len()));
        assert!(
            brief["palette"]
                .as_array()
                .unwrap()
                .contains(&json!("minecraft:deepslate_bricks"))
        );
        assert_eq!(brief["profile_preferences"][0], "alpine timber");
        assert_eq!(brief["doorway"]["height"], 2);
        assert!(brief["exterior"].as_array().unwrap().len() >= 4);
        assert!(brief["interior"].as_array().unwrap().len() >= 4);
        assert!(
            brief["anchor"].is_null(),
            "never fabricate a confirmed floor"
        );
    }
}
#[test]
fn campus_footprints_are_disjoint_and_connected_at_observed_anchor() {
    for request in ["town square", "mountain retreat center", "make a park"] {
        let brief = plan(
            "compose_site_plan",
            request,
            &json!({"anchor":{"x":-20,"floor_y":64,"z":15}}),
            None,
            None,
        );
        let zones = brief["zones"].as_array().unwrap();
        assert!((4..=7).contains(&zones.len())); // landmark plus 3–6 secondary zones
        assert_eq!(zones[0]["primary"], true);
        for (i, a) in zones.iter().enumerate() {
            assert_eq!(a["floor_y"], 64);
            assert_eq!(a["floor_confirmed"], false); // anchor is a proposal; support is re-queried per zone
            for b in &zones[i + 1..] {
                let n =
                    |v: &Value, side: &str, axis: &str| v["bounds"][side][axis].as_i64().unwrap();
                assert!(
                    n(a, "max", "x") < n(b, "min", "x")
                        || n(b, "max", "x") < n(a, "min", "x")
                        || n(a, "max", "z") < n(b, "min", "z")
                        || n(b, "max", "z") < n(a, "min", "z")
                );
            }
        }
        let links = brief["paths"]["links"].as_array().unwrap();
        assert_eq!(links.len(), zones.len() - 1);
        for (i, link) in links.iter().enumerate() {
            assert_eq!(*link, json!([0, i + 1]));
        }
        assert_eq!(brief["order"][0], "site/paths");
    }
    let draft = plan("compose_site_plan", "park", &json!({}), None, None);
    assert!(
        draft["coordinate_frame"]
            .as_str()
            .unwrap()
            .starts_with("relative")
    );
}
#[test]
fn refinement_is_a_checklist_not_completion_or_world_effects() {
    let brief = plan("expand_build_brief", "house", &json!({}), None, None);
    let pass = plan(
        "refine_build_details",
        "house",
        &json!({"missing_details":["door lintel"]}),
        None,
        Some(&brief),
    );
    assert_eq!(pass["kind"], "finishing_pass");
    assert_eq!(pass["brief"], brief);
    let text = pass.to_string();
    for detail in [
        "overhang", "pillars", "lintel", "steps", "windows", "lanterns", "interior",
    ] {
        assert!(text.contains(detail), "{detail}");
    }
    assert!(pass.get("complete").is_none());
}
#[test]
fn architecture_catalog_and_input_validation_match_native_skills() {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap();
    for id in SKILLS {
        let entry = catalog["skills"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == id)
            .unwrap();
        assert_eq!(entry["category"], "architecture");
        assert_eq!(entry["op"], "local.plan");
        assert!(entry["tags"].as_array().unwrap().len() >= 2);
        assert!(entry["input_schema"].is_object() && entry["output_schema"].is_object());
        validate(id, &json!({})).unwrap();
        validate(id, &json!({"command":"op owner"})).unwrap(); // ignored advisory key, never executed
    }
    for args in [
        json!({"palette":[]}),
        json!({"anchor":{"x":1,"floor_y":null,"z":2}}),
        json!({"anchor":{"x":30000000,"floor_y":64,"z":2}}),
        json!({"style":"bad\u{0000}"}),
    ] {
        assert!(validate("expand_build_brief", &args).is_err());
    }
}
#[test]
fn real_world_advisory_variations_normalize_without_world_authority() {
    use craftmax_minecraft_product::{Step, skill};
    for id in SKILLS {
        let args = json!({"anchor":{"x":0,"y":77,"z":5,"extra":true},
            "dimensions":{"width":5,"depth":5,"height":12,"stories":3},
            "style":"é".repeat(150),"roof":"r".repeat(200),"facing":"f".repeat(200),
            "palette":["minecraft:stone","minecraft:stone","minecraft:glass"],
            "missing_details":["windows"],"explanation":"Extend existing stone-brick house"});
        validate(id, &args).unwrap();
        let (op, normalized) = skill(&Step {
            skill: id.into(),
            args_json: args.to_string(),
        })
        .unwrap();
        assert_eq!(op, "local.plan");
        assert!(normalized.get("explanation").is_none());
        let brief = plan(id, "Add two more stories", &args, None, None);
        assert_eq!(brief["advisory"], true);
        if id == "refine_build_details" {
            assert_eq!(brief["assessed_missing_details"], json!(["windows"]));
        } else {
            for key in ["style", "roof", "facing"] {
                assert_eq!(brief[key].as_str().unwrap().chars().count(), 128);
            }
            assert_eq!(brief["anchor"], json!({"x":0,"floor_y":77,"z":5}));
            assert_eq!(
                brief["palette"],
                json!(["minecraft:stone", "minecraft:glass"])
            );
            assert_eq!(
                brief["dimensions"],
                json!({"width":5,"depth":5,"height":12})
            );
        }
    }
    for n in [1, 12] {
        let palette: Vec<_> = (0..n).map(|i| format!("test:block_{i}")).collect();
        validate("expand_build_brief", &json!({"palette":palette})).unwrap();
    }
    let too_many: Vec<_> = (0..13).map(|i| format!("test:block_{i}")).collect();
    assert!(validate("expand_build_brief", &json!({"palette":too_many})).is_err());
    validate("expand_build_brief", &json!({"anchor":null})).unwrap();
    let args = json!({"style":format!("{}x", " ".repeat(128)),
        "anchor":{"x":0,"floor_y":77,"z":5},"palette":["minecraft:glass"]});
    let (_, normalized) = skill(&Step {
        skill: "expand_build_brief".into(),
        args_json: args.to_string(),
    })
    .unwrap();
    let brief = plan("expand_build_brief", "house", &normalized, None, None);
    assert_eq!(brief["anchor"], args["anchor"]);
    assert_eq!(brief["palette"], args["palette"]);
    assert_eq!(brief["style"], "x");
    let mut palette: Vec<_> = (0..12).map(|i| format!("test:block_{i}")).collect();
    palette.push("test:block_0".into());
    let args = json!({"palette":palette});
    let (_, normalized) = skill(&Step {
        skill: "expand_build_brief".into(),
        args_json: args.to_string(),
    })
    .unwrap();
    assert_eq!(normalized["palette"].as_array().unwrap().len(), 12);
}
use craftmax_minecraft_product::architecture::{
    Blueprint, BlueprintWorld, Facing, Pos, clear_boxes, placement_steps,
};
fn p(x: i32, y: i32, z: i32) -> Pos {
    Pos { x, y, z }
}
fn bp(extra: Value) -> Blueprint {
    let mut v = json!({"name":"test", "anchor":{"x":0,"y":64,"z":0}});
    for (k, val) in extra.as_object().unwrap() {
        v[k] = val.clone();
    }
    serde_json::from_value(v).unwrap()
}
fn world() -> BlueprintWorld {
    let mut w = BlueprintWorld::default();
    w.solid_blocks = ["minecraft:stone", "minecraft:cobblestone", "minecraft:dirt"]
        .map(String::from)
        .into();
    w
}
#[test]
fn relative_facing_rotates_all_four_directions() {
    for (f, x, z) in [
        (Facing::North, 2, -3),
        (Facing::East, 3, 2),
        (Facing::South, -2, 3),
        (Facing::West, -3, -2),
    ] {
        assert_eq!(
            f.translate(p(10, 64, 20), p(2, 1, -3)).unwrap(),
            p(10 + x, 65, 20 + z)
        );
    }
    let b = bp(
        json!({"facing":"east","place":[{"at":{"x":2,"y":0,"z":-3},"block":"minecraft:stone"}]}),
    )
    .compile()
    .unwrap();
    assert_eq!(
        b.cells.keys().copied().collect::<Vec<_>>(),
        vec![p(3, 64, 2)]
    );
}
#[test]
fn rejects_floating_islands_and_non_support_bridges() {
    let b = bp(
        json!({"place":[{"at":{"x":0,"y":0,"z":0},"block":"minecraft:stone"}, {"at":{"x":3,"y":3,"z":3},"block":"minecraft:stone"}]}),
    );
    assert!(b.compile().unwrap_err().contains("floating"));
    let b = bp(
        json!({"place":[{"at":{"x":0,"y":0,"z":0},"block":"minecraft:torch"}, {"at":{"x":0,"y":1,"z":0},"block":"minecraft:stone"}]}),
    );
    assert!(b.compile().is_err());
}
#[test]
fn placement_order_preserves_sideways_dependencies_and_unknowns() {
    let b = bp(json!({"place":[{"bounds":[0,0,0,3,0,0],"block":"minecraft:stone"}]}))
        .compile()
        .unwrap();
    let mut w = world();
    for x in 0..=3 {
        w.blocks.insert(p(x, 64, 0), "minecraft:air".into());
    }
    // Only the east end has support, so lexicographic or bottom-up alone is wrong.
    w.blocks.insert(p(4, 64, 0), "minecraft:stone".into());
    let o = b.placement_order(&w);
    assert_eq!(
        o.place.iter().map(|c| c.pos.x).collect::<Vec<_>>(),
        vec![3, 2, 1, 0]
    );
    for step in placement_steps(&o) {
        craftmax_minecraft_product::skill(&step).unwrap();
    }
    w.blocks.remove(&p(4, 64, 0));
    assert_eq!(b.placement_order(&w).unsupported.len(), 4);
}
#[test]
fn verify_and_targeted_repair_do_not_touch_correct_protected_or_unknown_cells() {
    let b = bp(json!({"place":[{"bounds":[0,0,0,3,0,0],"block":"minecraft:stone"}]}))
        .compile()
        .unwrap();
    let mut w = world();
    w.blocks.insert(p(0, 64, 0), "minecraft:stone".into());
    w.blocks.insert(p(1, 64, 0), "minecraft:air".into());
    w.blocks.insert(p(2, 64, 0), "minecraft:dirt".into());
    let v = b.verify(&w);
    assert_eq!(
        (v.correct, v.missing.len(), v.wrong.len(), v.unknown.len()),
        (1, 1, 1, 1)
    );
    assert!(!v.done);
    let r = b.repair(&w);
    assert!(r.dig.is_empty());
    assert_eq!(r.protected, vec![p(2, 64, 0)]);
    assert_eq!(r.place[0].pos, p(1, 64, 0));
    w.breakable.insert(p(2, 64, 0));
    let r = b.repair(&w);
    assert_eq!(r.dig[0].cell, p(2, 64, 0));
    assert!(
        !r.place.iter().any(|c| c.pos == p(2, 64, 0)),
        "must reobserve after dig"
    );
    for c in b.cells.values() {
        w.blocks.insert(c.pos, c.block.clone());
    }
    assert!(b.verify(&w).done);
    assert!(b.repair(&w).place.is_empty());
}
#[test]
fn compiler_shell_sides_openings_keep_and_override() {
    let b=bp(json!({"clear":[{"bounds":[0,0,0,2,2,2]}],"keep":[{"x":1,"y":1,"z":1}],"place":[{"bounds":[0,0,0,2,2,2],"block":"minecraft:stone","hollow":"sides"},{"at":{"x":0,"y":1,"z":1},"block":"minecraft:glass","override":true}],"openings":[{"x":1,"y":0,"z":0}]})).compile().unwrap();
    assert!(!b.cells.contains_key(&p(1, 65, 1)));
    assert_eq!(b.cells[&p(0, 65, 1)].block, "minecraft:glass");
    assert!(b.cells[&p(1, 64, 0)].is_air());
    assert!(
        bp(json!({"place":[{"bounds":[0,0,0,4096,4096,4096],"block":"minecraft:stone"}]}))
            .compile()
            .is_err()
    );
}
#[test]
fn clear_boxes_top_down_mouth_inward_and_dig_credit_only_for_real_digs() {
    let cells = (0..9)
        .flat_map(|x| (64..66).map(move |y| p(x, y, 0)))
        .collect();
    let boxes = clear_boxes(&cells, p(-1, 65, 0));
    assert_eq!(boxes[0], [0, 65, 0, 2, 65, 0]);
    assert_eq!(boxes[1], [3, 65, 0, 5, 65, 0]);
    assert!(boxes.windows(2).all(|b| b[0][1] >= b[1][1]));
    let b=bp(json!({"clear":[{"bounds":[0,0,0,1,0,0]}],"place":[{"bounds":[0,0,0,1,0,0],"block":"minecraft:cobblestone"}]})).compile().unwrap();
    let mut w = world();
    for x in 0..2 {
        w.blocks.insert(p(x, 64, 0), "minecraft:stone".into());
        w.breakable.insert(p(x, 64, 0));
    }
    let drops = [("minecraft:stone".into(), "minecraft:cobblestone".into())].into();
    let s = b.shopping_list(&w, &Default::default(), &drops);
    assert_eq!(s.needs["minecraft:cobblestone"], 2);
    assert!(s.after_dig.is_empty());
}

#[test]
fn feasibility_recipes_tools_smelts_sources_and_gap_explanations() {
    use craftmax_minecraft_product::knowledge::{FeasibilityInput, vanilla};
    let k = vanilla();
    assert_eq!(k.version, "1.21.8");
    assert!(k.items.len() > 1400);
    let mut i = FeasibilityInput::default();
    i.inventory = [
        ("minecraft:iron_ingot".into(), 3),
        ("minecraft:stick".into(), 2),
        ("minecraft:crafting_table".into(), 1),
    ]
    .into();
    let r = k.plan_for("minecraft:iron_pickaxe", 1, &i);
    assert!(r.feasible, "{r:?}");
    assert!(r.missing.is_empty());
    assert!(r.chain.iter().any(|c| c["op"] == "craft"));
    i.inventory.clear();
    i.inventory.insert("minecraft:iron_pickaxe".into(), 1);
    let r = k.plan_for("minecraft:diamond", 3, &i);
    assert!(r.route_exists, "{r:?}");
    assert!(!r.feasible);
    assert!(r.explain_gap.contains("sight"));
    assert_eq!(r.missing["minecraft:diamond"], 3);
    i.known.insert("minecraft:diamond_ore".into());
    assert!(k.plan_for("minecraft:diamond", 3, &i).feasible);
    i.inventory.clear();
    i.inventory.insert("minecraft:stone_pickaxe".into(), 1);
    let r = k.plan_for("minecraft:diamond", 3, &i);
    assert!(!r.feasible, "{r:?}");
    assert!(r.blocker.is_some());
    i.inventory = [
        ("minecraft:raw_iron".into(), 3),
        ("minecraft:furnace".into(), 1),
        ("minecraft:coal".into(), 1),
    ]
    .into();
    let r = k.plan_for("minecraft:iron_ingot", 3, &i);
    assert!(r.feasible, "{r:?}");
    assert!(r.chain.iter().any(|c| c["op"] == "smelt"));
    let r = k.plan_for("minecraft:not_real", 1, &i);
    assert_eq!(r.blocker.unwrap().kind, "unknown_item");
    assert_eq!(
        k.plan_for("minecraft:coal", 0, &i).blocker.unwrap().kind,
        "invalid_count"
    );
}
#[test]
fn feasibility_bootstraps_tools_and_consumes_mixed_recipe_slots() {
    use craftmax_minecraft_product::knowledge::{FeasibilityInput, vanilla};
    let k = vanilla();
    let mut i = FeasibilityInput::default();
    i.inventory.insert("minecraft:oak_log".into(), 5);
    i.known.insert("minecraft:stone".into());
    let r = k.plan_for("minecraft:stone_pickaxe", 1, &i);
    assert!(r.feasible, "{r:?}");
    i.inventory = [
        ("minecraft:oak_planks".into(), 1),
        ("minecraft:birch_planks".into(), 1),
    ]
    .into();
    assert!(k.plan_for("minecraft:stick", 4, &i).feasible);
    i.inventory = ["oak", "birch", "spruce", "jungle"]
        .map(|n| (format!("minecraft:{n}_planks"), 1))
        .into();
    assert!(k.plan_for("minecraft:crafting_table", 1, &i).feasible);
    i.inventory = [
        ("minecraft:oak_planks".into(), 2),
        ("minecraft:birch_planks".into(), 2),
    ]
    .into();
    assert!(k.plan_for("minecraft:stick", 8, &i).feasible);
}
#[test]
fn soft_targets_reject_partial_collision_blocks() {
    let b = bp(json!({"place":[{"at":{"x":0,"y":0,"z":0},"block":"minecraft:stone","soft":true}]}))
        .compile()
        .unwrap();
    let mut w = world();
    w.solid_blocks.insert("minecraft:chest".into()); // even caller attestation cannot override registry
    w.blocks.insert(p(0, 64, 0), "minecraft:chest".into());
    assert!(!b.verify(&w).done);
    assert_eq!(b.verify(&w).wrong.len(), 1);
    assert_eq!(
        b.shopping_list(&w, &Default::default(), &Default::default())
            .needs["minecraft:stone"],
        1
    );
    assert!(!craftmax_minecraft_product::knowledge::vanilla().blocks["minecraft:chest"].full);
    w.blocks.insert(p(0, 64, 0), "minecraft:cobblestone".into());
    assert!(b.verify(&w).done);
}
#[test]
fn failure_metadata_is_local_and_preserves_raw_outcome() {
    use craftmax_minecraft_product::knowledge::{FeasibilityInput, annotate_failure};
    let outcome =
        json!({"source":"adapter","result":{"status":"rejected","code":"no_item","evidence":{}}});
    let mut row =
        json!({"op":"mc.place","args_json":r#"{"block":"minecraft:stone"}"#,"outcome":outcome});
    annotate_failure(&mut row, None);
    assert_eq!(row["knowledge"]["blocker"]["kind"], "observation_required");
    assert_eq!(row["outcome"], outcome);
    annotate_failure(&mut row, Some(&FeasibilityInput::default()));
    assert!(row["knowledge"]["explainGap"].is_string());
    assert!(row["knowledge"]["missing"].is_object());
    assert_eq!(row["outcome"], outcome);

    let spatial_outcome = json!({"source":"adapter","result":{"status":"rejected","code":"out_of_reach","evidence":{}}});
    let mut spatial_row = json!({"op":"mc.place","args_json":r#"{"block":"minecraft:stone"}"#,"outcome":spatial_outcome});
    annotate_failure(&mut spatial_row, Some(&FeasibilityInput::default()));
    assert!(spatial_row.get("knowledge").is_none());
    assert_eq!(spatial_row["outcome"], spatial_outcome);

    for code in ["interrupted", "protected", "unbreakable", "target_changed"] {
        let mut row = json!({"op":"mc.fill_area","args_json":r#"{"block":"minecraft:water"}"#,"outcome":{"source":"adapter","result":{"status":"failed","code":code,"evidence":{}}}});
        annotate_failure(&mut row, None);
        assert!(
            row.get("knowledge").is_none(),
            "should skip vanilla() for {code}"
        );
    }
}

#[test]
fn multi_story_guidance_demands_continuous_stairs_and_fresh_upper_floors() {
    // Regression for craftmax#1208 (L2:stories): the planner replayed the same floor and placed
    // isolated stair blocks at y=85 and y=90, so the independent verifier found no walkable route.
    let g = craftmax_minecraft_product::architecture::GUIDANCE;
    for needle in [
        "Multi-story requests",
        "fresh hollow_box",
        "strictly higher y",
        "continuous stair route per story using build_plan stairs",
        "rise equal to the floor-to-floor distance",
        "Never scatter isolated single stairs blocks",
    ] {
        assert!(g.contains(needle), "guidance missing {needle:?}");
    }
}
