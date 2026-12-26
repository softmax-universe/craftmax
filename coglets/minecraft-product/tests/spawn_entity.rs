use craftmax_minecraft_product::{Step, skill};
use serde_json::{Value, json};
fn spawn(args: Value) -> bool {
    skill(&Step {
        skill: "spawn_entity".into(),
        args_json: args.to_string(),
    })
    .is_ok_and(|(op, value)| op == "mc.spawn_entity" && value == args)
}
#[test]
fn passive_animals_map_to_bounded_native_op() {
    for animal in [
        "sheep", "cow", "pig", "chicken", "rabbit", "horse", "donkey", "turtle", "fox", "cat",
        "wolf", "parrot", "bee", "axolotl", "goat", "camel", "llama", "dolphin", "frog",
    ] {
        for count in [1, 8] {
            assert!(spawn(
                json!({"entity":animal,"count":count,"x":2,"y":64,"z":2})
            ));
        }
    }
}
#[test]
fn rejects_hostile_arbitrary_and_unbounded_spawns() {
    let valid = json!({"entity":"sheep","count":1,"x":2,"y":64,"z":2});
    for animal in [
        "zombie",
        "wither",
        "ender_dragon",
        "tnt",
        "player",
        "minecraft:sheep",
        "",
    ] {
        let mut args = valid.clone();
        args["entity"] = json!(animal);
        assert!(!spawn(args));
    }
    for count in [json!(0), json!(-1), json!(9), json!(1.5), json!("1")] {
        let mut args = valid.clone();
        args["count"] = count;
        assert!(!spawn(args));
    }
    for key in ["entity", "count", "x", "y", "z"] {
        let mut args = valid.clone();
        args.as_object_mut().unwrap().remove(key);
        assert!(!spawn(args));
    }
    for (key, value) in [
        ("x", json!(30000001)),
        ("y", json!(2048)),
        ("z", json!(1.5)),
        ("nbt", json!({})),
    ] {
        let mut args = valid.clone();
        args[key] = value;
        assert!(!spawn(args));
    }
}
