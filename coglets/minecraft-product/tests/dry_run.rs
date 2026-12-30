//! Offline build_plan clearance checks, not world completion evidence.
// behavior: stairs.contained-across-stories
// behavior: build-plan.openings-stay-open
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, Step, USER, skill};
use serde_json::{Value, json};

fn s(name: &str, args: Value) -> Value {
    json!({"skill":name,"args_json":args})
}
fn compiles(steps: Vec<Value>) -> bool {
    skill(&Step { skill: "build_plan".into(), args_json: json!({"steps":steps}).to_string() }).is_ok()
}
fn shell(y: i64) -> Value {
    s("hollow_box", json!({"x":0,"y":y,"z":0,"width":9,"depth":9,"height":5,
        "wall":"minecraft:stone","floor":"minecraft:oak_planks","roof":"minecraft:oak_planks"}))
}
fn stairs(x: i64, y: i64, rise: i64) -> Value {
    s("stairs", json!({"x":x,"y":y,"z":4,"facing":"east","rise":rise,"block":"minecraft:oak_stairs"}))
}

#[test]
fn flight_from_the_lower_floor_stays_inside_the_upper_story() {
    // The upper shell begins above the first tread.
    let upper = shell(68);
    assert!(compiles(vec![upper.clone(), stairs(2, 65, 4)]));
    for (breach, x, rise) in [("entry", 1, 4), ("tread", 6, 4), ("exit", 4, 4)] {
        assert!(!compiles(vec![upper.clone(), stairs(x, 65, rise)]), "{breach}");
        assert!(!compiles(vec![stairs(x, 65, rise), upper.clone()]), "{breach}, stairs first");
    }
    // Exterior flights and flights above the roof are unconstrained.
    assert!(compiles(vec![upper.clone(), stairs(12, 65, 4)]));
    assert!(compiles(vec![shell(64), stairs(6, 69, 4)]));
}

#[test]
fn later_shells_and_fills_may_not_seal_openings() {
    // A split-round upper story whose floor covers the lower flight.
    assert!(!compiles(vec![stairs(2, 65, 4), shell(68)]));
    // A later roof over an earlier stair opening, with the flight outside any wall.
    let roofed = |skip: bool| s("hollow_box", json!({"x":0,"y":64,"z":0,"width":9,"depth":9,"height":5,
        "wall":"minecraft:stone","roof":"minecraft:oak_planks","skip_roof":skip}));
    assert!(!compiles(vec![stairs(2, 65, 4), roofed(false)]));
    assert!(compiles(vec![stairs(2, 65, 4), roofed(true)]));

    let door = s("cut_opening", json!({"x":0,"y":65,"z":4,"x2":0,"y2":66,"z2":4}));
    let fill = |block: &str, hollow: bool| s("fill_area", json!({
        "x":0,"y":65,"z":4,"x2":0,"y2":66,"z2":4,"block":block,"hollow":hollow,"mode":"replace_air"}));
    assert!(!compiles(vec![door.clone(), shell(64)]));
    assert!(!compiles(vec![door.clone(), fill("minecraft:stone", false)]));
    assert!(!compiles(vec![door.clone(), fill("minecraft:stone", true)]));
    assert!(compiles(vec![door.clone(), fill("minecraft:glass_pane", false)]));
    // Glazing and doors fill openings, but still obstruct a flight.
    let pane = s("fill_area", json!({"x":2,"y":66,"z":4,"x2":2,"y2":66,"z2":4,"block":"minecraft:glass_pane","mode":"replace_air"}));
    assert!(!compiles(vec![stairs(2, 65, 4), pane]));
    assert!(compiles(vec![fill("minecraft:stone", false), door]));
}

#[test]
fn shell_then_opening_stairs_and_rooftop_flight_compile() {
    assert!(compiles(vec![
        shell(64),
        shell(68),
        s("cut_opening", json!({"x":0,"y":65,"z":4,"x2":0,"y2":66,"z2":4})),
        stairs(2, 65, 4),
        stairs(2, 73, 3),
    ]));
}

const CORR: &str = "29292929292929292929292929292929";
fn decide(h: &mut MemoryHost, skill: &str, args: Value) {
    let id = h.models.last().unwrap().id.clone();
    let decision = json!({"preserve_existing":true,"construction_required":true,"completion_requirements":[],
        "action":{"skill":skill,"args_json":args.to_string()}});
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}

fn structure_receipt(h: &mut MemoryHost, max_x: i64) {
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    assert_eq!(h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().args["op"], "mc.query".into());
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"queried","evidence":{"what":"structure","found":true,"block_count":300,
            "bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":max_x,"y":68,"z":8}},
            "materials":["minecraft:oak_planks"],"roof_y":68,"truncated":false}}}).to_string()}), CORR).unwrap();
}

#[test]
fn construction_invalidates_old_walls_before_a_refreshed_structure_query() {
    for (refresh, x, rejected) in [(true, 6, false), (true, 12, true), (false, 6, false)] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Extend the cottage and add stairs inside it.",
            "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
        let query = json!({"what":"structure","seed":{"x":0,"y":64,"z":0}});
        decide(&mut h, "query", query.clone());
        structure_receipt(&mut h, 8);
        // This flight crosses the original x=8 wall, but fits the extended x=16 wall.
        decide(&mut h, "fill_area", json!({"x":9,"x2":16,"y":64,"y2":64,
            "z":0,"z2":8,"block":"minecraft:oak_planks"}));
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
            "result":{"status":"done","code":"area_filled","evidence":{"skipped":[]}}}).to_string()}), CORR).unwrap();
        if refresh {
            decide(&mut h, "query", query);
            structure_receipt(&mut h, 16);
        }
        let actions = h.actions.len();
        decide(&mut h, "build_plan", json!({"steps":[stairs(x, 65, 4)]}));
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        let errors = state["active"]["validation_errors"].to_string();
        assert_eq!(errors.contains("exterior wall"), rejected, "refresh={refresh}, x={x}: {errors}");
        if !rejected {
            assert!(h.actions[actions..].iter().any(|a| a.capability == "actor.assign_program"),
                "accepted flight must dispatch, not merely avoid the wall error: {errors}");
        }
    }
}

#[test]
fn earlier_batch_mutations_invalidate_observed_walls() {
    // A preceding read or a later mutation cannot retire the observed walls.
    // The batch may retire observations, never its build_plan's own shell.
    for (prefix, x, rejected) in [("fill_area", 6, false), ("query", 6, true),
        ("none", 6, true), ("fill_area", 12, true)] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Extend the cottage and add stairs inside it.",
            "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
        decide(&mut h, "query", json!({"what":"structure","seed":{"x":0,"y":64,"z":0}}));
        structure_receipt(&mut h, 8);
        let fill = s("fill_area", json!({"x":9,"x2":16,"y":64,"y2":64,
            "z":0,"z2":8,"block":"minecraft:oak_planks"}));
        let mut larger_shell = shell(64);
        larger_shell["args_json"]["width"] = json!(17);
        let plan = s("build_plan", json!({"steps":[larger_shell, stairs(x, 65, 4)]}));
        let steps = match prefix {
            "fill_area" => vec![fill, plan],
            "query" => vec![s("query", json!({"what":"inventory"})), plan],
            _ => vec![plan, fill],
        };
        let actions = h.actions.len();
        let id = h.models.last().unwrap().id.clone();
        let decision = json!({"preserve_existing":true,"construction_required":true,
            "completion_requirements":[],"actions":steps});
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        let errors = state["active"]["validation_errors"].to_string();
        assert_eq!(errors.contains("exterior wall"), rejected, "prefix={prefix}, x={x}: {errors}");
        if !rejected {
            let first = h.actions[actions..].iter().find(|a| a.capability == "minecraft.act")
                .expect("accepted batch must dispatch the extension");
            assert_eq!(first.args["op"], "mc.fill_area".into());
            let id = first.id.clone();
            let next = h.actions.len();
            h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
                "result":{"status":"done","code":"area_filled","evidence":{"skipped":[]}}}).to_string()}), CORR).unwrap();
            assert!(h.actions[next..].iter().any(|a| a.capability == "actor.assign_program"),
                "stairs must dispatch after the extension receipt");
        } else {
            assert!(!h.actions[actions..].iter().any(|a| a.capability == "actor.assign_program" || a.capability == "minecraft.act"),
                "invalid batch must not dispatch world work");
        }
    }
}

#[test]
fn explicit_replacement_ignores_observed_walls_but_keeps_plan_containment() {
    for (replace, preserve, x, rejected) in [
        (true, false, 6, false),
        (false, true, 6, true),
        (true, false, 12, true),
    ] {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Rebuild the cottage with a larger shell.",
            "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
        decide(&mut h, "query", json!({"what":"structure","seed":{"x":0,"y":64,"z":0}}));
        structure_receipt(&mut h, 8);
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert_eq!(state["active"]["preserve_existing"], true);
        let mut larger_shell = shell(64);
        larger_shell["args_json"]["width"] = json!(17);
        let actions = h.actions.len();
        let id = h.models.last().unwrap().id.clone();
        let decision = json!({"replace_existing":replace,"preserve_existing":preserve,
            "construction_required":true,"completion_requirements":[],
            "action":{"skill":"build_plan","args_json":json!({"steps":[larger_shell, stairs(x, 65, 4)]}).to_string()}});
        h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        let errors = state["active"]["validation_errors"].to_string();
        assert_eq!(errors.contains("exterior wall"), rejected, "replace={replace}, preserve={preserve}, x={x}: {errors}");
        assert_eq!(h.actions[actions..].iter().any(|a| a.capability == "actor.assign_program"), !rejected,
            "replacement must dispatch only when it fits the new shell: {errors}");
    }
}

#[test]
fn observed_structure_bounds_contain_extension_stairs() {
    let attempt = |x: i64, y: i64| {
        let mut h = MemoryHost::default();
        h.event(USER, "user.request", json!({"intent":"Add stairs inside that cottage.",
            "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
        decide(&mut h, "query", json!({"what":"structure","seed":{"x":0,"y":64,"z":0}}));
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
            "status":"done","code":"queried","evidence":{"what":"structure","found":true,"block_count":300,
                "bounds":{"min":{"x":0,"y":64,"z":0},"max":{"x":8,"y":68,"z":8}},
                "materials":["minecraft:oak_planks"],"roof_y":68,"truncated":false}}}).to_string()}), CORR).unwrap();
        decide(&mut h, "build_plan", json!({"steps":[stairs(x, y, 4)]}));
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        state["active"]["validation_errors"].to_string()
    };
    assert!(!attempt(2, 65).contains("exterior wall"), "{}", attempt(2, 65));
    assert!(attempt(6, 65).contains("exterior wall"), "{}", attempt(6, 65));
    // Bounds may begin above the floor, at the first tread's own height.
    assert!(attempt(6, 64).contains("exterior wall"), "{}", attempt(6, 64));
}
