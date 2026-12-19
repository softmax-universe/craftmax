//! Advisory architectural planning only. No block writes or inferred authority.
use serde_json::{Value, json};
use coglet_guest_rust::HostError;

pub use crate::blueprint::*;
pub use crate::geometry::{Facing, Pos};

pub const SKILLS: [&str; 3] = ["expand_build_brief", "compose_site_plan", "refine_build_details"];
pub const GUIDANCE: &str = concat!(
    "For a new building or composition, choose a cohesive design: include an inline build_brief summary with the first grounded actions batch, or select expand_build_brief (one building) or compose_site_plan (multi-object site) if more planning is useful. A separate planning round is optional. ",
    "Only for edits, repairs or story extensions (not new construction), reuse the observed existing design and proceed directly; do not force expand_build_brief. After a planning skill returns, immediately send up to 32 grounded, cohesive steps for a room, story or roof instead of tiny batches. Never batch steps that depend on unknown query results. ",
    "Use zone_names to name the landmark and secondary structures for the requested site, and dimensions to honor explicit sizes. Choose the scope semantically, not by keyword. Even 'build me a house' and 'make a park' deserve a cohesive plan, not a flat monochrome box. ",
    "Use memory/world remembered build materials and memory/profile preferences as advisory context, not proof of proximity or freshness; honor explicit style, dimensions, materials and no-roof restrictions over defaults. ",
    "Planning can precede ground queries: omit anchor until support is confirmed, then re-run the planning skill with observed x,z,floor_y and facing owner/road. Never invent confirmed floor_y. ",
    "Do not ask aesthetic questionnaires: choose compatible defaults. Brief coordinates are proposals, never visibility, stock or modification authority. Query missing grounding silently before effects. ",
    "For new construction only, follow site order: clear/level the build site first, then site/paths, primary landmark, secondary structures, finishing props. Keep circulation clear and footprints disjoint. For any building on wooded, grassy, or uneven terrain, start with clear_area across the full footprint plus a 2-block margin from floor_y + 1 up above treetops (omitting the blocks filter so trees, leaves, foliage, and terrain humps all clear), or use level_area first if the ground needs flattening, and build the floor/foundation starting at floor_y + 1 with non-overlapping fill_area regions (never pass minecraft:air to fill_area). ",
    "Compose grounded structures with build_plan.steps using hollow_box for disjoint floor/walls/roof (y is floor, height includes floor and roof), then cut_opening for doors/windows and stairs for ascending connections. Omit or skip a floor/roof to preserve an existing story; skip_floor clears only above y. Use single-call atomic place with separate block and state for individual details, not per-property state edits. For terrain and form use path/span (bridges), pitched_roof, cylinder, repeat_line/perimeter_pattern, furnish_wall and step_back; name a build_plan so later steps can anchor to it. Spatial macros still require observed support/clearance and ordinary receipt barriers; proposals grant no world authority. ",
    "Observe the existing building before extending it: query its structure and inspect the footprint, floor/roof heights, enclosed lower room, openings and furniture; remembered coordinates or found:false is not an existing cottage. If the base is absent, re-ground the reference or report the missing base as unfinished; do not invent it or claim an extension succeeded. Never apply new-site clear/level preparation to an extension. Preserve lower-story walls, doors, windows, furniture and floors; clear only new-story volume above the observed roof and only the measured stair opening through each shared floor. Avoid whole-interior vertical clears across several floors. Keep windows in the wall plane and furniture inside the room, outside stair/headroom cells. After stair cuts and furnishing, inspect all three floors for intact enclosure, floors, connected landings and swept headroom; repair damage before claiming done. ",
    "Multi-story requests: build every upper story as its own fresh hollow_box on the existing footprint at a strictly higher y, never by replaying a completed fill, and connect each pair of adjacent floors with continuous stair route per story using build_plan stairs (block *_stairs, clear_headroom true), with connected landings and enough horizontal room for the rise. A straight flight starts one above the lower floor with rise equal to the floor-to-floor distance; if it cannot fit, use connected shorter flights with clear landings rather than crossing walls. Keep two-block standing and swept headroom, an open entry and an exit onto the upper floor. Never scatter isolated single stairs blocks at different heights as stairs: individual placed receipts do not prove a traversable connection. Place beds, tables and other furniture only after the stairs of that story are confirmed, and stairs cells must stay free of furniture. ",
    "Story extension example (relative coordinates, never world authority): after observing an existing 9x9 cottage with floor F and flat roof F+4, keep that roof as the shared first upper floor. Use hollow_box at (X,F+4,Z) and (X,F+8,Z), each width:9, depth:9, height:5, skip_floor:true, wall and roof set to suitable materials. hollow_box height includes BOTH floor and roof: height:5 gives three air blocks and a roof four above the floor, not five. Thus the three walking floors are F, F+4, F+8 and the final roof is F+12. Adapt to the observed footprint and heights; do not compress stories into two-block-high rooms. Build both shells BEFORE cutting stairs so later floors/roofs cannot seal the openings. Only use the following example lane after observing that its entry, exit and entire swept headroom contain no existing furniture, windows, doors or other features to preserve; clear_headroom is destructive, not an observation. If occupied, choose and observe an alternative interior lane (for example Z+2 instead of Z+6), adapt the route, or report the unresolved connection; never clear existing furnishings to fit this example. For each lower floor L in [F,F+4], use build_plan stairs at (X+2,L+1,Z+6), facing:east, rise:4, clear_headroom:true. Reserve the whole lane from X+1 through X+6 at Z+6, including entry, upper exit and swept headroom; the flight must stay INSIDE the walls. A furniture chair made of *_stairs is NOT a floor connection. Keep beds, tables and chairs outside the reserved stair lane, then inspect enclosure and both routes after furnishing. A narrow observed cottage may need a grounded turning stair layout; never copy a straight flight through its wall. ",
    "After the primary shell has confirmed placement receipts, select refine_build_details with missing details assessed from observations and receipts before completion. ",
    "Execute the returned finishing checklist using ordinary installed skills, checking every receipt. A finishing plan is not completion evidence; report unfinished work honestly. ",
    "Latency budget: the owner must see the first world action within 20 seconds. When command_owner_snapshot.looking_at already grounds a small single-object build (bench, fountain, tree, statue), do not select a planning skill first: the first response must dispatch an action, either one silent ground query or the build_plan (complete for small builds; a bounded first batch for multi-layer builds, see below), with the build_brief inline. Reserve planning skills for multi-object sites and later refinement. Model output time counts toward that budget: for a custom multi-layer single-object build (rather than a compact installed recipe) such as a Christmas tree keep the first response's actions batch short, at most 4 steps covering only the site clear and the trunk or base; on that first response set thought and reply to null, give a goal_title of at most 8 words and omit build_brief or keep it under 240 bytes, because every generated token delays the first dispatch (live runs measured 20.3s and 21.2s with 8 steps and a full brief); for a Christmas tree place the glowstone topper immediately after the trunk, before any foliage, as the first step of the next batch after receipts. Then place presents before the canopy and emit the remaining layers, foliage and ornaments in follow-up batches after receipts; never serialize the whole structure before the first dispatch. A fountain is multi-layer too (#996): its first response, when command_owner_snapshot.looking_at grounds the site (#1042), is at most 2 steps dispatched directly with no ground query round (a query costs a full model round trip before the first action): the site clear and the sealed stone basin floor, anchored inside the owner's audit window so local validation never rejects it and costs a second model round; if the gaze is not grounded use one silent ground query instead. Set thought and reply null, a goal_title of at most 8 words and build_brief omitted or under 240 bytes; the first rim course, remaining rim, pedestal, spout and water follow in later batches after receipts, and a first response that serializes the whole fountain misses the first-action budget. The same bound applies to a multi-room or furnished building such as a cottage or house (#988): the first response is either one silent ground query or at most 8 steps covering only the site clear, floor/foundation and first wall course; emit the remaining walls, windows, door, roof and furniture (bed, table, chairs) in follow-up batches after receipts, never one whole-building batch before the first dispatch. ",
    "For a new fountain request: Declare a separate water feature in completion_requirements with the exact minecraft:water ID, alongside the requested stone features, on the first construction decision; do not use [] or a stone-or-water alternative for a water basin. Stone fill receipts prove only stone, not basin water. If water placement is missing, refused, skipped or unconfirmed, continue with grounded water placement/inspection or report the fountain unfinished; never claim done after only clearing and a successful stone fill. Build a fresh fountain with newly placed floor, rim and pedestal plus new water sources at the requested site. An existing fountain is not completion of a new-build request, even if a query shows every requested feature. A query or Stop receipt is not construction evidence; zero-change or skipped placements do not prove fresh construction. Track actual changed blocks in successful adapter receipts across rounds and inspect the result before claiming completion. If existing blocks obstruct the footprint, report the obstruction; do not overwrite or relocate without permission. ",
    "For a small Christmas tree with compatible default materials, prefer build_plan with {tree:{x,y,z}} after grounding the entire 5x5 footprint: x,z is trunk centre and y is confirmed ground+1. This compact core compiles a four-block spruce-log trunk, glowstone topper, two blue-wool presents before the overhang, then three connected spruce-leaf tiers (radii 2,2,1), using disjoint strips that exclude the trunk. Foliage must strictly taper: the top tier's radius must be smaller than the lowest tier's (the independent verifier refuses equal radii), so never widen the top tier to match the lower ones; if it is too wide, clear its outer ring with mc.clear_area rather than refilling. Never fill a solid foliage slab through the trunk or rebuild logs through leaves. The compact recipe avoids long generated action lists and may be the first grounded action; clear obstacles first if needed. It builds the core, presents and red/yellow ornaments outside the radius-one crown: never replace spruce_leaves with ornament wool. For custom trees, attach ornaments to the outside of a tier in observed empty cells, face-adjacent to leaves and at least two blocks above the trunk base; preserve all four cardinal foliage directions at every tier, preserve explicit dimensions/materials, and inspect confirmed receipts before completion. Incompatible requests require custom geometry. ",
    "For a wooden bench, prefer build_plan with {bench:{x,y,z,width,depth,facing,log,planks}} after grounding the complete footprint and clearance; x,y,z is the front-left support block, y is confirmed ground+1, log/planks are Minecraft block resource IDs, width is 2..8, depth 2..4. That installed plan compiles four supports, every seat cell including the rear row, then a separate raised backrest; facing points toward the front and anchor is front-left. Or plan four distinct corner log supports, a complete rectangular plank seat including the rear seat row directly beneath the raised backrest, and a raised plank back along one long edge. The backrest is an additional layer, not a substitute for the rear seat row. Keep the whole bench, backrest included, inside the owner's grounded audit window: from 2 blocks west/north of looking_at.x,z to 6 blocks east and 5 blocks south of it, so the outer window cells stay empty for independent clearance checks; never centre a wide bench on the gaze or let it reach the edge (anchor the front-left support at looking_at.x,z or one block off and facing north so it extends toward +x/+z, width at most 6). Keep supports, seat and back at distinct heights above confirmed ground. Confirm successful placement receipts and inspect the complete seat, back and four supports before claiming completion. ",
    "Bench construction example (relative coordinates, not world authority): for a 3-wide, 3-deep bench let X,Z be the grounded front-left corner and S the confirmed surface height. First place log legs at (X,S+1,Z), (X+2,S+1,Z), (X,S+1,Z+2), (X+2,S+1,Z+2). Then fill the ENTIRE seat rectangle from (X,S+2,Z) through (X+2,S+2,Z+2), inclusive: 9 planks, including all 3 planks at Z+2. Only then add 3 backrest planks from (X,S+3,Z+2) through (X+2,S+3,Z+2). Total 16 blocks = 4 legs + 9 seat + 3 back. Never shorten the seat to Z+1 to avoid the backrest: they occupy different heights. Adapt width, depth, orientation and materials to the request; establish support and clearance for the full footprint before dispatch. After receipts, query the whole footprint and compare every planned layer to observed blocks; repair missing cells before completion. ",
    "For a square fountain (or when shape is unspecified), prefer build_plan with {fountain:{x,y,z}} after observing support and clearance for the whole 7x7 footprint: x,z is the grounded basin centre (normally looking_at.x+3,looking_at.z+3 so the corner is at the gaze) and y is confirmed ground+1. This compiles a sealed stone-brick floor, four raised rim strips, a low pedestal, then spout and basin water, excluding the pedestal. Ordinary Actor receipt barriers apply; inspect the result before completion. The compact recipe is square: round or otherwise incompatible requests require custom geometry, not this recipe. For a custom fountain, seal every side of the water footprint with full stone blocks one layer above a complete stone floor before placing ANY water, including the elevated spout. One pedestal or rim strip is not containment: leave no path from the basin interior through a gap to the outside. Never use a second solid floor or a single-layer hollow fill as the rim: both are solid platforms, not containment. For a fountain, ground the build at the exact authenticated owner gaze target, not a nearby convenient site. Use the first build layer above confirmed ground for a solid sealed stone basin floor beneath every water cell; terrain is not the basin floor. Raise a closed stone rim one layer above the floor, then a central stone pedestal and spout. Make the basin interior large enough to hold at least 8 water blocks at basin floor+1 (prefer a 7x7 outer rim with a 5x5 basin interior, or at minimum a 3x3 water interior around the central pedestal inside a 5x5 outer rim, never pinching interior water corners down to 4 cells). Build the rim as a one-cell-wide perimeter only, not solid strips across the basin. Require a receipt-confirmed closed rim before placing any water; a submitted plan or partial fill receipt does not prove containment. If any rim segment failed or is unobserved, repair and reobserve it first. After the closed rim and all stone work are confirmed, place and receipt-confirm the elevated spout water before filling the basin; do not leave the defining spout pending behind repeated basin fill retries. Keep the whole fountain, rim included, inside the owner's grounded audit window: from 3 blocks west/north of looking_at.x,z to 10 blocks east/south of it and at most 10 blocks above the first build layer, so the outer window cells stay empty for independent clearance checks; never centre a wide rim on the gaze or let it reach the edge (anchor a 7x7 rim's corner at looking_at.x,z or one block off so it extends toward +x/+z, outer width at most 9). Exclude the central pedestal from basin fill regions; split the basin into strips around it. If a basin fill is interrupted with out_of_reach, reposition using observed reachable ground and retry only the remaining unconfirmed water cells, not the same whole fill. Finish stone work before filling all basin interior cells around the pedestal with minecraft:water source blocks. Keep the spout low (1 block above the narrow central pedestal). At basin water level B, build the narrow central pedestal with stone at B and B+1 and place minecraft:water at B+2 as the spout source, not a stone wall, slab or decorative finial. During stone work leave the spout cell empty until water placement. For example (relative geometry, not world authority), with confirmed ground S and grounded centre X,Z, fill stone at (X,S+2,Z) AND (X,S+3,Z) before placing water at (X,S+4,Z); a single stone at S+1 is only the basin floor, not the pedestal. Keep these two pedestal cells out of every basin-water strip and subsequent clearance. Before spout placement compare both pedestal courses against ordered stone steps or confirmed receipt geometry; water area_filled receipts do not establish a pedestal. Keep an unobstructed, face-connected spillway down into the basin from that elevated water source so water never overflows outside the rim into surrounding air; a decorative cap must not isolate the water. Across the follow-up batches (the first response stays bounded, see the latency budget) cover floor, rim, pedestal, basin water and spout, with water last. Confirm successful receipts and inspect both the basin water and the elevated water spout before claiming completion; interrupted or refused water placement is not done."
);

pub fn is_planning(id: &str) -> bool { SKILLS.contains(&id) || matches!(id,"blueprint_plan"|"knowledge_plan") }

/// Normalize advisory input only; these skills never grant block-write authority.
pub fn normalize(id: &str, args: &Value) -> Result<Value, HostError> {
    if id == "blueprint_plan" {
        let bp: Blueprint = serde_json::from_value(args.clone()).map_err(|_|HostError::InvalidArgument)?;
        bp.compile().map_err(|_|HostError::InvalidArgument)?; return Ok(args.clone());
    }
    if id == "knowledge_plan" {
        let m=args.as_object().ok_or(HostError::InvalidArgument)?;
        if m.keys().any(|k| !["item","count"].contains(&k.as_str())) || !super::resource(m.get("item")) {return Err(HostError::InvalidArgument);}
        if let Some(c)=m.get("count") {if !c.as_u64().is_some_and(|n|(1..=4096).contains(&n)) {return Err(HostError::InvalidArgument);}}
        return Ok(args.clone());
    }
    let mut m = args.as_object().cloned().ok_or(HostError::InvalidArgument)?;
    let allowed = if id == "refine_build_details" { &["missing_details"][..] }
        else { &["style", "palette", "anchor", "facing", "interior", "roof", "dimensions", "zone_names"][..] };
    if !is_planning(id) { return Err(HostError::InvalidArgument); }
    m.retain(|k, _| allowed.contains(&k.as_str()));
    for key in ["style", "facing", "roof"] {
        if let Some(v) = m.get_mut(key) {
            let s = v.as_str().filter(|s| !s.trim().is_empty() && !s.chars().any(char::is_control))
                .ok_or(HostError::InvalidArgument)?;
            *v = json!(s.trim().chars().take(128).collect::<String>());
        }
    }
    if m.get("interior").is_some_and(|v| !v.is_boolean()) { return Err(HostError::InvalidArgument); }
    if let Some(p) = m.get_mut("palette") {
        let p = p.as_array_mut().ok_or(HostError::InvalidArgument)?;
        let mut unique = Vec::new();
        for v in p.iter() {
            if !super::resource(Some(v)) { return Err(HostError::InvalidArgument); }
            if !unique.contains(v) { unique.push(v.clone()); }
        }
        if !(1..=12).contains(&unique.len()) { return Err(HostError::InvalidArgument); }
        *p = unique;
    }
    if let Some(a) = m.get_mut("anchor").filter(|v| !v.is_null()) {
        let a = a.as_object_mut().ok_or(HostError::InvalidArgument)?;
        if !a.contains_key("floor_y") {
            if let Some(y) = a.get("y").cloned() { a.insert("floor_y".into(), y); }
        }
        a.retain(|k, _| ["x", "floor_y", "z"].contains(&k.as_str()));
        for (k,lo,hi) in [("x",-29_999_744,29_999_744),("floor_y",-2048,1980),("z",-29_999_744,29_999_744)] { super::integer(a,k,lo,hi)?; }
    }
    if let Some(d) = m.get_mut("dimensions") {
        let d = d.as_object_mut().ok_or(HostError::InvalidArgument)?;
        d.retain(|k, _| ["width", "depth", "height"].contains(&k.as_str()));
        for key in ["width", "depth", "height"] { super::integer(d, key, 3, 64)?; }
    }
    if let Some(names) = m.get("zone_names") {
        let names = names.as_array().ok_or(HostError::InvalidArgument)?;
        if !(4..=7).contains(&names.len()) || names.iter().any(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control))) { return Err(HostError::InvalidArgument); }
    }
    if let Some(d) = m.get("missing_details") {
        let d = d.as_array().ok_or(HostError::InvalidArgument)?;
        if d.len() > 12 || d.iter().any(|v| !v.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 160 && !s.chars().any(char::is_control))) { return Err(HostError::InvalidArgument); }
    }
    Ok(Value::Object(m))
}

pub fn validate(id: &str, args: &Value) -> Result<(), HostError> {
    normalize(id, args).map(|_| ())
}

pub fn plan(id: &str, request: &str, args: &Value, observation: Option<&str>, previous: Option<&Value>) -> Value {
    if matches!(id,"blueprint_plan"|"knowledge_plan") {return deterministic_plan(id,args,observation);}
    let normalized = normalize(id, args).unwrap_or_else(|_| json!({}));
    let args = &normalized;
    let wire: Value = observation.and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
    let data = &wire["params"]["data"];
    let board = &data["blackboard"];
    let preferences = &data["memory"]["profile"]["preferences"];
    let remembered: Vec<Value> = board["recentBuilds"].as_array().into_iter().flatten()
        .rev().take(10).flat_map(|b| b["materials"].as_array().into_iter().flatten()).filter(|v| super::resource(Some(v))).cloned().collect();
    let mut palette = args["palette"].as_array().cloned().unwrap_or_default();
    // Historical material reuse is advisory and bounded, not proof of proximity or freshness.
    // The model may override it
    // for explicit requests, unavailable stock, or incompatible local materials.
    if palette.is_empty() {
        palette = ["minecraft:stone_bricks","minecraft:oak_planks","minecraft:spruce_log","minecraft:dark_oak_stairs","minecraft:glass_pane","minecraft:lantern"].map(|s| json!(s)).to_vec();
        for (i, block) in remembered.iter().take(2).enumerate() {
            if !palette.contains(block) { palette[i] = block.clone(); }
        }
    }
    if id == "refine_build_details" {
        return json!({"kind":"finishing_pass","advisory":true,"brief":previous,
            "assessed_missing_details":args["missing_details"],
            "checklist":["roof overhangs (unless explicitly roofless)","corner pillars","doorway lintel and supported steps; keep 1x2 opening clear","recessed windows with sills/shutters","exterior lanterns and planters","interior crafting, hearth, seating and lighting when requested"],
            "completion_rule":"Only adapter-confirmed details count. Query uncertain shell geometry; never mark this checklist itself as built."});
    }
    let anchor = &args["anchor"];
    let mut brief = json!({"kind":"build_brief","advisory":true,"request":request,
        "style":args.get("style").cloned().or_else(|| preferences.as_array().and_then(|p| p.iter().find(|v| v.is_string()).cloned())).unwrap_or(json!("timber-and-stone vernacular")),
        "silhouette":format!("{}; stone foundation, corner timber pillars, recessed windows, porch/steps and chimney; never a flat monochrome box", args["roof"].as_str().unwrap_or("pitched or stepped roof with one-block overhang")),
        "roof":args.get("roof").cloned().unwrap_or(json!("pitched with overhang")),
        "palette":palette,"palette_roles":["foundation","wall","trim","roof","glass/accent","lighting"],
        "world_palette":remembered.into_iter().take(12).collect::<Vec<_>>(),"profile_preferences":preferences,
        "dimensions":args.get("dimensions").cloned().unwrap_or(json!({"width":9,"depth":11,"height":8})),"anchor":anchor,
        "grounding":"Use confirmed floor_y for foundation; if anchor is null query ground before placement. Face owner or observed road; preserve terrain and nearby builds.",
        "facing":args.get("facing").cloned().unwrap_or(json!("owner or observed road")),
        "doorway":{"width":1,"height":2,"framed":true,"clear":true},
        "exterior":["recessed windows with sills/shutters","porch and steps","lanterns","planters","chimney"],
        "interior":if args["interior"] == false {json!([])} else {json!(["crafting table","hearth","seating","lighting"])},
        "constraints":"Explicit owner requirements override defaults, including no roof. Palette is not stock; coordinates are not permission."});
    if id == "compose_site_plan" {
        let x = anchor["x"].as_i64().unwrap_or(0);
        let z = anchor["z"].as_i64().unwrap_or(0);
        let names = args["zone_names"].as_array().cloned().unwrap_or_else(|| ["centerpiece landmark","sheltered pavilion","garden seating","workshop or picnic shelter","landscaped lookout"].map(|s| json!(s)).to_vec());
        let w = brief["dimensions"]["width"].as_i64().unwrap_or(9);
        let d = brief["dimensions"]["depth"].as_i64().unwrap_or(11);
        // Include one-block overhang in footprints, with six-block circulation gaps.
        let (hx,hz) = (w/2+1,d/2+1);
        let (sx,sz) = (2*hx+7,2*hz+7);
        let offsets = [(0,0),(-sx,-sz),(sx,-sz),(-sx,sz),(sx,sz),(-2*sx,0),(2*sx,0)];
        let zones: Vec<Value> = names.iter().zip(offsets).enumerate().map(|(i,(name,(dx,dz)))| json!({"id":i,"name":name,"primary":i==0,"bounds":{"min":{"x":x+dx-hx,"z":z+dz-hz},"max":{"x":x+dx+hx,"z":z+dz+hz}},"floor_y":anchor["floor_y"],"floor_confirmed":false})).collect();
        let links: Vec<Value> = (1..zones.len()).map(|i| json!([0,i])).collect();
        brief["kind"] = json!("site_plan");
        brief["coordinate_frame"] = json!(if anchor.is_object() { "world proposal at supplied anchor; floor_y values are provisional until support is queried per zone before placement" } else { "relative offsets only; ground and translate before placement" });
        brief["zones"] = json!(zones);
        brief["paths"] = json!({"width":3,"links":links,"routing":"route along the corridors between footprints; plaza around centerpiece; entrances connect to paths, never through another building"});
        brief["lighting"] = json!("lantern rhythm every 6 blocks along paths and at entries");
        brief["landscaping"] = json!("trees, low planting beds and permeable perimeter; preserve terrain and circulation");
        brief["order"] = json!(["site/paths","primary landmark","secondary structures","finishing props"]);
    }
    brief
}

fn deterministic_plan(id:&str,args:&Value,observation:Option<&str>) -> Value {
    if let Err(_) = normalize(id,args) {return json!({"kind":"invalid_plan","advisory":true});}
    let input=crate::knowledge::observation_input(observation);
    if id == "knowledge_plan" {
        return match input {
            Some(i) => json!({"kind":"knowledge_plan","advisory":true,"knowledge":crate::knowledge::vanilla().plan_for(args["item"].as_str().unwrap(),args["count"].as_u64().unwrap_or(1) as u32,&i)}),
            None => json!({"kind":"knowledge_plan","advisory":true,"blocker":{"kind":"observation_required"},"explainGap":"Supply observed inventory; no stock inferred."}),
        };
    }
    let bp:Blueprint=serde_json::from_value(args.clone()).unwrap();
    let compiled=bp.compile().unwrap();
    let mut world=BlueprintWorld::default();
    world.solid_blocks=crate::knowledge::vanilla().blocks.iter().filter(|(_,b)|b.support).map(|(n,_)|n.clone()).collect();
    let wire:Value=observation.and_then(|o|serde_json::from_str(o).ok()).unwrap_or(Value::Null);
    for key in ["near","scan"] {
        for row in wire["params"]["data"][key].as_array().into_iter().flatten() {
            if let (Ok(pos),Some(block))=(serde_json::from_value::<Pos>(row["pos"].clone()),row["block"].as_str()) {
                world.blocks.insert(pos,block.into());
            }
        }
    }
    // Observation of a block is never break permission. Protected mismatches
    // stay out of dig suggestions until an authorized caller supplies mayBreak.
    let order=compiled.placement_order(&world);
    let inventory=input.map(|i|i.inventory).unwrap_or_default();
    json!({"kind":"blueprint_plan","advisory":true,"verify":compiled.verify(&world),"repair":compiled.repair(&world),
        "placement_steps":placement_steps(&order),"unsupported":order.unsupported,
        "shopping_list":compiled.shopping_list(&world,&inventory,&crate::knowledge::vanilla().drops),
        "rule":"Query unknown cells and support; reobserve after digs. Steps are proposals, never authority or completion."})
}
