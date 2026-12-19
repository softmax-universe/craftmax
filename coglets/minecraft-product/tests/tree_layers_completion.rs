//! #987/#994: offline completion regressions with scripted receipts, not live Fabric/inference proof.
//! Require full connected narrowing foliage; preserve bounded actor geometry through compaction.
mod common;
use common::MemoryHost;
use craftmax_minecraft_product::{BODY, PLANNER, USER};
use serde_json::{Value, json};
const CORR: &str = "98989898989898989898989898989898";

fn plan(h: &mut MemoryHost, decision: Value) {
    let id = h.models.last().unwrap().id.clone();
    h.event(PLANNER, "model.result", json!({"request_id":id,"decision_json":decision.to_string()}), CORR).unwrap();
}
fn fill(h: &mut MemoryHost, block: &str, lo: [i64; 3], hi: [i64; 3]) {
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
}
fn last_report(h: &MemoryHost) -> Option<String> {
    h.actions.iter().rfind(|a| a.capability == "product.report").and_then(|a| a.args["status"].as_text().map(str::to_owned))
}
fn leaf_tier(h: &mut MemoryHost, y: i64, r: i64) {
    // Four non-overlapping strips around the trunk at (344, 8) so every cardinal direction is covered.
    for (lo, hi) in [([344 - r, y, 8 - r], [344 + r, y, 7]), ([344 - r, y, 9], [344 + r, y, 8 + r]),
        ([344 - r, y, 8], [343, y, 8]), ([345, y, 8], [344 + r, y, 8])] {
        fill(h, "minecraft:spruce_leaves", lo, hi);
    }
}

#[test]
fn christmas_tree_done_claim_requires_layered_foliage_in_all_four_directions() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.",
        "advertised_ops":["mc.place","mc.fill_area","mc.query"]}), CORR).unwrap();
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    // Observed failure: one east-only leaf fill, then a done claim.
    fill(&mut h, "minecraft:spruce_leaves", [345, 78, 8], [346, 78, 8]);
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "lopsided canopy must not settle as answered");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports + 0,
        "no terminal report for a rejected completion claim");
    assert_eq!(h.models.len(), before + 1, "planner must receive tree_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"]["validation_errors"][0]["reason"].as_str().unwrap().contains("tree_incomplete"));
    // Repair: three full tiers (all four directions), then the claim is accepted.
    leaf_tier(&mut h, 78, 2);
    leaf_tier(&mut h, 79, 2);
    leaf_tier(&mut h, 80, 1);
    plan(&mut h, json!({"reply":"The tree is done.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

fn start(intent: &str) -> MemoryHost {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":intent,
        "advertised_ops":["mc.place","mc.fill_area","mc.query","mc.clear_area"]}), CORR).unwrap();
    h
}
fn done(h: &mut MemoryHost, classification: bool) {
    plan(h, json!({"construction_required":classification,"reply":"Done.","disposition":"done"}));
}
#[test]
fn nonconstruction_christmas_tree_question_can_finish_on_first_decision() {
    let mut h = start("What is a Christmas tree?");
    plan(&mut h, json!({"construction_required":false,"reply":"An evergreen decorated for Christmas.","disposition":"done"}));
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
#[test]
fn construction_true_sticks_even_when_done_decision_declares_false() {
    let mut h = start("Build a Christmas tree.");
    fill(&mut h, "minecraft:spruce_log", [344,77,8], [344,80,8]);
    done(&mut h, false);
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
}
#[test]
fn sparse_cardinal_crosses_are_not_full_connected_tiers() {
    for distance in [1, 2] {
        let mut h = start("Build a Christmas tree.");
        fill(&mut h, "minecraft:spruce_log", [344,77,8], [344,80,8]);
        for y in 78..=80 {
            for (dx,dz) in [(distance,0),(-distance,0),(0,distance),(0,-distance)] {
                let pos = [344+dx,y,8+dz];
                fill(&mut h,"minecraft:spruce_leaves",pos,pos);
            }
        }
        done(&mut h,true);
        assert_ne!(last_report(&h).as_deref(),Some("answered"),"sparse cross at distance {distance}");
    }
}
#[test]
fn full_identical_tiers_need_a_narrower_upper_silhouette() {
    let mut h = start("Build a Christmas tree.");
    fill(&mut h,"minecraft:spruce_log",[344,77,8],[344,80,8]);
    for y in 78..=80 { leaf_tier(&mut h,y,2); }
    done(&mut h,true);
    assert_ne!(last_report(&h).as_deref(),Some("answered"));
}
fn actor(h: &mut MemoryHost, tree: bool) {
    let mut steps = vec![];
    let mut add = |block: &str, lo: [i64;3], hi: [i64;3]| steps.push(json!({"skill":"fill_area","args_json":json!({
        "x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"block":block}).to_string()}));
    if tree {
        add("minecraft:spruce_log",[344,77,8],[344,80,8]);
        for (y,r) in [(78,2),(79,2),(80,1)] {
            for (lo,hi) in [([344-r,y,8-r],[344+r,y,7]),([344-r,y,9],[344+r,y,8+r]),
                ([344-r,y,8],[343,y,8]),([345,y,8],[344+r,y,8])] { add("minecraft:spruce_leaves",lo,hi); }
        }
    } else {
        for x in 0..8 { add("minecraft:stone",[x,77,0],[x,77,0]); }
    }
    plan(h,json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"build_plan","args_json":json!({"steps":steps}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(BODY,"body.receipt",json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{
        "status":"done","evidence":{"changed":[{"pos":{"x":344,"y":77,"z":8}}]}}}).to_string()}),CORR).unwrap();
}
#[test]
fn unrelated_compacted_stone_program_cannot_authorize_tree_completion() {
    let mut h = start("Build a Christmas tree.");
    actor(&mut h,false);
    for x in 10..14 { fill(&mut h,"minecraft:stone",[x,77,0],[x,77,0]); }
    done(&mut h,true);
    assert_ne!(last_report(&h).as_deref(),Some("answered"));
}
#[test]
fn valid_tree_actor_program_survives_repeated_compaction() {
    let mut h = start("Build a Christmas tree.");
    actor(&mut h,true);
    for x in 10..16 { fill(&mut h,"minecraft:stone",[x,77,0],[x,77,0]); }
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let row: Value = serde_json::from_str(state["active"]["receipts"][0].as_str().unwrap()).unwrap();
    let args: Value = serde_json::from_str(row["args_json"].as_str().unwrap()).unwrap();
    assert_eq!(args["summarized"],true,"test must cross actor compaction");
    assert_eq!(row["tree_geometry"].as_array().unwrap().len(),13, "retain trunk and all twelve tier strips");
    done(&mut h,true);
    assert_eq!(last_report(&h).as_deref(),Some("answered"));
}

#[test]
fn legacy_actor_summary_without_geometry_is_not_completion_evidence() {
    let mut h = start("Build a Christmas tree.");
    actor(&mut h,true);
    for x in 10..14 { fill(&mut h,"minecraft:stone",[x,77,0],[x,77,0]); }
    let mut state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let mut row: Value = serde_json::from_str(state["active"]["receipts"][0].as_str().unwrap()).unwrap();
    row.as_object_mut().unwrap().remove("tree_geometry");
    state["active"]["receipts"][0] = json!(row.to_string());
    h.files.insert("/data/minecraft-product.json".into(),serde_json::to_vec(&state).unwrap());
    done(&mut h,true);
    assert_ne!(last_report(&h).as_deref(),Some("answered"));
}

// #1051: independent verification refused "tree trunk discontinuous" after a leaf fill
// covered a trunk log. Offline scripted receipts, not live Fabric/inference proof.
#[test]
fn leaf_fill_overwriting_a_trunk_log_is_not_a_contiguous_trunk() {
    let mut h = start("Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.");
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    leaf_tier(&mut h, 78, 2);
    leaf_tier(&mut h, 79, 2);
    leaf_tier(&mut h, 80, 1);
    // Observed failure: an overlapping leaf fill included the central trunk cell at y=79.
    fill(&mut h, "minecraft:spruce_leaves", [342, 79, 8], [346, 79, 8]);
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    done(&mut h, true);
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports);
    assert_eq!(h.models.len(), before + 1, "planner must receive tree_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"]["validation_errors"][0]["reason"].as_str().unwrap().contains("trunk is not contiguous"));
    // Repair: re-place the overwritten log, then the claim is accepted.
    fill(&mut h, "minecraft:spruce_log", [344, 79, 8], [344, 79, 8]);
    done(&mut h, true);
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn overwritten_trunk_endpoints_cannot_shorten_below_four_logs() {
    for y in [77, 80] {
        let mut h = start("Build a Christmas tree.");
        fill(&mut h, "minecraft:spruce_log", [344,77,8], [344,80,8]);
        for (tier, radius) in [(78,2), (79,2), (80,1)] { leaf_tier(&mut h, tier, radius); }
        fill(&mut h, "minecraft:spruce_leaves", [344,y,8], [344,y,8]);
        let before = h.models.len();
        done(&mut h, true);
        assert_eq!(h.models.len(), before + 1, "missing trunk endpoint at y={y} must re-plan");
        assert_ne!(last_report(&h).as_deref(), Some("answered"));
        fill(&mut h, "minecraft:spruce_log", [344,y,8], [344,y,8]);
        done(&mut h, true);
        assert_eq!(last_report(&h).as_deref(), Some("answered"));
    }
}

// #1066: independent verification refused "tree trunk missing" (<4 spruce_log) after the top trunk
// placement was rejected out_of_reach and a three-log trunk plus three tiers was claimed done.
// Offline scripted receipts, not live Fabric/inference proof.
#[test]
fn three_log_trunk_with_unreached_top_log_is_not_completion_evidence() {
    let mut h = start("Build a Christmas tree here with layered spruce leaves, ornaments, a star and presents.");
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 79, 8]);
    // Top log (344,80,8) is rejected out_of_reach: no world change, so it is not trunk evidence.
    plan(&mut h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":344,"y":80,"z":8,"x2":344,"y2":80,"z2":8,"block":"minecraft:spruce_log"}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter",
        "result":{"status":"rejected","code":"out_of_reach","evidence":{"changed":[]}}}).to_string()}), CORR).unwrap();
    for (tier, radius) in [(77, 3), (78, 2), (79, 1)] { leaf_tier(&mut h, tier, radius); }
    let reports = h.actions.iter().filter(|a| a.capability == "product.report").count();
    let before = h.models.len();
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "three logs must not settle as answered");
    assert_eq!(h.actions.iter().filter(|a| a.capability == "product.report").count(), reports);
    assert_eq!(h.models.len(), before + 1, "planner must receive tree_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"]["validation_errors"][0]["reason"].as_str().unwrap().contains("at least four"));
    // Repair: a different action lands the fourth log, so the trunk gate no longer bounces the claim.
    // (The earlier unretried out_of_reach receipt still settles as needs_help, never answered.)
    fill(&mut h, "minecraft:spruce_log", [344, 80, 8], [344, 81, 8]);
    let before = h.models.len();
    done(&mut h, true);
    assert_eq!(h.models.len(), before, "four-log trunk must not be bounced as tree_incomplete");
    assert_eq!(last_report(&h).as_deref(), Some("needs_help"));
}

/// #1043: a later non-tree fill (here a wool band over the lowest tier's east side) removes
/// foliage from the world, so the earlier leaf receipts must not still count toward completion.
fn full_tree(h: &mut MemoryHost) {
    fill(h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    for (y, r) in [(78, 2), (79, 2), (80, 1)] { leaf_tier(h, y, r); }
}
#[test]
fn overwritten_foliage_is_not_counted_toward_a_done_claim() {
    // Baseline: the untouched tree is accepted.
    let mut h = start("Build a Christmas tree.");
    full_tree(&mut h);
    done(&mut h, true);
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
    // Overwriting the whole top tier with ornament wool leaves only two tiers.
    let mut h = start("Build a Christmas tree.");
    full_tree(&mut h);
    fill(&mut h, "minecraft:red_wool", [343, 80, 7], [345, 80, 9]);
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "wool over a tier");
    // Both nested and standalone clearing must invalidate the same receipt geometry.
    for standalone in [false, true] {
    // Clearing the east half of the middle tier breaks the cardinal cross.
    let mut h = start("Build a Christmas tree.");
    full_tree(&mut h);
    let step = json!({"skill":"clear_area","args_json":json!({"x":345,"y":79,"z":6,"x2":346,"y2":79,"z2":10,"floor_y":78}).to_string()});
    let action = if standalone { step.clone() }
        else { json!({"skill":"build_plan","args_json":json!({"steps":[step]}).to_string()}) };
    plan(&mut h, json!({"construction_required":true,"action":action}));
    let id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{
        "status":"done","evidence":{"changed":[{"pos":{"x":345,"y":79,"z":8}}]}}}).to_string()}), CORR).unwrap();
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "cleared half-tier");
    // Repairing the removed foliage restores completion.
    leaf_tier(&mut h, 79, 2);
    done(&mut h, true);
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
    }
}

#[test]
fn foliage_tier_outside_trunk_height_is_not_connected_to_trunk() {
    // #1038: verifier refuses "tree foliage disconnected from trunk" for a tier above/below the trunk span.
    for y in [81, 76] {
        let mut h = start("Build a Christmas tree.");
        fill(&mut h, "minecraft:spruce_log", [344,77,8], [344,80,8]);
        leaf_tier(&mut h, 78, 2);
        leaf_tier(&mut h, 79, 2);
        leaf_tier(&mut h, 80, 1);
        leaf_tier(&mut h, y, 1);
        done(&mut h, true);
        assert_ne!(last_report(&h).as_deref(), Some("answered"), "tier at y={y} outside trunk 77..=80");
    }
}

// #1089: independent verification refused "tree trunk missing" after confirmed mc.dig receipts removed
// trunk logs (the helper dug into its own tree after out_of_reach retries). A dig is not construction,
// but it must invalidate earlier trunk/foliage evidence. Offline scripted receipts, not live Fabric proof.
fn dig(h: &mut MemoryHost, at: [i64; 3]) {
    let args = json!({"x":at[0],"y":at[1],"z":at[2]});
    plan(h, json!({"action":{"skill":"dig","args_json":args.to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":"done","code":"dug","evidence":{"changed":[{"pos":{"x":at[0],"y":at[1],"z":at[2]}}]}}}).to_string()}), CORR).unwrap();
}
#[test]
fn confirmed_dig_of_a_trunk_log_is_not_a_four_log_trunk() {
    let mut h = MemoryHost::default();
    h.event(USER, "user.request", json!({"intent":"Build a Christmas tree.",
        "advertised_ops":["mc.place","mc.fill_area","mc.dig","mc.query"]}), CORR).unwrap();
    full_tree(&mut h);
    dig(&mut h, [344, 80, 8]);
    let before = h.models.len();
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"), "dug trunk top must not settle as answered");
    assert_eq!(h.models.len(), before + 1, "planner must receive tree_incomplete feedback");
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    assert!(state["active"]["validation_errors"][0]["reason"].as_str().unwrap().contains("at least four"));
    // Repair: replant the dug log; the claim is then accepted.
    fill(&mut h, "minecraft:spruce_log", [344, 80, 8], [344, 80, 8]);
    done(&mut h, true);
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}
// #1147: a fill that overwrites a trunk log can commit cells and still end timed_out/failed or `done`
// with skipped cells. Such a receipt is not construction evidence, but its changed cells are real and
// must retire earlier trunk evidence. Driven through the normal receipt writer (no state seeding).
fn partial_fill(h: &mut MemoryHost, block: &str, at: [i64; 3], status: &str, skipped: bool) {
    plan(h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":json!({
        "x":at[0],"y":at[1],"z":at[2],"x2":at[0]+1,"y2":at[1],"z2":at[2],"block":block}).to_string()}}));
    let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
    let mut evidence = json!({"changed":[{"pos":{"x":at[0],"y":at[1],"z":at[2]}}]});
    if skipped { evidence["skipped"] = json!([{"pos":{"x":at[0]+1,"y":at[1],"z":at[2]},"code":"occupied"}]); }
    h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","result":{
        "status":status,"code":"area_partial","evidence":evidence}}).to_string()}), CORR).unwrap();
}
#[test]
fn partial_overwrite_of_a_trunk_log_is_not_a_contiguous_trunk() {
    for (status, skipped) in [("done", true), ("timed_out", false), ("failed", false), ("cancelled", false)] {
        let mut h = start("Build a Christmas tree.");
        full_tree(&mut h);
        partial_fill(&mut h, "minecraft:red_wool", [344, 79, 8], status, skipped);
        // Push the mutation out of the full-receipt window so compaction must preserve it.
        for x in 350..354 { fill(&mut h, "minecraft:red_wool", [x, 77, 8], [x, 77, 8]); }
        done(&mut h, true);
        assert_ne!(last_report(&h).as_deref(), Some("answered"), "{status}/{skipped}: overwritten trunk log");
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(state["active"]["validation_errors"].to_string().contains("trunk is not contiguous"),
            "{status}/{skipped}: {}", state["active"]["validation_errors"]);
    }
}

// #1147 review: companion compaction truncates `changed` to a prefix, so a timed-out clear whose
// retained prefix omits the trunk log must fail closed rather than leave the trunk looking contiguous.
#[test]
fn truncated_partial_clear_fails_closed_for_tree_completion() {
    for op_status in ["timed_out", "failed"] {
        let mut h = start("Build a Christmas tree.");
        full_tree(&mut h);
        plan(&mut h, json!({"construction_required":true,"completion_requirements":[],"action":{"skill":"fill_area","args_json":
            json!({"x":340,"y":77,"z":6,"x2":345,"y2":80,"z2":9,"block":"minecraft:red_wool"}).to_string()}}));
        let id = h.actions.iter().rfind(|a| a.capability == "minecraft.act").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"adapter","truncated":true,"result":{
            "status":op_status,"code":"deadline","evidence":{"truncated":true,"changed":[{"pos":{"x":300,"y":70,"z":0}}]}}}).to_string()}), CORR).unwrap();
        done(&mut h, true);
        assert_ne!(last_report(&h).as_deref(), Some("answered"), "{op_status}");
        let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
        assert!(state["active"]["validation_errors"].to_string().contains("exceeds bounded evidence budget"),
            "{op_status}: {}", state["active"]["validation_errors"]);
    }
}

#[test]
fn equal_radius_tiers_feedback_reports_radii_and_how_to_taper() {
    // #1172: live run rebuilt the top tier at radius 2 (same as the base) and the verifier refused
    // "tree foliage must taper"; the rejection must tell the planner exactly how to repair it.
    let mut h = start("Build a Christmas tree.");
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    for y in 78..=80 { leaf_tier(&mut h, y, 2); }
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("tree_incomplete"), "{reason}");
    assert!(reason.contains("[2, 2, 2]") && reason.contains("shrink the top tier") && reason.contains("mc.clear_area"), "{reason}");
    // Repair per the feedback: clear the outer ring of the top tier (four disjoint strips), leaving radius 1.
    for (lo, hi) in [([342, 80, 6], [346, 80, 6]), ([342, 80, 10], [346, 80, 10]), ([342, 80, 7], [342, 80, 9]), ([346, 80, 7], [346, 80, 9])] {
        let step = json!({"skill":"clear_area","args_json":json!({"x":lo[0],"y":lo[1],"z":lo[2],"x2":hi[0],"y2":hi[1],"z2":hi[2],"floor_y":79}).to_string()});
        plan(&mut h, json!({"construction_required":true,"action":step}));
        let id = h.actions.iter().rfind(|a| a.capability == "actor.assign_program").unwrap().id.clone();
        h.event(BODY, "body.receipt", json!({"action_id":id,"outcome_json":json!({"source":"actor","result":{
            "status":"done","evidence":{"changed":[{"pos":{"x":lo[0],"y":lo[1],"z":lo[2]}}]}}}).to_string()}), CORR).unwrap();
    }
    done(&mut h, true);
    assert_eq!(last_report(&h).as_deref(), Some("answered"));
}

#[test]
fn lopsided_tier_feedback_names_the_exact_cell_to_repair() {
    let mut h = start("Build a Christmas tree.");
    fill(&mut h, "minecraft:spruce_log", [344, 77, 8], [344, 80, 8]);
    leaf_tier(&mut h, 78, 2);
    leaf_tier(&mut h, 79, 2);
    leaf_tier(&mut h, 80, 1);
    fill(&mut h, "minecraft:spruce_leaves", [346, 80, 8], [346, 80, 8]);
    done(&mut h, true);
    assert_ne!(last_report(&h).as_deref(), Some("answered"));
    let state: Value = serde_json::from_slice(&h.files["/data/minecraft-product.json"]).unwrap();
    let reason = state["active"]["validation_errors"][0]["reason"].as_str().unwrap();
    assert!(reason.contains("tree_incomplete") && reason.contains("lopsided rows at y=80") && reason.contains(" at x="), "{reason}");
}
