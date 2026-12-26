//! Bounded spatial macros. These compile proposals, never world authority.
use super::geometry::{AXES, placeable};
use super::{HostError, Map, Value, bad, integer, json};

mod anchor;
mod form;
mod interior;
mod terrain;
pub(crate) use anchor::valid_name;
pub(super) use anchor::{anchorable, resolve_origin};

type Ops = Vec<(&'static str, Value)>;

fn fields(m: &Map<String, Value>, allowed: &[&str]) -> Result<(), HostError> {
    if m.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(bad());
    }
    Ok(())
}
fn flag(m: &Map<String, Value>, key: &str, default: bool) -> Result<bool, HostError> {
    m.get(key)
        .map_or(Ok(default), |v| v.as_bool().ok_or_else(bad))
}
fn origin(m: &Map<String, Value>) -> Result<[i64; 3], HostError> {
    let mut p = [0; 3];
    for (i, (key, lo, hi)) in AXES.into_iter().enumerate() {
        p[i] = integer(m, key, lo, hi)?;
    }
    Ok(p)
}
fn point(p: [i64; 3]) -> Result<(), HostError> {
    for (n, (_, lo, hi)) in p.into_iter().zip(AXES) {
        if !(lo..=hi).contains(&n) {
            return Err(bad());
        }
    }
    Ok(())
}
fn region(a: [i64; 3], b: [i64; 3], cap: i64) -> Result<Value, HostError> {
    point(a)?;
    point(b)?;
    let mut volume = 1_i64;
    for i in 0..3 {
        volume = volume
            .checked_mul((b[i] - a[i]).abs() + 1)
            .ok_or_else(bad)?;
        if volume > cap {
            return Err(bad());
        }
    }
    Ok(json!({"x":a[0],"y":a[1],"z":a[2],"x2":b[0],"y2":b[1],"z2":b[2]}))
}
fn fill(ops: &mut Ops, a: [i64; 3], b: [i64; 3], block: &Value) -> Result<(), HostError> {
    fill_as(ops, a, b, block, None)
}
fn fill_as(
    ops: &mut Ops,
    a: [i64; 3],
    b: [i64; 3],
    block: &Value,
    mode: Option<&str>,
) -> Result<(), HostError> {
    let mut args = region(a, b, 262_144)?;
    args["block"] = block.clone();
    if let Some(mode) = mode {
        args["mode"] = json!(mode);
    }
    ops.push(("mc.fill_area", args));
    Ok(())
}
fn state_arg(m: &Map<String, Value>) -> Result<Option<&Value>, HostError> {
    match m.get("state") {
        None => Ok(None),
        Some(v)
            if v.as_str().is_some_and(|s| {
                !s.is_empty() && s.len() <= 512 && !s.chars().any(char::is_control)
            }) =>
        {
            Ok(Some(v))
        }
        _ => Err(bad()),
    }
}
fn put(ops: &mut Ops, p: [i64; 3], block: &Value, state: Option<&Value>) -> Result<(), HostError> {
    point(p)?;
    let mut args = json!({"x":p[0],"y":p[1],"z":p[2],"block":block});
    if let Some(state) = state {
        args["state"] = state.clone();
    }
    ops.push(("mc.place", args));
    Ok(())
}
fn clear(
    ops: &mut Ops,
    a: [i64; 3],
    b: [i64; 3],
    floor: i64,
    crafted: bool,
    cap: i64,
) -> Result<(), HostError> {
    point([a[0], floor, a[2]])?;
    let mut args = region(a, b, cap)?;
    args["floor_y"] = json!(floor);
    if crafted {
        args["include_crafted"] = json!(true);
    }
    ops.push(("mc.clear_area", args));
    Ok(())
}

pub(super) fn compile(
    name: &str,
    m: &Map<String, Value>,
    builds: &[Value],
) -> Result<Ops, HostError> {
    match name {
        "path" | "span" => return terrain::compile(name, m, builds),
        "pitched_roof" | "cylinder" | "repeat_line" | "perimeter_pattern" => {
            return form::compile(name, m, builds);
        }
        "furnish_wall" | "step_back" => return interior::compile(name, m, builds),
        _ => {}
    }
    let mut ops = Vec::new();
    let [x, y, z] = origin(m)?;
    match name {
        "hollow_box" => {
            fields(
                m,
                &[
                    "x",
                    "y",
                    "z",
                    "width",
                    "depth",
                    "height",
                    "wall",
                    "floor",
                    "roof",
                    "clear_margin",
                    "skip_floor",
                    "skip_roof",
                ],
            )?;
            let w = integer(m, "width", 3, 32)?;
            let d = integer(m, "depth", 3, 32)?;
            let h = integer(m, "height", 3, 12)?;
            for key in ["wall", "floor", "roof"] {
                if (key == "wall" || m.contains_key(key)) && !placeable(m.get(key)) {
                    return Err(bad());
                }
            }
            let floor = !flag(m, "skip_floor", false)? && m.contains_key("floor");
            let roof = !flag(m, "skip_roof", false)? && m.contains_key("roof");
            // y is the floor layer; height is the total exterior height.
            let (x2, z2, top) = (x + w - 1, z + d - 1, y + h - 1);
            region([x, y, z], [x2, top, z2], 262_144)?;
            if m.contains_key("clear_margin") {
                let margin = integer(m, "clear_margin", 0, 2)?;
                clear(
                    &mut ops,
                    [x - margin, if floor { y } else { y + 1 }, z - margin],
                    [x2 + margin, y + h + 2, z2 + margin],
                    if floor { y - 1 } else { y },
                    false,
                    262_144,
                )?;
            }
            if floor {
                fill(&mut ops, [x, y, z], [x2, y, z2], &m["floor"])?;
            }
            // Keep all six regions disjoint, even when floor/roof are skipped.
            fill(&mut ops, [x, y + 1, z], [x2, top - 1, z], &m["wall"])?;
            fill(&mut ops, [x, y + 1, z2], [x2, top - 1, z2], &m["wall"])?;
            fill(
                &mut ops,
                [x, y + 1, z + 1],
                [x, top - 1, z2 - 1],
                &m["wall"],
            )?;
            fill(
                &mut ops,
                [x2, y + 1, z + 1],
                [x2, top - 1, z2 - 1],
                &m["wall"],
            )?;
            if roof {
                fill(&mut ops, [x, top, z], [x2, top, z2], &m["roof"])?;
            }
        }
        "cut_opening" => {
            fields(m, &["x", "y", "z", "x2", "y2", "z2"])?;
            let mut end = [0; 3];
            for (i, (key, lo, hi)) in AXES.into_iter().enumerate() {
                end[i] = integer(m, &format!("{key}2"), lo, hi)?;
            }
            clear(&mut ops, [x, y, z], end, y.min(end[1]) - 1, true, 256)?;
        }
        "stairs" => {
            fields(
                m,
                &["x", "y", "z", "facing", "rise", "block", "clear_headroom"],
            )?;
            let rise = integer(m, "rise", 1, 12)?;
            if !placeable(m.get("block")) || !m["block"].as_str().unwrap().ends_with("_stairs") {
                return Err(bad());
            }
            let facing = m["facing"].as_str().ok_or_else(bad)?;
            let (dx, dz) = match facing {
                "north" => (0, -1),
                "south" => (0, 1),
                "east" => (1, 0),
                "west" => (-1, 0),
                _ => return Err(bad()),
            };
            if flag(m, "clear_headroom", true)? {
                clear(
                    &mut ops,
                    [x - dx, y, z - dz],
                    [x - dx, y + 2, z - dz],
                    y - 1,
                    true,
                    256,
                )?;
                for i in 0..rise {
                    let extra = if i == rise - 1 { 2 } else { 3 };
                    clear(
                        &mut ops,
                        [x + dx * i, y + i, z + dz * i],
                        [x + dx * i, y + i + extra, z + dz * i],
                        y + i - 1,
                        true,
                        256,
                    )?;
                }
                // The final tread sits level with the upper floor. Its exit landing (the next cell
                // along the flight, standing on that floor) needs two clear blocks or the route
                // is not traversable (#1213).
                let top = y + rise - 1;
                clear(
                    &mut ops,
                    [x + dx * rise, top + 1, z + dz * rise],
                    [x + dx * rise, top + 2, z + dz * rise],
                    top,
                    true,
                    256,
                )?;
            }
            for i in 0..rise {
                let p = [x + dx * i, y + i, z + dz * i];
                point(p)?;
                ops.push(("mc.place", json!({"x":p[0],"y":p[1],"z":p[2],"block":m["block"],"state":format!("[facing={facing}]")})));
            }
        }
        _ => return Err(bad()),
    }
    Ok(ops)
}
