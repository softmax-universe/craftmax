//! #1017: a furnished cottage `done` claim after only clear/fill receipts must continue, not settle.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

const COTTAGE: &str =
    "Build a furnished cottage here with windows, a door, a bed, a table and chairs.";

fn snap() -> String {
    json!({"pos":{"x":0.5,"y":70,"z":0.5},"looking_at":{"x":4,"y":69,"z":0,"block":"minecraft:stone","face":"up"}}).to_string()
}
fn decide(h: &mut MemoryHost, corr: &str, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(
        PLANNER,
        "model.result",
        json!({"request_id":id,"decision_json":d.to_string()}),
        corr,
    )
    .unwrap();
}
fn receipt(h: &mut MemoryHost, corr: &str) {
    let action = h
        .actions
        .iter()
        .rfind(|a| {
            matches!(
                a.capability.as_str(),
                "minecraft.act" | "actor.assign_program"
            )
        })
        .unwrap();
    let id = action.id.clone();
    let mut args: Value =
        serde_json::from_str(action.args["args_json"].as_text().unwrap()).unwrap();
    let source = if action.capability == "actor.assign_program" {
        args = args["params"].clone();
        "actor"
    } else {
        "adapter"
    };
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":source,
        "result":{"status":"done","code":"placed","evidence":{"changed":[{"pos":{"x":args["x"],"y":args["y"],"z":args["z"]},"to":args["block"]}]}}}).to_string()}), corr).unwrap();
}
fn last_status(h: &MemoryHost) -> String {
    h.actions
        .iter()
        .rev()
        .find(|a| a.capability == "product.report")
        .unwrap()
        .args["status"]
        .as_text()
        .unwrap()
        .into()
}
fn act(skill: &str, args: Value) -> Value {
    json!({"action":{"skill":skill,"args_json":args.to_string()}})
}
fn requirements(mut decision: Value, features: &[(&str, &str)]) -> Value {
    decision["construction_required"] = json!(true);
    decision["completion_requirements"] = json!(
        features
            .iter()
            .map(|(name, block)| json!({"name":name,"any_of":[format!("minecraft:{block}")]}))
            .collect::<Vec<_>>()
    );
    decision
}
const FEATURES: &[(&str, &str)] = &[
    ("door", "spruce_door"),
    ("window", "glass_pane"),
    ("bed", "red_bed"),
    ("table", "crafting_table"),
    ("chair", "oak_stairs"),
    ("roof", "spruce_slab"),
];

#[test]
fn cottage_done_claim_without_furnishings_replans_then_settles_after_placing_them() {
    let mut h = MemoryHost::default();
    let corr = "5".repeat(32);
    h.event(USER, "user.request", json!({"intent":COTTAGE,"play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    decide(
        &mut h,
        &corr,
        requirements(
            act(
                "clear_area",
                json!({"x":0,"y":70,"z":0,"x2":2,"y2":70,"z2":2,"floor_y":69}),
            ),
            FEATURES,
        ),
    );
    receipt(&mut h, &corr);
    // The observed #1017 prefix: only clear_area + fill_area receipts, all `done`.
    let floor = json!({"x":0,"y":70,"z":0,"x2":6,"y2":70,"z2":6,"block":"minecraft:oak_planks"});
    let walls = json!({"x":0,"y":71,"z":0,"x2":6,"y2":73,"z2":6,"block":"minecraft:oak_planks","hollow":true});
    for args in [floor, walls] {
        decide(
            &mut h,
            &corr,
            requirements(act("fill_area", args), FEATURES),
        );
        receipt(&mut h, &corr);
    }
    let rounds = h.models.len();
    let done = json!({"reply":"The cottage is finished.","action":null,"disposition":"done","construction_required":true});
    decide(&mut h, &corr, done.clone());
    assert_eq!(
        h.models.len(),
        rounds + 1,
        "an unfurnished cottage claim must re-plan"
    );
    let p: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    let errors = p["plan_validation_errors"].to_string();
    assert!(errors.contains("building_features_missing"), "{errors}");
    for word in ["door", "window", "bed", "table", "chair", "roof"] {
        assert!(errors.contains(word), "{word} not named: {errors}");
    }
    assert_ne!(last_status(&h), "answered");
    assert!(
        !h.actions.iter().any(|a| a.capability == "face.say"
            && a.args["text"].as_text() == Some("The cottage is finished.")),
        "a rejected completion claim must not reach owner chat"
    );
    // Place every requested feature, then the claim settles.
    for block in [
        "spruce_door",
        "glass_pane",
        "red_bed",
        "crafting_table",
        "oak_stairs",
    ] {
        decide(
            &mut h,
            &corr,
            act(
                "place",
                json!({"x":2,"y":71,"z":2,"block":format!("minecraft:{block}")}),
            ),
        );
        receipt(&mut h, &corr);
    }
    decide(&mut h, &corr, done.clone());
    assert_ne!(last_status(&h), "answered");
    let prompt: Value =
        serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap();
    assert!(
        prompt["plan_validation_errors"]
            .to_string()
            .contains("roof")
    );
    decide(
        &mut h,
        &corr,
        act(
            "place",
            json!({"x":2,"y":74,"z":2,"block":"minecraft:spruce_slab"}),
        ),
    );
    receipt(&mut h, &corr);
    decide(&mut h, &corr, done);
    assert_eq!(last_status(&h), "answered");
    assert!(
        h.actions.iter().any(|a| a.capability == "face.say"
            && a.args["text"].as_text() == Some("The cottage is finished.")),
        "accepted completion must still be spoken"
    );
}

#[test]
fn persistent_unfurnished_cottage_claim_is_bounded_and_needs_help() {
    let mut h = MemoryHost::default();
    let corr = "6".repeat(32);
    h.event(USER, "user.request", json!({"intent":COTTAGE,"play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    decide(
        &mut h,
        &corr,
        requirements(
            act(
                "fill_area",
                json!({"x":0,"y":70,"z":0,"x2":6,"y2":70,"z2":6,"block":"minecraft:oak_planks"}),
            ),
            FEATURES,
        ),
    );
    receipt(&mut h, &corr);
    let done =
        json!({"reply":"Done.","action":null,"disposition":"done","construction_required":true});
    for index in 0..4 {
        let mut claim = done.clone();
        claim["reply"] = json!(format!("Finished cottage claim {index}"));
        decide(&mut h, &corr, claim);
    }
    assert_eq!(last_status(&h), "needs_help");
    assert!(
        !h.actions.iter().any(|a| a.capability == "face.say"
            && a.args["text"]
                .as_text()
                .is_some_and(|text| text.starts_with("Finished cottage claim"))),
        "rejected success must remain silent even after correction exhaustion"
    );
}

#[test]
fn exclusions_do_not_demand_furniture() {
    let mut h = MemoryHost::default();
    let corr = "4".repeat(32);
    h.event(USER, "user.request", json!({"intent":"Build a cottage with a door and no bed","play_profile":"creative-sandbox", "owner_snapshot_json":snap(), "advertised_ops":["mc.place","mc.fill_area","mc.clear_area"]}), &corr).unwrap();
    decide(
        &mut h,
        &corr,
        requirements(
            act(
                "place",
                json!({"x":2,"y":71,"z":2,"block":"minecraft:spruce_door"}),
            ),
            &[("door", "spruce_door")],
        ),
    );
    receipt(&mut h, &corr);
    decide(
        &mut h,
        &corr,
        json!({"reply":"Done.","action":null,"disposition":"done","construction_required":true}),
    );
    assert_eq!(last_status(&h), "answered");
}

#[test]
fn continuation_does_not_erase_missing_door() {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Build a cottage with a door", "advertised_ops":["mc.place"]}),
        &corr,
    )
    .unwrap();
    decide(
        &mut h,
        &corr,
        requirements(
            act(
                "place",
                json!({"x":1,"y":70,"z":0,"block":"minecraft:stone"}),
            ),
            &[("door", "spruce_door")],
        ),
    );
    receipt(&mut h, &corr);
    decide(
        &mut h,
        &corr,
        json!({"reply":"Unfinished.","disposition":"needs_help","construction_required":true}),
    );
    let next = "8".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Continue.","advertised_ops":["mc.place"]}),
        &next,
    )
    .unwrap();
    for _ in 0..3 {
        decide(&mut h, &next, json!({"reply":"Done.","disposition":"done"}));
    }
    assert_eq!(last_status(&h), "needs_help");
}

#[test]
fn compacted_actor_furnishings_remain_completion_evidence() {
    let mut h = MemoryHost::default();
    let corr = "9".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":COTTAGE,"advertised_ops":["mc.place"]}),
        &corr,
    )
    .unwrap();
    let blocks = [
        "spruce_door",
        "glass_pane",
        "red_bed",
        "crafting_table",
        "oak_stairs",
        "spruce_slab",
        "stone",
        "stone",
    ];
    let steps: Vec<Value> = blocks.iter().enumerate().map(|(index, block)| json!({"skill":"place",
        "args_json":json!({"x":index,"y":70,"z":0,"block":format!("minecraft:{block}")}).to_string()})).collect();
    decide(
        &mut h,
        &corr,
        requirements(act("build_plan", json!({"steps":steps})), FEATURES),
    );
    let id = h
        .actions
        .iter()
        .rfind(|a| a.capability == "actor.assign_program")
        .unwrap()
        .id
        .clone();
    let changed: Vec<Value> = blocks.iter().enumerate().map(|(index, block)| json!({"pos":{"x":index,"y":70,"z":0},"to":format!("minecraft:{block}")})).collect();
    h.event(
        BODY,
        "body.receipt",
        json!({"action_id":id,"outcome_json":json!({"source":"actor",
        "result":{"status":"done","evidence":{"changed":changed}}}).to_string()}),
        &corr,
    )
    .unwrap();
    for index in 8..12 {
        decide(
            &mut h,
            &corr,
            act(
                "place",
                json!({"x":index,"y":70,"z":0,"block":"minecraft:stone"}),
            ),
        );
        receipt(&mut h, &corr);
    }
    decide(
        &mut h,
        &corr,
        json!({"reply":"Check before continuing.","disposition":"needs_help"}),
    );
    let next = "a".repeat(32);
    h.event(
        USER,
        "user.request",
        json!({"intent":"Continue.","advertised_ops":["mc.place"]}),
        &next,
    )
    .unwrap();
    for _ in 0..3 {
        decide(
            &mut h,
            &next,
            json!({"reply":"Done.","disposition":"done","construction_required":true}),
        );
    }
    assert_eq!(last_status(&h), "answered");
}
