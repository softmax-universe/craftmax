//! Deterministic, bounded Minecraft blueprint compilation. Plans are not authority.
//! Ported from coworld-minecraft bot/blueprint/format.js (see README provenance).
use crate::geometry::{Facing, Pos};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

pub const MAX_CELLS: usize = 6000;
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Blueprint {
    pub name: String,
    pub anchor: Pos,
    #[serde(default)]
    pub facing: Facing,
    #[serde(default)]
    pub clear: Vec<Volume>,
    #[serde(default)]
    pub place: Vec<Placement>,
    #[serde(default)]
    pub openings: Vec<Pos>,
    #[serde(default)]
    pub keep: Vec<Pos>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Volume {
    #[serde(alias = "box")]
    pub bounds: [i32; 6],
}
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Placement {
    pub block: String,
    pub at: Option<Pos>,
    #[serde(alias = "box")]
    pub bounds: Option<[i32; 6]>,
    #[serde(default)]
    pub hollow: Hollow,
    #[serde(default)]
    pub soft: bool,
    #[serde(default, rename = "override")]
    pub replace: bool,
    #[serde(default)]
    pub accept: Vec<String>,
}
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Hollow {
    #[default]
    Solid,
    Shell,
    Sides,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Cell {
    pub pos: Pos,
    pub block: String,
    pub soft: bool,
    pub accept: Vec<String>,
}
impl Cell {
    pub fn is_air(&self) -> bool {
        self.block == "minecraft:air"
    }
    pub fn satisfies(&self, got: &str) -> bool {
        self.block == got
            || self.accept.iter().any(|n| n == got)
            || (self.is_air() && air(got))
            || (self.soft && !self.is_air() && full_cube(got))
    }
}
#[derive(Clone, Debug)]
pub struct CompiledBlueprint {
    pub anchor: Pos,
    pub cells: BTreeMap<Pos, Cell>,
    pub clear: BTreeSet<Pos>,
    pub keep: BTreeSet<Pos>,
}
/// Observed cells only. Absence means unknown, never air, support or permission.
#[derive(Clone, Debug, Default)]
pub struct BlueprintWorld {
    pub blocks: BTreeMap<Pos, String>,
    pub breakable: BTreeSet<Pos>,
    /// Full collision cubes reported by the caller's version-matched registry.
    pub solid_blocks: BTreeSet<String>,
}
impl BlueprintWorld {
    pub fn name(&self, p: Pos) -> Option<&str> {
        self.blocks.get(&p).map(String::as_str)
    }
    pub fn solid(&self, p: Pos) -> bool {
        self.name(p)
            .is_some_and(|b| self.solid_blocks.contains(b) && supports(b))
    }
    fn satisfies(&self, c: &Cell, n: &str) -> bool {
        c.block == n
            || c.accept.iter().any(|b| b == n)
            || (c.is_air() && air(n))
            || (c.soft && !c.is_air() && self.solid_blocks.contains(n) && full_cube(n))
    }
}
pub fn air(n: &str) -> bool {
    matches!(
        n,
        "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
    )
}
fn supports(n: &str) -> bool {
    crate::knowledge::vanilla()
        .blocks
        .get(n)
        .is_some_and(|b| b.support)
}
fn full_cube(n: &str) -> bool {
    crate::knowledge::vanilla()
        .blocks
        .get(n)
        .is_some_and(|b| b.full && b.support)
}
fn gravity(n: &str) -> bool {
    crate::knowledge::vanilla()
        .blocks
        .get(n)
        .is_some_and(|b| b.gravity)
}
fn placeable(n: &str) -> bool {
    crate::resource(Some(&serde_json::json!(n)))
        && crate::knowledge::vanilla().blocks.contains_key(n)
        && !air(n)
        && !matches!(
            n,
            "minecraft:bedrock"
                | "minecraft:barrier"
                | "minecraft:spawner"
                | "minecraft:trial_spawner"
                | "minecraft:command_block"
                | "minecraft:chain_command_block"
                | "minecraft:repeating_command_block"
                | "minecraft:structure_block"
                | "minecraft:jigsaw"
                | "minecraft:tnt"
                | "minecraft:lava"
                | "minecraft:water"
                | "minecraft:fire"
                | "minecraft:soul_fire"
                | "minecraft:end_portal"
                | "minecraft:end_portal_frame"
                | "minecraft:nether_portal"
                | "minecraft:light"
        )
}
fn volume(b: [i32; 6], budget: &mut usize) -> Result<Vec<Pos>, String> {
    if b.iter().any(|n| !(-4096..=4096).contains(n)) {
        return Err("relative coordinate out of bounds".into());
    }
    let lo = [b[0].min(b[3]), b[1].min(b[4]), b[2].min(b[5])];
    let hi = [b[0].max(b[3]), b[1].max(b[4]), b[2].max(b[5])];
    let count: i64 = (0..3).map(|i| i64::from(hi[i] - lo[i] + 1)).product();
    if count > MAX_CELLS.saturating_sub(*budget) as i64 {
        return Err("blueprint exceeds 6000 expanded cells".into());
    }
    *budget += count as usize;
    let mut out = Vec::new();
    for x in lo[0]..=hi[0] {
        for y in lo[1]..=hi[1] {
            for z in lo[2]..=hi[2] {
                out.push(Pos { x, y, z });
            }
        }
    }
    Ok(out)
}
impl Blueprint {
    pub fn compile(&self) -> Result<CompiledBlueprint, String> {
        if self.name.is_empty() || self.name.len() > 60 || self.name.chars().any(char::is_control) {
            return Err("invalid blueprint name".into());
        }
        let mut ex = CompiledBlueprint {
            anchor: self.anchor,
            cells: BTreeMap::new(),
            clear: BTreeSet::new(),
            keep: BTreeSet::new(),
        };
        let mut budget = self
            .keep
            .len()
            .checked_add(self.openings.len())
            .filter(|n| *n <= MAX_CELLS)
            .ok_or("too many cells")?;
        let absolute = |p: Pos| self.facing.translate(self.anchor, p);
        for p in &self.keep {
            ex.keep.insert(absolute(*p)?);
        }
        for v in &self.clear {
            for p in volume(v.bounds, &mut budget)? {
                let p = absolute(p)?;
                if !ex.keep.contains(&p) {
                    ex.clear.insert(p);
                    ex.cells.insert(
                        p,
                        Cell {
                            pos: p,
                            block: "minecraft:air".into(),
                            soft: false,
                            accept: vec![],
                        },
                    );
                }
            }
        }
        for e in &self.place {
            if !placeable(&e.block) || e.accept.len() > 16 || e.accept.iter().any(|b| !placeable(b))
            {
                return Err(
                    "invalid or unsupported block (fluids require separate bucket operations)"
                        .into(),
                );
            }
            let (points, b) = match (e.at, e.bounds) {
                (Some(p), None) => (volume([p.x, p.y, p.z, p.x, p.y, p.z], &mut budget)?, None),
                (None, Some(b)) => (volume(b, &mut budget)?, Some(b)),
                _ => return Err("place requires exactly one of at or bounds".into()),
            };
            for p in points {
                if let Some(b) = b {
                    let side = p.x == b[0].min(b[3])
                        || p.x == b[0].max(b[3])
                        || p.z == b[2].min(b[5])
                        || p.z == b[2].max(b[5]);
                    let cap = p.y == b[1].min(b[4]) || p.y == b[1].max(b[4]);
                    if matches!(e.hollow, Hollow::Sides) && !side
                        || matches!(e.hollow, Hollow::Shell) && !side && !cap
                    {
                        continue;
                    }
                }
                let p = absolute(p)?;
                if ex.keep.contains(&p) {
                    return Err("placement overwrites kept block".into());
                }
                if ex
                    .cells
                    .get(&p)
                    .is_some_and(|c| !c.is_air() && c.block != e.block)
                    && !e.replace
                {
                    return Err("conflicting placement needs override".into());
                }
                ex.cells.insert(
                    p,
                    Cell {
                        pos: p,
                        block: e.block.clone(),
                        soft: e.soft,
                        accept: e.accept.clone(),
                    },
                );
            }
        }
        for p in &self.openings {
            let p = absolute(*p)?;
            if ex.keep.contains(&p) {
                return Err("opening overwrites kept block".into());
            }
            ex.clear.insert(p);
            ex.cells.insert(
                p,
                Cell {
                    pos: p,
                    block: "minecraft:air".into(),
                    soft: false,
                    accept: vec![],
                },
            );
        }
        if ex.cells.is_empty() {
            return Err("blueprint has no cells".into());
        }
        for axis in [|p: Pos| p.x, |p: Pos| p.y, |p: Pos| p.z] {
            let min = ex.cells.keys().map(|p| axis(*p)).min().unwrap();
            let max = ex.cells.keys().map(|p| axis(*p)).max().unwrap();
            if max - min + 1 > 40 {
                return Err("blueprint extent exceeds 40".into());
            }
        }
        if !ex.find_floating().is_empty() {
            return Err("floating placement: no support chain".into());
        }
        Ok(ex)
    }
}
impl CompiledBlueprint {
    /// Static support-chain BFS, matching upstream ground/keep/cavity seeds.
    /// Outside-ground seeds are proposals, not proof: placement_order rechecks the world.
    pub fn find_floating(&self) -> Vec<Pos> {
        let placed: BTreeMap<_, _> = self.cells.iter().filter(|(_, c)| !c.is_air()).collect();
        let Some(min_y) = placed.keys().map(|p| p.y).min() else {
            return vec![];
        };
        let outside = |p: Pos| !self.cells.contains_key(&p) && !self.keep.contains(&p);
        let mut reached = BTreeSet::new();
        let mut queue = VecDeque::new();
        for (p, _) in &placed {
            let neighbors = p.neighbors();
            let grounded = p.y == min_y && (outside(p.below()) || self.keep.contains(&p.below()));
            let kept = neighbors.iter().any(|q| self.keep.contains(q));
            let lining = neighbors.iter().any(|q| self.clear.contains(q))
                && neighbors.iter().any(|q| outside(*q));
            if grounded || kept || lining {
                reached.insert(**p);
                queue.push_back(**p);
            }
        }
        while let Some(p) = queue.pop_front() {
            if !supports(&self.cells[&p].block) {
                continue;
            }
            for q in p.neighbors() {
                if placed.contains_key(&q) && reached.insert(q) {
                    queue.push_back(q);
                }
            }
        }
        placed
            .keys()
            .filter(|p| !reached.contains(*p))
            .map(|p| **p)
            .collect()
    }
    pub fn verify(&self, world: &BlueprintWorld) -> Verification {
        let mut v = Verification {
            total: self.cells.len(),
            ..Default::default()
        };
        for c in self.cells.values() {
            match world.name(c.pos) {
                None => v.unknown.push(c.pos),
                Some(n) if world.satisfies(c, n) => v.correct += 1,
                Some(n) if !c.is_air() && air(n) => v.missing.push(c.pos),
                Some(n) => v.wrong.push(Mismatch {
                    cell: c.pos,
                    got: n.into(),
                    want: c.block.clone(),
                }),
            }
        }
        v.done = v.correct == v.total;
        v
    }
    /// Target only observed mismatches. Unknown/protected cells cannot become writes.
    /// Replacement digs are barriers: observe again before placing into their cells.
    pub fn repair(&self, world: &BlueprintWorld) -> Repair {
        let v = self.verify(world);
        let mut r = Repair {
            unknown: v.unknown,
            ..Default::default()
        };
        for w in v.wrong {
            if world.breakable.contains(&w.cell) {
                r.dig.push(w);
            } else {
                r.protected.push(w.cell);
            }
        }
        r.dig
            .sort_by_key(|w| (-w.cell.y, w.cell.distance(self.anchor), w.cell));
        let order = self.placement_order(world);
        r.place = order
            .place
            .into_iter()
            .filter(|c| v.missing.contains(&c.pos))
            .collect();
        r.unsupported = order.unsupported;
        r
    }
    pub fn placement_order(&self, world: &BlueprintWorld) -> PlacementOrder {
        let mut pending: Vec<_> = self
            .cells
            .values()
            .filter(|c| !c.is_air() && !world.name(c.pos).is_some_and(|n| world.satisfies(c, n)))
            .cloned()
            .collect();
        pending.sort_by_key(|c| (c.pos.y, c.pos.distance(self.anchor), c.pos));
        let targets: BTreeSet<_> = pending.iter().map(|c| c.pos).collect();
        // Simulate clearing first; an obstruction or a future target cannot support a placement.
        let mut solid: BTreeSet<_> = world
            .blocks
            .keys()
            .filter(|p| {
                world.solid(**p)
                    && !targets.contains(*p)
                    && (!self.clear.contains(*p)
                        || self.cells.get(*p).is_some_and(|c| {
                            world.name(**p).is_some_and(|n| world.satisfies(c, n))
                        }))
            })
            .copied()
            .collect();
        let mut out = PlacementOrder::default();
        loop {
            let before = pending.len();
            let mut next = vec![];
            for c in pending {
                // Wrong blocks must be dug and reobserved, never optimistically replaced.
                let open = world.name(c.pos).is_some_and(air);
                if open
                    && (if gravity(&c.block) {
                        solid.contains(&c.pos.below())
                    } else {
                        c.pos.neighbors().iter().any(|q| solid.contains(q))
                    })
                {
                    if supports(&c.block) {
                        solid.insert(c.pos);
                    }
                    out.place.push(c);
                } else {
                    next.push(c);
                }
            }
            pending = next;
            if pending.len() == before {
                break;
            }
        }
        out.unsupported = pending.into_iter().map(|c| c.pos).collect();
        out
    }
    pub fn shopping_list(
        &self,
        world: &BlueprintWorld,
        inv: &BTreeMap<String, u32>,
        drops: &BTreeMap<String, String>,
    ) -> ShoppingList {
        let mut s = ShoppingList::default();
        for c in self.cells.values() {
            if !c.is_air() && !world.name(c.pos).is_some_and(|n| world.satisfies(c, n)) {
                *s.needs.entry(c.block.clone()).or_default() += 1;
            }
            // Credit only a real authorized dig, not a correctly satisfied soft/override cell.
            if self.clear.contains(&c.pos) && world.breakable.contains(&c.pos) {
                if let Some(n) = world.name(c.pos).filter(|n| !world.satisfies(c, n)) {
                    if let Some(d) = drops.get(n) {
                        *s.credit.entry(d.clone()).or_default() += 1;
                    }
                }
            }
        }
        for (b, n) in &s.needs {
            let have = *inv.get(b).unwrap_or(&0);
            let credit = *s.credit.get(b).unwrap_or(&0);
            let missing = n.saturating_sub(have);
            let after = missing.saturating_sub(credit);
            s.have.insert(b.clone(), have);
            if missing > 0 {
                s.missing.insert(b.clone(), missing);
            }
            if after > 0 {
                s.after_dig.insert(b.clone(), after);
            }
        }
        s
    }
}
#[derive(Debug, Default, Serialize)]
pub struct Verification {
    pub total: usize,
    pub correct: usize,
    pub done: bool,
    pub missing: Vec<Pos>,
    pub wrong: Vec<Mismatch>,
    pub unknown: Vec<Pos>,
}
#[derive(Debug, Serialize)]
pub struct Mismatch {
    pub cell: Pos,
    pub got: String,
    pub want: String,
}
#[derive(Debug, Default, Serialize)]
pub struct Repair {
    pub dig: Vec<Mismatch>,
    pub place: Vec<Cell>,
    pub protected: Vec<Pos>,
    pub unknown: Vec<Pos>,
    pub unsupported: Vec<Pos>,
}
#[derive(Debug, Default, Serialize)]
pub struct PlacementOrder {
    pub place: Vec<Cell>,
    pub unsupported: Vec<Pos>,
}
#[derive(Debug, Default, Serialize)]
pub struct ShoppingList {
    pub needs: BTreeMap<String, u32>,
    pub have: BTreeMap<String, u32>,
    pub missing: BTreeMap<String, u32>,
    pub credit: BTreeMap<String, u32>,
    pub after_dig: BTreeMap<String, u32>,
}

/// Small single-layer dig boxes (<=3x1x3), top-down, mouth-inward per layer.
/// Never grows a box across an absent/kept cell.
pub fn clear_boxes(cells: &BTreeSet<Pos>, from: Pos) -> Vec<[i32; 6]> {
    let mut pending = cells.clone();
    let mut out = vec![];
    let mut at = from;
    while !pending.is_empty() {
        let y = pending.iter().map(|p| p.y).max().unwrap();
        let p = *pending
            .iter()
            .filter(|p| p.y == y)
            .min_by_key(|p| (p.distance(at), **p))
            .unwrap();
        // Grow toward increasing coordinates only, ensuring every member is requested.
        let mut x2 = p.x;
        while x2 < p.x + 2 && pending.contains(&Pos { x: x2 + 1, ..p }) {
            x2 += 1;
        }
        let mut z2 = p.z;
        while z2 < p.z + 2 && (p.x..=x2).all(|x| pending.contains(&Pos { x, y, z: z2 + 1 })) {
            z2 += 1;
        }
        for x in p.x..=x2 {
            for z in p.z..=z2 {
                pending.remove(&Pos { x, y, z });
            }
        }
        out.push([p.x, y, p.z, x2, y, z2]);
        at = Pos {
            x: (p.x + x2) / 2,
            y,
            z: (p.z + z2) / 2,
        };
    }
    out
}
/// Singles intentionally preserve the validated support ordering. Batching is an
/// optimization, not permission to reorder sideways dependencies.
pub fn placement_steps(order: &PlacementOrder) -> Vec<crate::Step> {
    order
        .place
        .iter()
        .map(|c| crate::Step {
            skill: "place".into(),
            args_json: serde_json::json!({"x":c.pos.x,"y":c.pos.y,"z":c.pos.z,"block":c.block})
                .to_string(),
        })
        .collect()
}
