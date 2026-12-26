//! #1144: authored failed-tree decisions, not live-model/world completion proof.
use craftmax_minecraft_product::{Step, skill};
use serde_json::json;
mod common;

#[test]
fn failed_tree_air_fill_replans_before_world_dispatch() {
    use craftmax_minecraft_product::{PLANNER, USER};
    let mut h = common::MemoryHost::default();
    let corr = "14141414141414141414141414141414";
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a Christmas tree here.",
        "advertised_ops":["mc.fill_area","mc.dig","mc.query"]}),
        corr,
    )
    .unwrap();
    let id = h.models.last().unwrap().id.clone();
    let before = h
        .actions
        .iter()
        .filter(|a| a.capability == "minecraft.act")
        .count();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":json!({
        "action":{"skill":"fill_area","args_json":json!({"block":"minecraft:air",
            "x":344,"x2":344,"y":78,"y2":78,"z":8,"z2":8}).to_string()}
    }).to_string()}),
        corr,
    )
    .unwrap();
    assert_eq!(
        h.actions
            .iter()
            .filter(|a| a.capability == "minecraft.act")
            .count(),
        before
    );
    assert_eq!(
        h.models.len(),
        2,
        "invalid placement must produce a corrective planner round"
    );
    let state: serde_json::Value =
        serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"]
        .as_str()
        .unwrap();
    assert!(
        reason.contains("cannot place air") && reason.contains("clear_area"),
        "{reason}"
    );
}

#[test]
fn placement_skills_cannot_clear_with_air() {
    for block in ["minecraft:air", "minecraft:cave_air", "minecraft:void_air"] {
        let fills = json!({"x":344,"y":78,"z":8,"x2":344,"y2":78,"z2":8,"block":block});
        let cases = [
            ("fill_area", fills.clone()),
            ("place", json!({"x":344,"y":78,"z":8,"block":block})),
            (
                "blueprint",
                json!({"x":344,"y":78,"z":8,"shape":"pillar","size":{"x":1,"y":1,"z":1},"block":block}),
            ),
            (
                "build_plan",
                json!({"steps":[{"skill":"fill_area","args_json":fills.to_string()}]}),
            ),
        ];
        for (name, args) in cases {
            assert!(
                skill(&Step {
                    skill: name.into(),
                    args_json: args.to_string()
                })
                .is_err(),
                "{name} accepted {block}; air placement is not clearing"
            );
        }
    }
}

#[test]
fn foliage_placement_and_explicit_clearing_remain_available() {
    let fills =
        json!({"x":342,"y":78,"z":8,"x2":343,"y2":78,"z2":8,"block":"minecraft:spruce_leaves"});
    assert!(
        skill(&Step {
            skill: "fill_area".into(),
            args_json: fills.to_string()
        })
        .is_ok()
    );
    assert!(
        skill(&Step {
            skill: "build_plan".into(),
            args_json: json!({"steps":[{"skill":"fill_area","args_json":fills.to_string()}]})
                .to_string()
        })
        .is_ok()
    );
    let clear = json!({"x":344,"y":78,"z":8,"x2":344,"y2":78,"z2":8,"floor_y":77,"blocks":["minecraft:stone"]});
    assert!(
        skill(&Step {
            skill: "clear_area".into(),
            args_json: clear.to_string()
        })
        .is_ok()
    );
}
