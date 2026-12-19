//! Authored planner outputs: regression checks, not live-model build quality evidence.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};

fn start(intent: &str) -> (MemoryHost, String) {
    let mut h = MemoryHost::default();
    let corr = "7".repeat(32);
    h.event(USER, "user.request", json!({"intent":intent,"play_profile":"creative-sandbox"}), &corr).unwrap();
    (h, corr)
}
fn decide(h: &mut MemoryHost, corr: &str, d: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":d.to_string()}), corr).unwrap();
}
fn place() -> Value { json!({"skill":"place","args_json":json!({"x":0,"y":70,"z":0,"block":"minecraft:stone"}).to_string()}) }
fn acts(h: &MemoryHost) -> usize { h.actions.iter().filter(|a| a.capability == "minecraft.act").count() }

#[test]
fn edits_repairs_and_story_extensions_need_no_planning_round() {
    for intent in ["Replace this block", "Repair the doorway", "Add another story"] {
        let (mut h, corr) = start(intent);
        let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        let guidance = p["architecture_guidance"].as_str().unwrap();
        assert!(guidance.contains("do not force expand_build_brief"));
        assert!(!guidance.contains("round 1 must"));
        let instruction = p["instruction"].as_str().unwrap();
        for rule in ["up to 32", "NEVER emit manual mc.goto before mc.fill_area or mc.place",
            "auto-approach handles positioning", "for single-block mc.dig more than 4 blocks from the helper, emit mc.goto with r:2 first",
            "serpentine order", "finish one contiguous zone"] {
            assert!(instruction.contains(rule), "missing build guidance: {rule}");
        }
        decide(&mut h, &corr, json!({"action":place()}));
        assert_eq!(acts(&h), 1);
        assert_eq!(h.models.len(), 1);
    }
}
#[test]
fn gaze_grounding_distinguishes_surface_from_above_ground_construction() {
    let mut h = MemoryHost::default();
    let snapshot = json!({"pos":{"x":244.5,"y":77,"z":8.5},
        "looking_at":{"x":248,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a wooden park bench with four log legs, a plank seat and a raised backrest.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &"6".repeat(32)).unwrap();
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(p["command_owner_snapshot"], snapshot);
    let instruction = p["instruction"].as_str().unwrap();
    for rule in ["looking_at.y is the hit block", "confirmed top surface", "surface_y + 1", "surface_y + 2",
        "surface_y + 3", "Do not bury supports", "Query missing support and clearance",
        "gaze alone does not establish the whole footprint"] {
        assert!(instruction.contains(rule), "missing surface-height guidance: {rule}");
    }
}
#[test]
fn fountain_guidance_requires_sealed_floor_rim_and_source_water() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["exact authenticated owner gaze target", "solid sealed stone basin floor",
        "closed stone rim", "central stone pedestal and spout", "water source blocks",
        "water last", "interrupted or refused water placement is not done"] {
        assert!(guidance.contains(rule), "missing fountain guidance: {rule}");
    }
}
// #854: the former high spout spilled over the 5x5 rim and outside the audit
// region. Assert the containment policy reaches the actual planner request,
// rather than testing only an unused prompt constant. This is prompt-contract
// coverage, not a fluid simulation or live-model/world completion claim.
#[test]
fn fountain_planner_keeps_low_spout_and_roomy_basin_inside_the_rim() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in [
        "7x7 outer rim with a 5x5 basin interior",
        "3x3 water interior around the central pedestal inside a 5x5 outer rim",
        "Keep the spout low (1 block above the narrow central pedestal)",
        "Finish stone work before filling",
        "unobstructed, face-connected spillway down into the basin",
        "water never overflows outside the rim into surrounding air",
        "a decorative cap must not isolate the water",
        "inspect both the basin water and the elevated water spout before claiming completion",
    ] {
        assert!(guidance.contains(rule), "missing fountain containment guidance: {rule}");
    }
}
// #897: recovered world evidence showed water escaping through an incomplete rim.
// Prompt-contract coverage only; not live-model or fluid-simulation proof.
#[test]
fn fountain_requires_verified_containment_before_any_water() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in [
        "one-cell-wide perimeter only, not solid strips across the basin",
        "receipt-confirmed closed rim before placing any water",
        "a submitted plan or partial fill receipt does not prove containment",
        "If any rim segment failed or is unobserved, repair and reobserve it first",
    ] {
        assert!(guidance.contains(rule), "missing pre-water containment rule: {rule}");
    }
}
// #927: live receipts placed the central stone at B/B+1, but repeated
// out-of-reach basin fills left B+2 air. Prompt-contract coverage only.
#[test]
fn fountain_spout_precedes_basin_fill_and_basin_fill_excludes_pedestal() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in [
        "place and receipt-confirm the elevated spout water before filling the basin",
        "Exclude the central pedestal from basin fill regions",
        "split the basin into strips around it",
        "If a basin fill is interrupted with out_of_reach, reposition using observed reachable ground",
        "retry only the remaining unconfirmed water cells, not the same whole fill",
    ] {
        assert!(guidance.contains(rule), "missing fountain sequencing rule: {rule}");
    }
}
#[test]
fn fountain_guidance_preserves_minimum_basin_capacity() {
    // Issue #851: a pinched 5x5 round rim left only four water cells.
    // Exercise the actual planner prompt, not just the guidance constant.
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["at least 8 water blocks at basin floor+1",
        "7x7 outer rim with a 5x5 basin interior", "3x3 water interior",
        "never pinching interior water corners down to 4 cells", "spout low", "water never overflows"] {
        assert!(guidance.contains(rule), "missing basin sizing guidance: {rule}");
    }
}
#[test]
fn fountain_spout_is_water_above_the_pedestal_not_a_stone_cap() {
    let (h, _) = start("Build a round stone-brick fountain with a water basin, a central pedestal and a spout on top.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    // #882's physical scan had basin water at 78, stone at 78/79, then a
    // stone_brick_wall at 80: a decorative finial, not a flowing fountain.
    for rule in ["basin water level B", "stone at B and B+1", "minecraft:water at B+2",
        "not a stone wall, slab or decorative finial", "leave the spout cell empty until water placement",
        "inspect both the basin water and the elevated water spout"] {
        assert!(guidance.contains(rule), "missing spout guidance: {rule}");
    }
}
#[test]
fn gaze_grounded_small_builds_skip_planning_before_first_action() {
    let (h, _) = start("Build a small stone fountain here.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["first world action within 20 seconds", "do not select a planning skill first",
        "dispatch an action", "Reserve planning skills for multi-object sites"] {
        assert!(guidance.contains(rule), "missing latency guidance: {rule}");
    }
}
// #988: the L2 furnished cottage missed the 20s first-action budget because the
// whole building was serialized before the first dispatch. Prompt-contract
// coverage only (not live inference timing).
#[test]
fn furnished_cottage_first_response_is_a_bounded_batch() {
    let (h, _) = start("Build a furnished cottage here with windows, a door, a bed, a table and chairs.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["first world action within 20 seconds", "multi-room or furnished building such as a cottage or house",
        "at most 8 steps covering only the site clear, floor/foundation and first wall course",
        "emit the remaining walls, windows, door, roof and furniture",
        "never one whole-building batch before the first dispatch"] {
        assert!(guidance.contains(rule), "missing cottage first-batch rule: {rule}");
    }
}
#[test]
fn christmas_tree_fresh_construction_is_grounded_at_command_gaze() {
    let mut h = MemoryHost::default();
    let corr = "8".repeat(32);
    let snapshot = json!({"looking_at":{"x":344,"y":76,"z":8,"block":"minecraft:stone","face":"up"}});
    h.event(USER, "user.request", json!({
        "intent":"Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.",
        "play_profile":"creative-sandbox", "owner_snapshot_json":snapshot.to_string()
    }), &corr).unwrap();
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    assert_eq!(p["command_owner_snapshot"], snapshot);
    for rule in ["requires fresh construction", "not recognition, reuse or decoration",
        "command_owner_snapshot.looking_at.x,z", "fresh spruce_log trunk", "tiered spruce_leaves",
        "then visible decorations; the topper is already placed", "Existing blocks or remembered builds do not satisfy",
        "receipt-confirmed new placements", "For gaze-dependent requests such as build here",
        "Honor explicit target coordinates over gaze", "for an open-location request choose an observed suitable spot"] {
        assert!(p["instruction"].as_str().unwrap().contains(rule), "missing rule: {rule}");
    }
    // Authored model response tests dispatch and receipt continuation, not live inference quality.
    let blocks = [(344,77,8,"spruce_log"), (344,78,8,"spruce_log"),
        (343,78,8,"spruce_leaves"), (345,78,8,"spruce_leaves"),
        (344,79,8,"spruce_leaves"), (344,80,8,"glowstone"),
        (343,79,8,"red_wool")];
    let steps: Vec<_> = blocks.iter().map(|(x,y,z,b)| json!({"skill":"place",
        "args_json":json!({"x":x,"y":y,"z":z,"block":format!("minecraft:{b}")}).to_string()})).collect();
    decide(&mut h, &corr, json!({"actions":steps}));
    for (i, (x,y,z,b)) in blocks.iter().enumerate() {
        assert_eq!(acts(&h), i+1);
        let a = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap();
        let wire: Value = serde_json::from_str(a.args["args_json"].as_text().unwrap()).unwrap();
        assert_eq!(a.args["op"].as_text(), Some("mc.place"));
        assert_eq!(wire, json!({"x":x,"y":y,"z":z,"block":format!("minecraft:{b}")}));
        let id = a.id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,
            "outcome_json":json!({"source":"adapter","result":{"status":"done","code":"placed"}}).to_string()}), &corr).unwrap();
    }
    assert_eq!(h.models.len(), 2);
}
// #906: "tiered leaves" alone allowed sparse/one-sided foliage despite done
// receipts. This checks the planner contract, not live inference or world quality.
#[test]
fn christmas_tree_planner_requires_complete_connected_tapered_layers() {
    let (h, _) = start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "at least four vertically contiguous spruce_log blocks",
        "at least three distinct foliage heights",
        "each foliage layer must extend in all four cardinal directions",
        "face-connected to the trunk",
        "lowest foliage radius at least two blocks",
        "uppermost foliage radius smaller than the lowest",
        "exclude the occupied central log from every leaf fill",
        "Query the completed foliage layers before claiming completion",
        "repair missing sides or heights",
        "both red and yellow ornaments at least two blocks above the trunk base",
    ] {
        assert!(instruction.contains(rule), "missing tree geometry guidance: {rule}");
    }
}
// #928: presents were missing after reach refusals under the finished canopy.
// Exercise the actual planner request; this is not live-model/world evidence.
#[test]
fn christmas_tree_planner_builds_and_verifies_presents_before_occluding_the_base() {
    let (h, _) = start("Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "build in this order: fresh spruce_log trunk above the confirmed surface, the glowstone star on top of the trunk's highest log, blue_wool presents, tiered spruce_leaves, then ornaments",
        "Place at least two separate blue_wool presents at the trunk base",
        "same height as the lowest trunk block",
        "before building the overhanging foliage",
        "reserve their cells outside the trunk and leaf fills",
        "Query the presents as well as the foliage, both ornament colors and the glowstone topper",
        "A refused placement or timed-out approach leaves that part unfinished",
        "do not claim the tree is complete while any requested part is missing or unverified",
    ] {
        assert!(instruction.contains(rule), "missing tree present guidance: {rule}");
    }
}
// #984: independent verification refused "tree glowing star missing" after the
// star was left for last and hit out_of_reach under the finished canopy.
// Prompt-contract coverage, not live-model/world evidence.
#[test]
fn christmas_tree_planner_places_glowstone_star_before_foliage_and_retries_reach_refusals() {
    let (h, _) = start("Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = p["instruction"].as_str().unwrap();
    let order = instruction.find("the glowstone star on top of the trunk's highest log, blue_wool presents, tiered spruce_leaves").expect("star must precede presents and foliage");
    assert!(instruction[order..].contains("then ornaments. Place the glowstone star immediately after the trunk"));
    assert!(!instruction.contains("then visible decorations plus a topper"));
    let guidance = p["architecture_guidance"].as_str().unwrap();
    assert!(guidance.contains("place the glowstone topper immediately after the trunk, before any foliage"));
    assert!(!guidance.contains("foliage, ornaments and topper in follow-up batches"));
    for rule in [
        "on the top face of its highest log from a stance beside the trunk",
        "an unplaced star fails independent verification",
        "If the star placement is refused with out_of_reach",
        "For occupied/protected refusals, report the obstruction rather than retrying goto",
        "goto a reachable stance beside the trunk and retry it before any foliage",
        "never finish the tree without a receipt-confirmed glowstone star",
    ] {
        assert!(instruction.contains(rule), "missing star placement guidance: {rule}");
    }
}
// #918: recovered receipts had five leaf fills at y=78 and a second site
// clear erased the first trunk/canopy. Prompt-contract coverage, not live proof.
#[test]
fn christmas_tree_planner_keeps_tier_heights_and_repairs_without_reclearing() {
    let (h, _) = start("Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let instruction = p["instruction"].as_str().unwrap();
    for rule in [
        "set BOTH y and y2 to that tier's height",
        "base_y+1, base_y+2 and base_y+3",
        "Multiple leaf fills at the same y are still only one tier",
        "Do not rerun site clearing after trunk or foliage placement",
        "repair only the missing cells",
        "A structure query with found:false is not proof of a completed tree",
    ] {
        assert!(instruction.contains(rule), "missing tier recovery rule: {rule}");
    }
}
#[test]
fn fresh_construction_keeps_explicit_and_open_location_target_rules() {
    for intent in ["Build a Christmas tree at x=100 y=77 z=20, not where I am looking.",
        "Build a Christmas tree somewhere suitable near me; figure out the location."] {
        let (h, _) = start(intent);
        let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
        let instruction = p["instruction"].as_str().unwrap();
        assert!(instruction.contains("For gaze-dependent requests such as build here"));
        assert!(instruction.contains("Honor explicit target coordinates over gaze"));
        assert!(instruction.contains("for an open-location request choose an observed suitable spot"));
        assert!(instruction.contains("If the owner left the location open or said figure it out"));
    }
}
#[test]
fn expanded_brief_can_be_followed_by_a_full_cohesive_batch() {
    let (mut h, corr) = start("Build a house");
    decide(&mut h, &corr, json!({"action":{"skill":"expand_build_brief","args_json":"{}"}}));
    assert_eq!(h.models.len(), 2);
    decide(&mut h, &corr, json!({"actions":vec![place();32]}));
    for i in 0..32 {
        assert_eq!(acts(&h), i+1);
        assert_eq!(h.models.len(), 2);
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{"status":"done"}}).to_string()}),&corr).unwrap();
    }
    assert_eq!(h.models.len(), 3);
}
#[test]
fn malformed_inline_briefs_or_batches_are_rejected_before_any_effect() {
    for d in [json!({"build_brief":"x".repeat(2049),"actions":[place()]}),
        json!({"build_brief":" ","action":place()}),
        json!({"build_brief":"bad\u{0000}","action":place()}),
        json!({"build_brief":"Draft only","actions":[place(),{"skill":"place","args_json":"{}"}]})] {
        let (mut h, corr) = start("Build a house");
        decide(&mut h,&corr,d);
        assert_eq!(acts(&h),0);
    }
}
// #960: L1 christmas-tree first action took 20,320ms (> 20,000ms budget) because
// the planner serialized the whole tree before the first dispatch.
#[test]
fn christmas_tree_prompt_guidance_bounds_first_batch_model_output_for_latency_budget() {
    let (h, _) = start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["Model output time counts toward that budget", "at most 4 steps",
        "follow-up batches after receipts", "a bounded first batch for multi-layer builds", "never serialize the whole structure before the first dispatch"] {
        assert!(guidance.contains(rule), "missing first-batch latency guidance: {rule}");
    }
}

// #996: L1 stone-fountain admitted the prompt, then dispatched no action before
// the 20s first-action gate (four retained runs, gate failed 22-26s after the
// prompt). The guidance asked for a "complete" build_plan before the first
// dispatch, so the whole fountain was serialized as model output first. Like
// #960/#988/#999, bound the first response. Prompt-contract coverage only; not
// live inference or Fabric latency proof.
#[test]
fn fountain_first_response_is_bounded_so_first_action_meets_latency_budget() {
    let (h, _) = start("Build a round stone-brick fountain with a water basin, a central pedestal and a spout on top.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["A fountain is multi-layer too (#996)", "at most 2 steps dispatched directly with no ground query round",
        "build_brief omitted or under 240 bytes", "follow in later batches after receipts"] {
        assert!(guidance.contains(rule), "missing fountain first-response latency guidance: {rule}");
    }
    assert!(!guidance.contains("in the complete build_plan, with water last"), "stale whole-fountain-before-first-dispatch instruction");
}

// #1042: after #1005 the L1 stone-fountain still missed the 20s first-action
// gate (no action dispatched; only mc.stop at teardown). With a grounded gaze the
// first response must skip the ground-query round trip and carry only the site
// clear and sealed floor. Prompt-contract coverage only, not live latency proof.
#[test]
fn grounded_fountain_first_response_skips_query_round_and_stays_two_steps() {
    let (h, _) = start("Build a round stone-brick fountain with a water basin, a central pedestal and a spout on top.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["when command_owner_snapshot.looking_at grounds the site (#1042)", "at most 2 steps dispatched directly with no ground query round",
        "the site clear and the sealed stone basin floor", "the first rim course, remaining rim, pedestal, spout and water follow in later batches after receipts"] {
        assert!(guidance.contains(rule), "missing grounded fountain first-action guidance: {rule}");
    }
    assert!(!guidance.contains("at most 4 steps covering only the site clear, the sealed stone basin floor and the first rim course"), "stale 4-step fountain first batch");
}

// #999: with an 8-step first batch plus a full inline brief the live first action
// still took 21,201ms (> 20,000ms). Output-token volume before the first dispatch
// must be bounded in both guidance and the output schema.
#[test]
fn christmas_tree_first_response_is_minimal_so_first_action_meets_latency_budget() {
    let (h, _) = start("Build a Christmas tree: layered spruce tiers, red and yellow ornaments, a glowing star on top and presents at the base.");
    let p: Value = serde_json::from_str(h.models[0].input["prompt"].as_text().unwrap()).unwrap();
    let guidance = p["architecture_guidance"].as_str().unwrap();
    for rule in ["at most 4 steps", "site clear and the trunk or base", "set thought and reply to null",
        "goal_title of at most 8 words", "omit build_brief or keep it under 240 bytes"] {
        assert!(guidance.contains(rule), "missing first-response latency guidance: {rule}");
    }
    assert!(!guidance.contains("at most 8 steps covering only the site clear, trunk or base"), "stale 8-step tree first batch bound");
    let brief = p["output"]["build_brief"].as_str().unwrap();
    assert!(brief.contains("under 240 bytes") && brief.contains("counts model output time"), "{brief}");
}
fn receipt_with(h: &mut MemoryHost, corr: &str, result: Value) {
    let id = h.actions.iter().rev().find(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,
        "outcome_json":json!({"source":"adapter","result":result}).to_string()}), corr).unwrap();
}
fn tree_place(x: i64, y: i64, block: &str) -> Value {
    json!({"skill":"place","args_json":json!({"x":x,"y":y,"z":8,"block":format!("minecraft:{block}")}).to_string()})
}
fn last_prompt(h: &MemoryHost) -> Value {
    serde_json::from_str(h.models.last().unwrap().input["prompt"].as_text().unwrap()).unwrap()
}
#[test]
fn christmas_tree_never_resends_a_placement_the_adapter_rejected_as_occupied() {
    let (mut h, corr) = start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    decide(&mut h, &corr, json!({"action":tree_place(344, 77, "spruce_log")}));
    assert_eq!(acts(&h), 1);
    receipt_with(&mut h, &corr, json!({"status":"rejected","code":"occupied"}));
    // The identical cell is refused locally: no adapter action, planner told why.
    decide(&mut h, &corr, json!({"action":tree_place(344, 77, "spruce_log")}));
    assert_eq!(acts(&h), 1, "an occupied placement must not be replayed");
    assert!(last_prompt(&h)["plan_validation_errors"].to_string().contains("repeated_occupied_place"));
    // A different cell (or block at a different location) is still allowed.
    decide(&mut h, &corr, json!({"action":tree_place(344, 78, "spruce_log")}));
    assert_eq!(acts(&h), 2);
    // The refusal survives receipt compaction (older receipts keep op/args/code only).
    for y in 79..84 {
        receipt_with(&mut h, &corr, json!({"status":"done","code":"placed"}));
        decide(&mut h, &corr, json!({"action":tree_place(344, y, "spruce_leaves")}));
    }
    // Clearing world work between attempts forgets the local occupied refusal. The SDK fast
    // policy still set the failed identical action aside, so the retry is routed to the planner
    // (never replayed blindly) instead of being refused as a repeated occupied placement.
    receipt_with(&mut h, &corr, json!({"status":"done","code":"placed"}));
    decide(&mut h, &corr, json!({"action":{"skill":"dig","args_json":json!({"x":344,"y":77,"z":8}).to_string()}}));
    receipt_with(&mut h, &corr, json!({"status":"done","code":"dug"}));
    decide(&mut h, &corr, json!({"action":tree_place(344, 77, "spruce_log")}));
    assert!(!last_prompt(&h)["plan_validation_errors"].to_string().contains("repeated_occupied_place"),
        "a cleared cell must not be refused as occupied: {}", last_prompt(&h)["plan_validation_errors"]);
}
#[test]
fn repeated_occupied_placements_end_in_a_terminal_report_not_an_endless_loop() {
    let (mut h, corr) = start("Build a Christmas tree here.");
    decide(&mut h, &corr, json!({"action":tree_place(344, 77, "spruce_log")}));
    receipt_with(&mut h, &corr, json!({"status":"rejected","code":"occupied"}));
    for _ in 0..3 { decide(&mut h, &corr, json!({"action":tree_place(344, 77, "spruce_log")})); }
    assert_eq!(acts(&h), 1);
    assert!(h.actions.iter().any(|a| a.capability == "product.report" && a.args["status"].as_text() == Some("refused")));
}

// #1190: L1 christmas-tree replayed the identical interrupted spruce_log placement until the
// observation deadline expired ("Observation timed out; action not retried").
#[test]
fn christmas_tree_stops_replaying_a_placement_the_adapter_interrupted_twice() {
    let (mut h, corr) = start("Build a Christmas tree here with a spruce trunk, tiered leaves and decorations.");
    let cell = || json!({"action":tree_place(344, 78, "spruce_log")});
    decide(&mut h, &corr, cell());
    assert_eq!(acts(&h), 1);
    receipt_with(&mut h, &corr, json!({"status":"failed","code":"interrupted"}));
    // One interruption can be transient: the identical placement may be retried once.
    decide(&mut h, &corr, cell());
    let after_retry = acts(&h);
    receipt_with(&mut h, &corr, json!({"status":"failed","code":"interrupted"}));
    // Interrupted twice: a third identical replay is refused locally and the planner told why.
    decide(&mut h, &corr, cell());
    assert_eq!(acts(&h), after_retry, "a twice-interrupted placement must not be replayed");
    let errors = last_prompt(&h)["plan_validation_errors"].to_string();
    assert!(errors.contains("repeated_interrupted_place") || errors.contains("SetAside"), "{errors}");
}
