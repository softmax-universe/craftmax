//! Advisory architectural planning only. No block writes or inferred authority.
use serde_json::{Value, json};
use coglet_guest_rust::HostError;

pub use crate::blueprint::*;
pub use crate::geometry::{Facing, Pos};

pub const SKILLS: [&str; 3] = ["expand_build_brief", "compose_site_plan", "refine_build_details"];
pub const GUIDANCE: &str = concat!(
    "For a new building or composition, choose a cohesive design: include an inline build_brief summary with the first grounded actions batch, or select expand_build_brief (one building) or compose_site_plan (multi-object site) if more planning is useful. A separate planning round is optional. ",
    "Only for edits, repairs or story extensions (not new construction), reuse the observed existing design and proceed directly; do not force expand_build_brief. When adding, resizing (e.g. floor-to-ceiling), or moving windows/openings on a remembered named build, prefer wall_opening with ref (and replace_part when relocating) instead of raw-coordinate cut_opening/fill_area so openings stay flush on the shell wall plane and old openings are restored cleanly. To patch a misplaced window or fixture back into a wall, fill_area(mode=overwrite) can directly replace eligible existing blocks; cut_opening is not required first. An explicit overwrite patch may also refill a cut_opening in the same build_plan, but hollow_box must still precede openings and no fill may seal stair clearance. Retain modification authority and inspect changed/skipped receipts. After a planning skill returns, immediately send up to 32 grounded, cohesive steps for a room, story or roof instead of tiny batches. Never batch steps that depend on unknown query results. ",
    "Use zone_names to name the landmark and secondary structures for the requested site, and dimensions to honor explicit sizes. Choose the scope semantically, not by keyword. Even 'build me a house' and 'make a park' deserve a cohesive plan, not a flat monochrome box. ",
    "Use memory/world remembered build materials and memory/profile preferences as advisory context, not proof of proximity or freshness; honor explicit style, dimensions, materials and no-roof restrictions over defaults. ",
    "Planning can precede ground queries: omit anchor until support is confirmed, then re-run the planning skill with observed x,z,floor_y and facing owner/road. Never invent confirmed floor_y. ",
    "Do not ask aesthetic questionnaires: choose compatible defaults. Brief coordinates are proposals, never visibility, stock or modification authority. Query missing grounding silently before effects. ",
    "For new construction only, follow site order: clear/level the build site first, then site/paths, primary landmark, secondary structures, finishing props. Keep circulation clear and footprints disjoint. For any building on wooded, grassy, or uneven terrain, start with clear_area across the full footprint plus a 2-block margin from floor_y + 1 up above treetops (omitting the blocks filter so trees, leaves, foliage, and terrain humps all clear), or use level_area first if the ground needs flattening, and build the floor/foundation starting at floor_y + 1 with non-overlapping fill_area regions (never pass minecraft:air to fill_area). For underground or buried structures (bunkers, basements, buried tunnels), excavate the exact exterior footprint from open surface ground down to y = structure_floor_y with floor_y = structure_floor_y - 1 using clear_area before placing hollow_box or fill_area, so the floor and outer wall faces are exposed to air rather than buried in solid terrain. When command_owner_snapshot.looking_at.face is horizontal (north, south, east, or west) on a cliff, wall, or pit side for a tunnel, shaft, cave, or wall cut, anchor the opening vertically around looking_at.y (e.g. floor near looking_at.y - 2 or looking_at.y - 1), NOT on top of the hill returned by heightmap. Never use a 4-walled hollow_box to extend an ongoing tunnel, corridor, hallway, or passage (its front and back walls seal the bore and trap excavation behind them): instead excavate the full exterior shell height (from floor_y = shell_floor - 1 through shell_roof, with include_crafted:true if an end wall blocks forward reach) via clear_area, then line floor, left wall, right wall, and roof using 4 disjoint open-ended fill_area strips omitting both ends along the travel axis. ",
    "Compose grounded structures with build_plan.steps using hollow_box for disjoint floor/walls/roof (y is floor, height includes floor and roof), then cut_opening for doors/windows and stairs for ascending connections. Omit or skip a floor/roof to preserve an existing story; skip_floor clears only above y. Use single-call atomic place with separate block and state for individual details, not per-property state edits. For terrain and form use path/span (bridges), pitched_roof, cylinder, repeat_line/perimeter_pattern, furnish_wall and step_back; name a build_plan so later steps can anchor to it. Spatial macros still require observed support/clearance and ordinary receipt barriers; proposals grant no world authority. ",
    "Observe the existing building before extending it: query its structure and inspect the footprint, floor/roof heights, enclosed lower room, openings and furniture; remembered coordinates or found:false is not an existing cottage. If the base is absent, re-ground the reference or report the missing base as unfinished; do not invent it or claim an extension succeeded. Never apply new-site clear/level preparation to an extension. Preserve lower-story walls, doors, windows, furniture and floors; clear only new-story volume above the observed roof and only the measured stair opening through each shared floor. Avoid whole-interior vertical clears across several floors. Keep windows in the wall plane and furniture inside the room, outside stair/headroom cells. After stair cuts and furnishing, inspect all three floors for intact enclosure, floors, connected landings and swept headroom; repair damage before claiming done. ",
    "Multi-story requests: build every upper story as its own fresh hollow_box on the existing footprint at a strictly higher y, never by replaying a completed fill, and connect each pair of adjacent floors with continuous stair route per story using build_plan stairs (block *_stairs, clear_headroom true), with connected landings and enough horizontal room for the rise. A straight flight starts one above the lower floor with rise equal to the floor-to-floor distance; if it cannot fit, use connected shorter flights with clear landings rather than crossing walls: stairs style:auto with room_bounds (the shell {min,max}, walls included) or ref (an earlier hollow_box part_id in this build_plan) picks straight, l_turn or switchback and places the solid landing. Keep two-block standing and swept headroom, an open entry and an exit onto the upper floor. Never scatter isolated single stairs blocks at different heights as stairs: individual placed receipts do not prove a traversable connection. Place beds, tables and other furniture only after the stairs of that story are confirmed, and stairs cells must stay free of furniture. ",
    "Story extension example (relative coordinates, never world authority): after observing an existing 9x9 cottage with floor F and flat roof F+4, keep that roof as the shared first upper floor. Use hollow_box at (X,F+4,Z) and (X,F+8,Z), each width:9, depth:9, height:5, skip_floor:true, wall and roof set to suitable materials. hollow_box height includes BOTH floor and roof: height:5 gives three air blocks and a roof four above the floor, not five. Thus the three walking floors are F, F+4, F+8 and the final roof is F+12. Adapt to the observed footprint and heights; do not compress stories into two-block-high rooms. Build both shells BEFORE cutting stairs so later floors/roofs cannot seal the openings. Only use the following example lane after observing that its entry, exit and entire swept headroom contain no existing furniture, windows, doors or other features to preserve; clear_headroom is destructive, not an observation. If occupied, choose and observe an alternative interior lane (for example Z+2 instead of Z+6), adapt the route, or report the unresolved connection; never clear existing furnishings to fit this example. For each lower floor L in [F,F+4], use build_plan stairs at (X+2,L+1,Z+6), facing:east, rise:4, clear_headroom:true, style:auto, room_bounds:{min:{x:X,y:L,z:Z},max:{x:X+8,y:L+4,z:Z+8}} (or ref that story's hollow_box part_id), so a story too tall or narrow for one straight flight turns inside the walls. Reserve the whole lane from X+1 through X+6 at Z+6, including entry, upper exit and swept headroom; the flight must stay INSIDE the walls. A furniture chair made of *_stairs is NOT a floor connection. Keep beds, tables and chairs outside the reserved stair lane, then inspect enclosure and both routes after furnishing. A narrow observed cottage needs style:auto (turn:left|right to choose the side); never copy a straight flight through its wall. ",
    "After the primary shell has confirmed placement receipts, select refine_build_details with missing details assessed from observations and receipts before completion. Send expand_build_brief or compose_site_plan as a single action; refine_build_details may run alone or alongside read-only queries in actions, never batched with physical/world-mutating actions. ",
    "Execute the returned finishing checklist using ordinary installed skills, checking every receipt. A finishing plan is not completion evidence; report unfinished work honestly. ",
    "Latency budget: the owner must see the first world action within 20 seconds. When command_owner_snapshot.looking_at already grounds a small single-object build, do not select a planning skill first: the first response must dispatch an action, either one silent ground query or a bounded build_plan, with the build_brief inline. Reserve planning skills for multi-object sites and later refinement. Model output time counts toward that budget: for a custom multi-layer build keep the first response's actions batch short, at most 4 steps covering only the site clear and the base or foundation; on that first response set thought and reply to null, give a goal_title of at most 8 words and omit build_brief or keep it under 240 bytes, because every generated token delays the first dispatch. Emit the remaining layers in follow-up batches after receipts; never serialize the whole structure before the first dispatch. The same bound applies to a multi-room or furnished building such as a cottage or house: the first response is either one silent ground query or at most 8 steps covering only the site clear, floor/foundation and first wall course; emit the remaining walls, windows, door, roof and furniture in follow-up batches after receipts, never one whole-building batch before the first dispatch. ",
    "Generic multi-part construction workflow for any requested object or structure (design from the request; no per-object recipes): (1) Ground terrain and clearance once with query(heightmap) over the full footprint plus margin (query(ground) probes only the single column directly under the helper, not an off-center looking_at site); never invent floor_y. (2) Emit one named build_plan composed from generic remixable spatial macros (hollow_box, cut_opening, stairs, pitched_roof, cylinder, path, span, repeat_line, perimeter_pattern, furnish_wall, anchors) with explicit dimensions and materials honored from the request. (3) After execution, check the newest uncompacted adapter_receipts_json first before calling query(voxel_projection): if a matching voxel_projection receipt already sits after the latest block-changing receipt, read its top_view/side_view directly instead of repeating the query; otherwise self-inspect with query(voxel_projection), plus query(can_reach) for multi-story stairs and doorways, to verify roofs, openings, stairs, furnishings and every requested feature against observed blocks; patch only the missing parts, or undo_last if the plan was mis-anchored. Fluids flow: a source falls into open space below it, else spreads sideways. To hold a pool, first close it at the fluid's own y: a full solid block under every fluid cell and, on each of its four sides, a full solid block or another source, so the rim is at the same y as the water, not below it. A raised source spills over its support, so everywhere it can fall and then spread must be inside such a closed basin. Pour only after receipts confirm the basin, then query(voxel_projection) with a margin beyond the rim; fluid beyond the basin is a leak: close the gap or replace the stray source with a solid block, and inspect again. A fresh build needs newly placed blocks confirmed by receipts: a query, an existing object or zero-change placement is not construction evidence. If existing blocks obstruct the footprint, report the obstruction rather than overwriting or relocating without permission. Declare each distinct requested material or feature (including any water or fluid feature) as its own completion requirement. A refused, interrupted or unverified part leaves the build unfinished; report it honestly.",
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
        "grounding":"Confirmed floor_y is the supporting ground block: a floor laid on it fills floor_y + 1, so doors and furniture stand at floor_y + 2. If anchor is null query ground before placement. Face owner or observed road; preserve terrain and nearby builds.",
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
