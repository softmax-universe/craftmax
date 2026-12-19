//! Compact sealed fountain geometry; ordinary Actor receipt barriers still apply.
use super::*;
use std::collections::{BTreeSet, VecDeque};

/// Bounded two-layer containment evidence inside the 14x14 audit interior.
/// Unknown cells are openings. A source above the basin must drain into it too.
#[derive(Clone)]
pub(super) struct Basin {
    x: i64, y: i64, z: i64,
    floor: BTreeSet<(i64,i64)>,
    walls: BTreeSet<(i64,i64)>,
    water: BTreeSet<(i64,i64,i64)>,
}
impl Basin {
    pub(super) fn new(x:i64,y:i64,z:i64)->Self { Self { x,y,z,floor:BTreeSet::new(),walls:BTreeSet::new(),water:BTreeSet::new() } }
    fn cells(&self, a:&Value)->Vec<(i64,i64)> {
        let n=|k:&str| a[k].as_i64();
        let (Some(x),Some(z))=(n("x"),n("z")) else { return vec![]; };
        let (x2,z2)=(n("x2").unwrap_or(x),n("z2").unwrap_or(z));
        (x.min(x2).max(self.x-3)..=x.max(x2).min(self.x+10)).flat_map(|x|
            (z.min(z2).max(self.z-3)..=z.max(z2).min(self.z+10)).map(move |z|(x,z))).collect()
    }
    pub(super) fn record(&mut self,op:&str,a:&Value) {
        if op=="actor.assign_program" {
            if a["program"]=="clear_area" { self.record("mc.clear_area", &a["params"]); }
            for step in a["params"]["steps"].as_array().into_iter().flatten() {
                self.record(step["op"].as_str().unwrap_or(""), &step["args"]);
            }
            return;
        }
        if !matches!(op,"mc.place"|"mc.fill_area"|"mc.clear_area"|"mc.dig"|"mc.blueprint") { return; }
        let Some(y)=a["y"].as_i64() else { return; };
        // A blueprint may replace any cell it covers; never credit it, and drop prior evidence there.
        let ext=|k:&str,s:i64| if op=="mc.blueprint" { s+a["size"][k].as_i64().unwrap_or(1)-1 } else { s };
        let y2=if op=="mc.blueprint" { ext("y",y) } else { a["y2"].as_i64().unwrap_or(y) };
        let bp;
        let a=if op=="mc.blueprint" { match (a["x"].as_i64(),a["z"].as_i64()) {
            (Some(x),Some(z)) => { bp=json!({"x":x,"z":z,"x2":ext("x",x),"z2":ext("z",z)}); &bp }
            _ => return } } else { a };
        if matches!(op,"mc.place"|"mc.fill_area") && a["block"]=="minecraft:water" {
            for (x,z) in self.cells(a) {
                for y in y.min(y2).max(self.y+2)..=y.max(y2).min(self.y+11) {
                    self.water.insert((x,y,z));
                }
            }
        }
        // Only known watertight full blocks establish containment, never stairs,
        // slabs, fences, decorations, fluids or a hollow fill's omitted interior.
        let solid=!matches!(op,"mc.clear_area"|"mc.dig"|"mc.blueprint") && a["hollow"]!=true && matches!(a["block"].as_str(),
            Some("minecraft:stone"|"minecraft:stone_bricks"|"minecraft:cracked_stone_bricks"|
                "minecraft:mossy_stone_bricks"|"minecraft:chiseled_stone_bricks"|
                "minecraft:cobblestone"|"minecraft:mossy_cobblestone"|"minecraft:smooth_stone"|
                "minecraft:bricks"|"minecraft:quartz_block"|"minecraft:smooth_quartz"|
                "minecraft:granite"|"minecraft:polished_granite"|"minecraft:diorite"|"minecraft:polished_diorite"|
                "minecraft:andesite"|"minecraft:polished_andesite"|"minecraft:deepslate"|"minecraft:cobbled_deepslate"|
                "minecraft:polished_deepslate"|"minecraft:deepslate_bricks"|"minecraft:deepslate_tiles"|
                "minecraft:nether_bricks"|"minecraft:red_nether_bricks"|"minecraft:sandstone"|"minecraft:smooth_sandstone"|
                "minecraft:red_sandstone"|"minecraft:blackstone"|"minecraft:polished_blackstone"|
                "minecraft:polished_blackstone_bricks"|"minecraft:prismarine"|"minecraft:prismarine_bricks"));
        for cell in self.cells(a) {
            for (layer,set) in [(self.y+1,&mut self.floor),(self.y+2,&mut self.walls)] {
                if y.min(y2)<=layer && y.max(y2)>=layer {
                    if solid { set.insert(cell); } else { set.remove(&cell); }
                }
            }
        }
    }
    pub(super) fn validate(&self,op:&str,a:&Value)->Result<(),String> {
        if op=="actor.assign_program" {
            let mut next=self.clone();
            if a["program"]=="clear_area" { return self.validate("mc.clear_area", &a["params"]); }
            for step in a["params"]["steps"].as_array().into_iter().flatten() {
                let op=step["op"].as_str().unwrap_or("");
                next.validate(op,&step["args"])?;
                next.record(op,&step["args"]);
            }
            return Ok(());
        }
        self.validate_water(op,a)?;
        if !self.water.is_empty() && matches!(op,"mc.place"|"mc.fill_area"|"mc.clear_area"|"mc.dig"|"mc.blueprint") {
            let mut next=self.clone();
            next.record(op,a);
            // Replacing a source does not prove all flowing water has drained.
            // Keep its drainage footprint protected for the current request.
            for &(x,y,z) in &self.water {
                next.validate_water("mc.place",&json!({"x":x,"y":y,"z":z,"block":"minecraft:water"}))
                    .map_err(|_| "fountain_occupied_containment: this change opens a floor or rim protecting placed water; preserve containment for this request".to_string())?;
            }
        }
        Ok(())
    }
    fn validate_water(&self,op:&str,a:&Value)->Result<(),String> {
        if !matches!(op,"mc.place"|"mc.fill_area") || a["block"]!="minecraft:water" { return Ok(()); }
        let mut seen=BTreeSet::new();
        let cells=self.cells(a);
        let replaced: BTreeSet<_> = if a["y"].as_i64().unwrap_or(self.y+2) <= self.y+2 {
            cells.iter().copied().collect()
        } else { BTreeSet::new() };
        let mut queue=VecDeque::from(cells.clone());
        // An elevated spout above a pedestal spills onto all four adjacent columns.
        // Above rim height a perimeter wall column (one with an off-floor neighbour) is no barrier: water lands on the rim top and runs outward. An interior pedestal is fine.
        if a["y"].as_i64().unwrap_or(self.y+2).max(a["y2"].as_i64().unwrap_or(self.y+2)) > self.y+2 {
            for (x,z) in cells {
                for c in [(x,z),(x-1,z),(x+1,z),(x,z-1),(x,z+1)] {
                    if self.walls.contains(&c) && [(c.0-1,c.1),(c.0+1,c.1),(c.0,c.1-1),(c.0,c.1+1)].iter().any(|n| !self.floor.contains(n)) { return Err("fountain_spout_over_rim: elevated water at or beside a rim column spills over the rim top and out of the basin; keep the spout over an interior cell not adjacent to the rim".into()); }
                    queue.push_back(c);
                }
            }
        }
        while let Some((x,z))=queue.pop_front() {
            if !seen.insert((x,z)) || (self.walls.contains(&(x,z)) && !replaced.contains(&(x,z))) { continue; }
            if x<self.x-3 || x>self.x+10 || z<self.z-3 || z>self.z+10 || !self.floor.contains(&(x,z)) {
                return Err("fountain_water_before_sealed_rim: water needs a complete receipt-confirmed stone floor and closed rim around its drainage footprint, not one pedestal or rim strip; build all sides and seal every gap before basin OR spout water".into());
            }
            queue.extend([(x-1,z),(x+1,z),(x,z-1),(x,z+1)]);
        }
        Ok(())
    }
}


/// Gaze ground level for a fountain job; `None` for every other job.
pub(super) fn ground_y(job: &Job) -> Option<i64> {
    let text = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if !text.contains("fountain") { return None; }
    job.command_owner_snapshot.as_ref().and_then(|s| s["looking_at"]["y"].as_i64())
}

/// Execution-boundary recheck (#1217): queued direct water was validated against
/// plan order, but a stone fill may since have been skipped. Re-read receipts.
pub(super) fn recheck_queued(job: &Job, op: &str, args_json: &str) -> Result<(), String> {
    let Some(gy) = ground_y(job) else { return Ok(()); };
    let Ok(args) = serde_json::from_str::<Value>(args_json) else { return Ok(()); };
    let mut calls: Vec<(&str, &Value)> = Vec::new();
    if op == "actor.assign_program" {
        for step in args["params"]["steps"].as_array().into_iter().flatten() {
            calls.push((step["op"].as_str().unwrap_or(""), &step["args"]));
        }
    } else { calls.push((op, &args)); }
    validate_spouts(job, &calls, gy)
}

#[derive(Clone, PartialEq)]
enum Cell { Empty, Block(String) }

/// Water fills starting at `ground_y + 4` or higher (a spout, or an upper tier)
/// need two stone courses under every water cell. Ordered proposals may supply
/// them because dispatch waits for each receipt; historical proposals count only
/// when confirmed. Additive fills skip occupied cells, so the first placement in
/// a cell decides its block until a removal that actually removed something.
pub(super) fn validate_spouts(job: &Job, calls: &[(&str, &Value)], ground_y: i64) -> Result<(), String> {
    // (op, args, confirmed, removes_nothing)
    let mut history: Vec<(String, Value, bool, bool)> = Vec::new();
    for raw in &job.receipts {
        let Ok(row) = serde_json::from_str::<Value>(raw) else { continue; };
        for step in crate::validation::fill_projection(&row).as_array().into_iter().flatten() {
            let op = step["op"].as_str().unwrap_or("").to_owned();
            let none = crate::validation::removed_nothing(&row, &op, step);
            history.push((op, step["args"].clone(), row["superseded"] != true && step["confirmed"] == true, none));
        }
    }
    for (op, args) in calls {
        if matches!(*op, "mc.place" | "mc.fill_area") && args["block"] == "minecraft:water" {
            let c = |k: &str| args[k].as_i64().unwrap_or(0);
            let ext = |k: &str| args[format!("{k}2")].as_i64().unwrap_or_else(|| c(k));
            let y0 = c("y").min(ext("y"));
            let y1 = c("y").max(ext("y"));
            // A vertical water column cannot also contain the stone support
            // required below its upper cells. Ask for horizontal source layers.
            if y1 >= ground_y + 4 && y0 != y1 {
                return Err("fountain_spout_without_pedestal: elevated water must be a horizontal source layer above two stone courses, not a vertical fill".into());
            }
            let (xs, zs) = ((c("x").min(ext("x")), c("x").max(ext("x"))), (c("z").min(ext("z")), c("z").max(ext("z"))));
            // Basin fills sit at the floor layer; only elevated water is checked.
            if args["y"].as_i64().is_some() && y0 >= ground_y + 4 && (xs.1 - xs.0 + 1) * (zs.1 - zs.0 + 1) <= 4096 {
                for x in xs.0..=xs.1 { for z in zs.0..=zs.1 { for py in [y0 - 2, y0 - 1] {
                    if !pedestal_stone(&history, [x, py, z]) {
                        return Err(format!("fountain_spout_without_pedestal: elevated water at y {y0} over {x},{z} needs receipt-confirmed stone at {x},{py},{z}, or an earlier ordered stone step that fills an empty cell; build both pedestal courses under every water cell before spout water"));
                    }
                } } }
            }
        }
        history.push(((*op).into(), (*args).clone(), true, false));
    }
    Ok(())
}
fn pedestal_stone(history: &[(String, Value, bool, bool)], p: [i64; 3]) -> bool {
    let mut cell = Cell::Empty;
    for (op, a, confirmed, removes_nothing) in history {
        if !covers(op, a, p) { continue; }
        if matches!(op.as_str(), "mc.clear_area" | "mc.dig") {
            if *removes_nothing { continue; }
            let filter = a["blocks"].as_array().filter(|b| !b.is_empty());
            if let (Some(blocks), Cell::Block(have)) = (filter, &cell) {
                if !blocks.iter().any(|b| b.as_str() == Some(have)) { continue; }
            }
            cell = Cell::Empty;
            continue;
        }
        let block = a["block"].as_str().unwrap_or("?");
        if matches!(block, "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air") { cell = Cell::Empty; continue; }
        let replaces = op == "mc.fill_area" && a["mode"].as_str() == Some("overwrite");
        if cell == Cell::Empty || replaces {
            if *confirmed { cell = Cell::Block(block.into()); }
            else if !stone_block(block) { cell = Cell::Block(block.into()); }
        }
    }
    matches!(cell, Cell::Block(b) if stone_block(&b))
}
fn stone_block(b: &str) -> bool {
    matches!(b, "minecraft:stone" | "minecraft:stone_bricks" | "minecraft:chiseled_stone_bricks" |
        "minecraft:smooth_stone" | "minecraft:cobblestone" | "minecraft:mossy_stone_bricks" |
        "minecraft:cracked_stone_bricks" | "minecraft:mossy_cobblestone" | "minecraft:polished_andesite" | "minecraft:andesite")
}
fn covers(op: &str, a: &Value, p: [i64;3]) -> bool {
    if !matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig" | "mc.blueprint") { return false; }
    if op == "mc.clear_area" && p[1] <= a["floor_y"].as_i64().unwrap_or(i64::MIN) { return false; }
    let mut interior = true;
    for (i,k) in ["x","y","z"].iter().enumerate() {
        let Some(lo) = a[*k].as_i64() else { return false; };
        let hi = if op == "mc.blueprint" { lo + a["size"][*k].as_i64().unwrap_or(1) - 1 }
            else { a[format!("{k}2")].as_i64().unwrap_or(lo) };
        if p[i] < lo.min(hi) || p[i] > lo.max(hi) { return false; }
        interior &= p[i] > lo.min(hi) && p[i] < lo.max(hi);
    }
    !(a["hollow"] == true && interior)
}

pub(super) fn steps(args: &Value) -> Result<Vec<Value>, HostError> {
    let m = args.as_object().ok_or_else(bad)?;
    if m.len() != 3 || m.keys().any(|k| !["x", "y", "z"].contains(&k.as_str())) { return Err(bad()); }
    // x/z are the basin centre; y is the first layer above confirmed ground.
    let x = integer(m, "x", -29_999_997, 29_999_997)?;
    let y = integer(m, "y", -2048, 2044)?;
    let z = integer(m, "z", -29_999_997, 29_999_997)?;
    let mut steps = Vec::new();
    let mut fill = |x, y, z, x2, z2, block| -> Result<(), HostError> {
        let args = json!({"x":x,"y":y,"z":z,"x2":x2,"y2":y,"z2":z2,"block":block});
        let (op, args) = super::skill(&Step { skill:"fill_area".into(), args_json:args.to_string() })?;
        steps.push(json!({"op":op,"args":args}));
        Ok(())
    };
    let stone = "minecraft:stone_bricks";
    fill(x-3,y,z-3,x+3,z+3,stone)?;
    // Four disjoint strips, never a second solid 7x7 platform or a one-layer
    // hollow fill (which includes both caps and therefore fills every cell).
    fill(x-3,y+1,z-3,x+3,z-3,stone)?;
    fill(x-3,y+1,z+3,x+3,z+3,stone)?;
    fill(x-3,y+1,z-2,x-3,z+2,stone)?;
    fill(x+3,y+1,z-2,x+3,z+2,stone)?;
    fill(x,y+1,z,x,z,stone)?;
    fill(x,y+2,z,x,z,stone)?;
    // Low central spout drains into the basin before reaching the raised rim.
    fill(x,y+3,z,x,z,"minecraft:water")?;
    // Fill the interior, excluding the pedestal. Water is always last.
    fill(x-2,y+1,z-2,x-1,z+2,"minecraft:water")?;
    fill(x+1,y+1,z-2,x+2,z+2,"minecraft:water")?;
    fill(x,y+1,z-2,x,z-1,"minecraft:water")?;
    fill(x,y+1,z+1,x,z+2,"minecraft:water")?;
    Ok(steps)
}
