//! Authored offline planner decisions, not live inference or Paper acceptance.
use craftmax_minecraft_product::{architecture::{plan, validate, SKILLS}, CATALOG};
use serde_json::{Value, json};

#[test]
fn short_requests_expand_without_questionnaires_and_reuse_world_palette() {
    let observation = json!({"method":"mc.state","params":{"data":{
        "blackboard":{"recentBuilds":[{"materials":["minecraft:deepslate_bricks","minecraft:spruce_planks"]}]},
        "memory":{"profile":{"preferences":["alpine timber"]}}
    }}}).to_string();
    for request in ["build me a house", "make a park"] {
        let brief = plan("expand_build_brief", request, &json!({}), Some(&observation), None);
        assert_eq!(brief["kind"], "build_brief");
        assert!(brief["silhouette"].as_str().unwrap().contains("pitched"));
        assert!(brief["silhouette"].as_str().unwrap().contains("never a flat monochrome box"));
        assert!((4..=6).contains(&brief["palette"].as_array().unwrap().len()));
        assert!(brief["palette"].as_array().unwrap().contains(&json!("minecraft:deepslate_bricks")));
        assert_eq!(brief["profile_preferences"][0], "alpine timber");
        assert_eq!(brief["doorway"]["height"], 2);
        assert!(brief["exterior"].as_array().unwrap().len() >= 4);
        assert!(brief["interior"].as_array().unwrap().len() >= 4);
        assert!(brief["anchor"].is_null(), "never fabricate a confirmed floor");
    }
}
#[test]
fn campus_footprints_are_disjoint_and_connected_at_observed_anchor() {
    for request in ["town square", "mountain retreat center", "make a park"] {
        let brief = plan("compose_site_plan", request, &json!({"anchor":{"x":-20,"floor_y":64,"z":15}}), None, None);
        let zones = brief["zones"].as_array().unwrap();
        assert!((4..=7).contains(&zones.len())); // landmark plus 3–6 secondary zones
        assert_eq!(zones[0]["primary"], true);
        for (i,a) in zones.iter().enumerate() {
            assert_eq!(a["floor_y"], 64);
            assert_eq!(a["floor_confirmed"], false); // anchor is a proposal; support is re-queried per zone
            for b in &zones[i+1..] {
                let n = |v:&Value, side:&str, axis:&str| v["bounds"][side][axis].as_i64().unwrap();
                assert!(n(a,"max","x") < n(b,"min","x") || n(b,"max","x") < n(a,"min","x") || n(a,"max","z") < n(b,"min","z") || n(b,"max","z") < n(a,"min","z"));
            }
        }
        let links = brief["paths"]["links"].as_array().unwrap();
        assert_eq!(links.len(), zones.len()-1);
        for (i,link) in links.iter().enumerate() { assert_eq!(*link, json!([0,i+1])); }
        assert_eq!(brief["order"][0], "site/paths");
    }
    let draft = plan("compose_site_plan", "park", &json!({}), None, None);
    assert!(draft["coordinate_frame"].as_str().unwrap().starts_with("relative"));
}
#[test]
fn refinement_is_a_checklist_not_completion_or_world_effects() {
    let brief = plan("expand_build_brief", "house", &json!({}), None, None);
    let pass = plan("refine_build_details", "house", &json!({"missing_details":["door lintel"]}), None, Some(&brief));
    assert_eq!(pass["kind"], "finishing_pass");
    assert_eq!(pass["brief"], brief);
    let text = pass.to_string();
    for detail in ["overhang", "pillars", "lintel", "steps", "windows", "lanterns", "interior"] { assert!(text.contains(detail), "{detail}"); }
    assert!(pass.get("complete").is_none());
}
#[test]
fn architecture_catalog_and_input_validation_match_native_skills() {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap();
    for id in SKILLS {
        let entry = catalog["skills"].as_array().unwrap().iter().find(|s| s["id"] == id).unwrap();
        assert_eq!(entry["category"], "architecture");
        assert_eq!(entry["op"], "local.plan");
        assert!(entry["tags"].as_array().unwrap().len() >= 2);
        assert!(entry["input_schema"].is_object() && entry["output_schema"].is_object());
        validate(id, &json!({})).unwrap();
        assert!(validate(id, &json!({"command":"op owner"})).is_err());
    }
    for args in [json!({"palette":["minecraft:stone"]}),json!({"anchor":{"x":1,"floor_y":null,"z":2}}),json!({"anchor":{"x":30000000,"floor_y":64,"z":2}}),json!({"style":"bad\u{0000}"})] {
        assert!(validate("expand_build_brief", &args).is_err());
    }
}
