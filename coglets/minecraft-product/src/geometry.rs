//! Bounded Minecraft geometry and resource argument validation.
use super::{HostError, Map, Value, bad};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
pub struct Pos { pub x: i32, pub y: i32, pub z: i32 }
impl Pos {
    pub fn below(self) -> Self { Self {y:self.y-1,..self} }
    pub fn neighbors(self) -> [Self;6] {
        [Self{x:self.x+1,..self},Self{x:self.x-1,..self},Self{y:self.y+1,..self},self.below(),Self{z:self.z+1,..self},Self{z:self.z-1,..self}]
    }
    pub fn distance(self, q:Self) -> i64 {
        (i64::from(self.x)-i64::from(q.x)).abs() + (i64::from(self.y)-i64::from(q.y)).abs() + (i64::from(self.z)-i64::from(q.z)).abs()
    }
}
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all="snake_case")]
pub enum Facing { #[default] North, East, South, West }
impl Facing {
    pub fn translate(self, anchor:Pos, relative:Pos) -> Result<Pos,String> {
        if [relative.x,relative.y,relative.z].iter().any(|n| !(-4096..=4096).contains(n)) { return Err("relative coordinate out of bounds".into()); }
        let (x,z) = match self { Self::North => (relative.x,relative.z), Self::East => (-relative.z,relative.x), Self::South => (-relative.x,-relative.z), Self::West => (relative.z,-relative.x) };
        let p = Pos{x:anchor.x.checked_add(x).ok_or("coordinate overflow")?,y:anchor.y.checked_add(relative.y).ok_or("coordinate overflow")?,z:anchor.z.checked_add(z).ok_or("coordinate overflow")?};
        if !(-30_000_000..=30_000_000).contains(&p.x) || !(-30_000_000..=30_000_000).contains(&p.z) || !(-2048..=2047).contains(&p.y) { return Err("world coordinate out of bounds".into()); }
        Ok(p)
    }
}

pub(super) fn resource(v: Option<&Value>) -> bool {
    v.and_then(Value::as_str).is_some_and(|s| {
        let mut parts = s.split(':');
        let (Some(ns), Some(path), None) = (parts.next(), parts.next(), parts.next()) else {
            return false;
        };
        !ns.is_empty()
            && !path.is_empty()
            && s.len() <= 128
            && ns
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.-".contains(&b))
            && path
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
    })
}
pub(super) fn spawn_entity(args: &Map<String, Value>) -> Result<(), HostError> {
    const ANIMALS: &[&str] = &["sheep", "cow", "pig", "chicken", "rabbit", "horse", "donkey", "turtle", "fox", "cat", "wolf", "parrot", "bee", "axolotl", "goat", "camel", "llama", "dolphin", "frog"];
    if !args.get("entity").and_then(Value::as_str).is_some_and(|s| ANIMALS.contains(&s)) {
        return Err(bad());
    }
    integer(args, "count", 1, 8)?;
    for (key, low, high) in AXES { integer(args, key, low, high)?; }
    Ok(())
}

pub(super) const AXES: [(&str, i64, i64); 3] = [
    ("x", -30_000_000, 30_000_000),
    ("y", -2048, 2047),
    ("z", -30_000_000, 30_000_000),
];

pub(super) fn integer(args: &Map<String, Value>, key: &str, low: i64, high: i64) -> Result<i64, HostError> {
    args.get(key)
        .and_then(Value::as_i64)
        .filter(|n| (low..=high).contains(n))
        .ok_or_else(bad)
}

pub(super) fn area(skill: &str, args: &Map<String, Value>) -> Result<(), HostError> {
    // The wire receipt can represent at most 96 cells. The adapter may
    // advertise a smaller limit and still checks the geometry and every effect.
    const MAX_CELLS: i64 = 96;
    let mut volume = 1;
    let mut extents = [0; 3];
    for (i, (key, low, high)) in AXES.into_iter().enumerate() {
        let start = integer(args, key, low, high)?;
        let extent = if skill == "blueprint" {
            let size = args
                .get("size")
                .and_then(Value::as_object)
                .ok_or_else(bad)?;
            if size.len() != 3 {
                return Err(bad());
            }
            let extent = integer(size, key, 1, MAX_CELLS)?;
            if start + extent - 1 > high {
                return Err(bad());
            }
            extent
        } else {
            let end = integer(args, ["x2", "y2", "z2"][i], low, high)?;
            (end - start).abs() + 1
        };
        extents[i] = extent;
        volume *= extent;
        if volume > MAX_CELLS {
            return Err(bad());
        }
    }
    let valid = match skill {
        "fill_area" => {
            resource(args.get("block")) && args.get("hollow").is_none_or(Value::is_boolean)
        }
        "clear_area" => {
            integer(args, "floor_y", -2048, 2047)?;
            args.get("blocks").is_none_or(|blocks| {
                blocks.as_array().is_some_and(|blocks| {
                    (1..=16).contains(&blocks.len())
                        && blocks
                            .iter()
                            .enumerate()
                            .all(|(i, block)| resource(Some(block)) && !blocks[..i].contains(block))
                })
            })
        }
        "blueprint" => {
            resource(args.get("block"))
                && match args.get("shape").and_then(Value::as_str) {
                    Some("floor") => extents[1] == 1,
                    Some("wall") => extents[2] == 1,
                    Some("pillar") => extents[0] == 1 && extents[2] == 1,
                    Some("hut") => true,
                    _ => false,
                }
        }
        _ => false,
    };
    valid.then_some(()).ok_or_else(bad)
}

