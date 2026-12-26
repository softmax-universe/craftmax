//! `mc.fill_area` with an air block id is pre-rejected with a `clear_area` hint.
use craftmax_minecraft_product::{Step, skill};
use serde_json::{Value, json};

fn fill(block: &str) -> Value {
    json!({"x":0,"y":65,"z":0,"x2":3,"y2":65,"z2":3,"block":block})
}

#[test]
fn fill_area_rejects_every_air_id_but_accepts_solid_blocks() {
    for air in ["minecraft:air", "minecraft:cave_air", "minecraft:void_air"] {
        let step = Step {
            skill: "fill_area".into(),
            args_json: fill(air).to_string(),
        };
        assert!(skill(&step).is_err(), "{air} must be rejected");
        let plan = json!({"steps":[{"skill":"fill_area","args_json":fill(air).to_string()}]});
        let step = Step {
            skill: "build_plan".into(),
            args_json: plan.to_string(),
        };
        assert!(
            skill(&step).is_err(),
            "{air} must be rejected inside build_plan"
        );
    }
    let ok = Step {
        skill: "fill_area".into(),
        args_json: fill("minecraft:stone").to_string(),
    };
    assert_eq!(skill(&ok).unwrap().0, "mc.fill_area");
}
