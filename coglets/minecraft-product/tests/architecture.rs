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
