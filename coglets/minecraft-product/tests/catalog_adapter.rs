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
#[test]
fn spatial_queries_are_bounded_and_strict() {
    let pos = json!({"x":1,"y":64,"z":2});
    for ok in [
        json!({"what":"heightmap"}),
        json!({"what":"heightmap","center":{"x":3,"z":4},"radius":12,"pad_width":16,"pad_depth":1,"prefer":"near_water","avoid_crafted":false}),
        json!({"what":"can_reach","to":pos}),
        json!({"what":"can_reach","from":pos,"to":pos,"mode":"walk","max_steps":512}),
        json!({"what":"voxel_projection","min":{"x":0,"y":60,"z":0},"max":{"x":23,"y":79,"z":9}}),
    ] {
        assert!(invoke("query", ok.clone()).is_ok(), "{ok}");
    }
    for bad in [
        json!({"what":"heightmap","radius":0}),
        json!({"what":"heightmap","radius":13}),
        json!({"what":"heightmap","pad_width":17}),
        json!({"what":"heightmap","prefer":"wet"}),
        json!({"what":"heightmap","avoid_crafted":"yes"}),
        json!({"what":"heightmap","center":{"x":1,"y":2,"z":3}}),
        json!({"what":"heightmap","to":pos}),
        json!({"what":"can_reach"}),
        json!({"what":"can_reach","to":pos,"max_steps":15}),
        json!({"what":"can_reach","to":pos,"mode":"fly"}),
        json!({"what":"can_reach","to":pos,"radius":3}),
        json!({"what":"voxel_projection","min":{"x":0,"y":0,"z":0},"max":{"x":24,"y":0,"z":0}}),
        json!({"what":"voxel_projection","min":{"x":0,"y":0,"z":0},"max":{"x":23,"y":23,"z":23}}),
        json!({"what":"voxel_projection","min":{"x":5,"y":0,"z":0},"max":{"x":0,"y":0,"z":0}}),
        json!({"what":"voxel_projection","min":pos}),
        json!({"what":"inventory","radius":3}),
        json!({"what":"structure","mode":"walk"}),
    ] {
        assert!(invoke("query", bad.clone()).is_err(), "{bad}");
    }
}

#[test]
fn horizontal_slice_is_forwarded_and_bounded_to_requested_box() {
    let base = json!({"what":"voxel_projection","min":{"x":-1,"y":65,"z":-2},"max":{"x":1,"y":67,"z":0}});
    for y in [65, 66, 67] {
        let mut args = base.clone();
        args["slice_y"] = json!(y);
        assert_eq!(invoke("query", args.clone()).unwrap(), ("mc.query", args));
    }
    for y in [json!(64), json!(68), json!(65.5), json!("65"), json!(null)] {
        let mut args = base.clone();
        args["slice_y"] = y;
        assert!(invoke("query", args).is_err());
    }
    assert!(invoke("query", json!({"what":"inventory","slice_y":65})).is_err());
    assert!(CATALOG.contains("slice_y"));
    assert!(CATALOG.contains("slice_view"));
}
