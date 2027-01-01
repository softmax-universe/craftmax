//! Named-build anchors: deterministic coordinates from remembered build bounds.
use crate::geometry::AXES;
use crate::{HostError, Map, Value, bad, integer, json, world_memory};

pub(super) type Box3 = ([i64; 3], [i64; 3]);

pub(crate) fn valid_name(s: &str) -> bool {
    (1..=32).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}
pub(super) fn bounds_of(name: &str, builds: &[Value]) -> Result<Box3, HostError> {
    if !valid_name(name) { return Err(bad()); }
    builds.iter().rev().find(|b| b["name"].as_str() == Some(name)).and_then(world_memory::bounds).ok_or_else(bad)
}
fn tuple_box(v: &Value) -> Option<Box3> {
    Some(([v[0].as_i64()?, v[1].as_i64()?, v[2].as_i64()?], [v[3].as_i64()?, v[4].as_i64()?, v[5].as_i64()?]))
}
pub(super) fn shell_or_bounds(name: &str, part: Option<&str>, prefer_top: bool, builds: &[Value]) -> Result<Box3, HostError> {
    if !valid_name(name) { return Err(bad()); }
    let build = builds.iter().rev().find(|b| b["name"].as_str() == Some(name)).ok_or_else(bad)?;
    if let Some(pid) = part {
        if let Some(b) = build["shells"].as_array().into_iter().flatten()
            .find(|s| s["id"].as_str() == Some(pid))
            .and_then(|s| tuple_box(&s["bounds"]))
        {
            return Ok(b);
        }
        if let Some(b) = build["parts"].as_array().into_iter().flatten()
            .find(|p| p["id"].as_str() == Some(pid))
            .and_then(|p| tuple_box(&p["b"]))
        {
            return Ok(b);
        }
        return Err(bad());
    }
    if let Some(shells) = build["shells"].as_array().filter(|s| !s.is_empty()) {
        let boxes: Vec<Box3> = shells.iter().filter_map(|s| tuple_box(&s["bounds"])).collect();
        if let Some(&picked) = if prefer_top {
            boxes.iter().max_by_key(|(_, hi)| hi[1])
        } else {
            boxes.iter().min_by_key(|(lo, _)| lo[1])
        } {
            return Ok(picked);
        }
    }
    world_memory::bounds(build).ok_or_else(bad)
}
pub(super) fn coords(v: &Value) -> Result<[i64; 3], HostError> {
    let o = v.as_object().filter(|o| o.len() == 3).ok_or_else(bad)?;
    let mut p = [0; 3];
    for (i, (key, lo, hi)) in AXES.into_iter().enumerate() { p[i] = integer(o, key, lo, hi)?; }
    Ok(p)
}
/// Exactly one of an explicit `{min,max}` box under `key` or a named build `ref`.
pub(super) fn bounds_arg(m: &Map<String, Value>, key: &str, builds: &[Value]) -> Result<Box3, HostError> {
    match (m.get(key), m.get("ref")) {
        (Some(b), None) => {
            let o = b.as_object().filter(|o| o.len() == 2).ok_or_else(bad)?;
            let (lo, hi) = (coords(o.get("min").ok_or_else(bad)?)?, coords(o.get("max").ok_or_else(bad)?)?);
            if (0..3).any(|i| lo[i] > hi[i]) { return Err(bad()); }
            Ok((lo, hi))
        }
        (None, Some(r)) => {
            let name = r.as_str().ok_or_else(bad)?;
            if key == "room_bounds" {
                shell_or_bounds(name, None, false, builds)
            } else {
                bounds_of(name, builds)
            }
        }
        _ => Err(bad()),
    }
}
/// `anchor` faces: north=min z, south=max z, west=min x, east=max x, all at the
/// build's base layer; top/bottom/center use the horizontal center. Exception: for the
/// min-corner skills (`MIN_CORNER`, whose x/z is their min corner) top/bottom default to the
/// ref's min x/z so a stacked story lands flush on the one below. Optional `align`
/// (top/bottom/center only) overrides: `min_corner` = ref's min x/z (cylinder: flush, cx=x+radius);
/// `center` = ref's center, with min-corner skills offset so their footprint is centered on it.
const MIN_CORNER: [&str; 3] = ["hollow_box", "pitched_roof", "perimeter_pattern"];
fn resolve(a: &Value, builds: &[Value], skill: &str, m: &Map<String, Value>) -> Result<[i64; 3], HostError> {
    let o = a.as_object().ok_or_else(bad)?;
    if o.keys().any(|k| !["ref", "part", "face", "align", "dx", "dy", "dz"].contains(&k.as_str())) { return Err(bad()); }
    let ref_name = o.get("ref").and_then(Value::as_str).ok_or_else(bad)?;
    let part = match o.get("part") {
        None => None,
        Some(v) => Some(v.as_str().filter(|s| !s.is_empty() && s.len() <= 64).ok_or_else(bad)?),
    };
    let face = o.get("face").and_then(Value::as_str).ok_or_else(bad)?;
    let (lo, hi) = if part.is_some() || matches!(face, "north" | "south" | "east" | "west" | "bottom" | "top") {
        shell_or_bounds(ref_name, part, face == "top", builds)?
    } else {
        bounds_of(ref_name, builds)?
    };
    let c: [i64; 3] = std::array::from_fn(|i| lo[i] + (hi[i] - lo[i]) / 2);
    let stacked = matches!(face, "top" | "bottom");
    let align = match o.get("align") {
        None => if stacked && MIN_CORNER.contains(&skill) { "min_corner" } else { "default" },
        Some(v) => v.as_str().filter(|s| ["min_corner", "center"].contains(s) && (stacked || face == "center")).ok_or_else(bad)?,
    };
    let mut p = match face {
        "north" => [c[0], lo[1], lo[2]], "south" => [c[0], lo[1], hi[2]],
        "west" => [lo[0], lo[1], c[2]], "east" => [hi[0], lo[1], c[2]],
        "top" => [c[0], hi[1], c[2]], "bottom" => [c[0], lo[1], c[2]], "center" => c,
        _ => return Err(bad()),
    };
    match align {
        "min_corner" => {
            let r = if skill == "cylinder" { integer(m, "radius", 1, 12)? } else { 0 };
            (p[0], p[2]) = (lo[0] + r, lo[2] + r);
        }
        "center" if MIN_CORNER.contains(&skill) => {
            for (i, key) in [(0, "width"), (2, "depth")] { p[i] = c[i] - (integer(m, key, 1, 64)? - 1) / 2; }
        }
        _ => {}
    }
    for (i, key) in ["dx", "dy", "dz"].into_iter().enumerate() {
        if o.contains_key(key) { p[i] += integer(o, key, -4096, 4096)?; }
    }
    for (n, (_, lo, hi)) in p.into_iter().zip(AXES) {
        if !(lo..=hi).contains(&n) { return Err(bad()); }
    }
    Ok(p)
}
/// A point operand: raw `{x,y,z}` or `{anchor:{...}}`.
pub(super) fn point_arg(v: &Value, builds: &[Value]) -> Result<[i64; 3], HostError> {
    match v.get("anchor") {
        Some(a) if v.as_object().is_some_and(|o| o.len() == 1) => resolve(a, builds, "point", &Map::new()),
        Some(_) => Err(bad()),
        None => coords(v),
    }
}
pub(crate) fn anchorable(skill: &str) -> bool {
    matches!(skill, "hollow_box" | "cut_opening" | "stairs" | "pitched_roof" | "perimeter_pattern" | "cylinder" | "place" | "goto" | "dig")
}
/// Replace `anchor` with raw origin coordinates; mixing both is invalid.
pub(crate) fn resolve_origin(skill: &str, m: &Map<String, Value>, builds: &[Value]) -> Result<Map<String, Value>, HostError> {
    let mut out = m.clone();
    let a = out.remove("anchor").ok_or_else(bad)?;
    let keys = if skill == "cylinder" { ["cx", "y", "cz"] } else { ["x", "y", "z"] };
    if keys.iter().any(|k| out.contains_key(*k)) { return Err(bad()); }
    for (k, n) in keys.into_iter().zip(resolve(&a, builds, skill, &out)?) { out.insert(k.into(), json!(n)); }
    Ok(out)
}
