//! Offline geometry validation, not live Minecraft traversal proof.
use craftmax_minecraft_product::{Step, skill, skill_with_memory};
use serde_json::{Value, json};

fn shell() -> Value {
    json!({"op":"mc.hollow_box","args":{"x":-35,"y":104,"z":-10,
        "width":9,"depth":9,"height":9,"wall":"minecraft:glass"}})
}
fn flight(x: i64, y: i64, z: i64, facing: &str, rise: i64, clear: bool) -> Value {
    json!({"skill":"stairs","args_json":{"x":x,"y":y,"z":z,"facing":facing,
        "rise":rise,"clear_headroom":clear,"block":"minecraft:oak_stairs"}})
}
fn plan(steps: Vec<Value>) -> Step {
    Step { skill:"build_plan".into(), args_json:json!({"steps":steps}).to_string() }
}

#[test]
fn tall_story_flight_cannot_punch_glass_wall_or_protrude_into_air() {
    let stairs = flight(-32,105,-8,"east",8,true);
    for steps in [vec![shell(),stairs.clone()],vec![stairs,shell()]] {
        assert!(skill(&plan(steps)).is_err());
    }
}

#[test]
fn treads_and_default_exit_landing_must_fit_in_every_direction() {
    // Interior is x=-34..=-28, z=-9..=-3, leaving three cells forward.
    for facing in ["north","south","east","west"] {
        assert!(skill(&plan(vec![shell(),flight(-31,105,-6,facing,3,true)])).is_ok());
        // Last tread is inside, but the exit landing hits the wall.
        assert!(skill(&plan(vec![shell(),flight(-31,105,-6,facing,4,true)])).is_err());
        assert!(skill(&plan(vec![shell(),flight(-31,105,-6,facing,4,false)])).is_ok());
        // Even without clearance a tread may not replace the wall.
        assert!(skill(&plan(vec![shell(),flight(-31,105,-6,facing,5,false)])).is_err());
        let mut default_clear = flight(-31,105,-6,facing,4,true);
        default_clear["args_json"].as_object_mut().unwrap().remove("clear_headroom");
        assert!(skill(&plan(vec![shell(),default_clear])).is_err());
    }
}

#[test]
fn entry_headroom_must_not_clear_the_rear_wall_in_any_direction() {
    for (facing,x,z) in [("east",-34,-6),("west",-28,-6),
        ("south",-31,-9),("north",-31,-3)] {
        let stairs = flight(x,105,z,facing,1,true);
        for steps in [vec![shell(),stairs.clone()],vec![stairs.clone(),shell()]] {
            assert!(skill(&plan(steps)).is_err(), "{facing}: entry clears rear wall");
        }
        let mut default_clear = stairs;
        default_clear["args_json"].as_object_mut().unwrap().remove("clear_headroom");
        assert!(skill(&plan(vec![shell(),default_clear])).is_err(), "{facing}: default clearance");
        assert!(skill(&plan(vec![shell(),flight(x,105,z,facing,1,false)])).is_ok(),
            "{facing}: no clearance leaves rear wall intact");
        assert!(skill(&plan(vec![shell(),flight(x + match facing { "east" => 1, "west" => -1, _ => 0 },
            105,z + match facing { "south" => 1, "north" => -1, _ => 0 },facing,1,true)])).is_ok(),
            "{facing}: entry clearance fits one cell inward");
    }
}

#[test]
fn connected_shorter_flights_with_an_interior_landing_are_allowed() {
    // Three east treads reach y=107; landing at (-30,107,-8).
    // A south flight starts one above that landing, climbing to y=109.
    assert!(skill(&plan(vec![shell(),flight(-33,105,-8,"east",3,true),
        flight(-30,108,-8,"south",2,true)])).is_ok());
}

#[test]
fn exterior_wall_floor_and_rooftop_starts_are_not_interior_flights() {
    for (x,y,z) in [(-36,105,-8),(-35,105,-8),(-32,104,-8),
        (-32,112,-8),(-32,113,-8),(-32,105,-10)] {
        assert!(skill(&plan(vec![shell(),flight(x,y,z,"east",8,true)])).is_ok());
    }
    // No shell in this plan: remembered builds may be historical aggregate bounds,
    // not a hollow_box/current story. They must not create a false enclosing wall.
    let builds = vec![json!({"name":"old","bounds":{"min":{"x":-35,"y":104,"z":-10},
        "max":{"x":-27,"y":112,"z":-2}}})];
    assert!(skill_with_memory(&plan(vec![flight(-32,105,-8,"east",8,true)]), &builds).is_ok());
}

#[test]
fn string_aliases_and_anchored_shells_and_stairs_are_checked() {
    let builds = vec![json!({"name":"base","bounds":{"min":{"x":-35,"y":104,"z":-10},
        "max":{"x":-27,"y":112,"z":-2}}})];
    let mut box_step = shell();
    let m = box_step["args"].as_object_mut().unwrap();
    for k in ["x","y","z"] { m.remove(k); }
    m.insert("anchor".into(),json!({"ref":"base","face":"bottom"}));
    let mut stairs = flight(-32,105,-8,"east",8,true);
    let m = stairs["args_json"].as_object_mut().unwrap();
    for k in ["x","y","z"] { m.remove(k); }
    m.insert("anchor".into(),json!({"ref":"base","face":"bottom","align":"min_corner","dx":3,"dy":1,"dz":2}));
    stairs["args_json"]["rise"] = json!(3);
    assert!(skill_with_memory(&plan(vec![box_step.clone(),stairs.clone()]), &builds).is_ok());
    stairs["args_json"]["rise"] = json!(8);
    stairs["args_json"] = json!(stairs["args_json"].to_string());
    assert!(skill_with_memory(&plan(vec![box_step,stairs]), &builds).is_err());
}
