use craftmax_minecraft_product::{skill, Step, CATALOG};
use serde_json::{json, Value};
fn invoke(name: &str, args: Value) -> Result<(&'static str, Value), coglet_guest_rust::HostError> {
    skill(&Step { skill: name.into(), args_json: args.to_string() })
}
#[test]
fn walls_allow_both_axes_but_not_thick_boxes_or_excess_volume() {
    for size in [json!({"x":1,"y":4,"z":8}),json!({"x":8,"y":4,"z":1})] {
        assert!(invoke("blueprint",json!({"x":0,"y":64,"z":0,"shape":"wall","block":"minecraft:stone","size":size})).is_ok());
    }
    for size in [json!({"x":2,"y":4,"z":2}),json!({"x":1,"y":4,"z":25}),json!({"x":0,"y":4,"z":8})] {
        assert!(invoke("blueprint",json!({"x":0,"y":64,"z":0,"shape":"wall","block":"minecraft:stone","size":size})).is_err());
    }
}
#[test]
fn catalog_native_ops_have_executable_skills() {
    let catalog: Value=serde_json::from_str(CATALOG).unwrap();
    for (name,args) in [
        ("take",json!({"x":1,"y":64,"z":2,"item":"minecraft:stone","count":64})),
        ("store",json!({"x":1,"y":64,"z":2,"item":"minecraft:stone","count":1})),
        ("view_container",json!({"x":1,"y":64,"z":2})),
        ("pickup",json!({})),
        ("query",json!({"what":"structure","seed":{"x":1,"y":64,"z":2},"floor_y":63})),
        ("place",json!({"x":1,"y":64,"z":2,"block":"minecraft:oak_stairs","state":"[facing=north,half=top]"})),
    ] {
        let (op,forwarded)=invoke(name,args.clone()).unwrap();
        assert_eq!(forwarded,args);
        assert!(catalog["skills"].as_array().unwrap().iter().any(|s|s["id"]==name && s["op"]==op));
    }
    assert!(!CATALOG.contains("mc.give"));
    assert!(invoke("give",json!({"count":1})).is_err());
}
#[test]
fn native_op_arguments_are_bounded_and_strict() {
    for name in ["take","store"] {
        for args in [json!({"x":1,"y":64,"z":2,"item":"stone","count":1}),
            json!({"x":1,"y":64,"z":2,"item":"minecraft:stone","count":0}),
            json!({"x":1,"y":64,"z":2,"item":"minecraft:stone","count":65}),
            json!({"x":1,"y":64,"item":"minecraft:stone","count":1}),
            json!({"x":1,"y":64,"z":2,"item":"minecraft:stone","count":1.5})] {
            assert!(invoke(name,args).is_err());
        }
    }
    for args in [json!({"what":"inventory","floor_y":63}),json!({"what":"structure","seed":{"x":1,"y":64}}),
        json!({"what":"structure","floor_y":2049}),json!({"what":"structure","seed":{"x":1,"y":64,"z":0,"extra":1}})] {
        assert!(invoke("query",args).is_err());
    }
    assert!(invoke("pickup",json!({"count":1})).is_err());
    for state in [json!(false),json!(""),json!("x".repeat(513))] {
        assert!(invoke("place",json!({"x":1,"y":64,"z":2,"block":"minecraft:stone","state":state})).is_err());
    }
}
