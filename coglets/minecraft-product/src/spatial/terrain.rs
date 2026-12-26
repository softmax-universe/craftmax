//! Terrain and crossing primitives: flat paths and straight bridges.
use super::anchor::point_arg;
use super::{Ops, clear, fields, fill_as};
use crate::geometry::placeable;
use crate::{HostError, Map, Value, bad, integer};

/// Flat, axis-aligned strip of `width` along a -> b, as an inclusive box.
fn strip(a: [i64; 3], b: [i64; 3], w: i64) -> Result<([i64; 3], [i64; 3]), HostError> {
    if a[1] != b[1] || (a[0] != b[0]) == (a[2] != b[2]) {
        return Err(bad());
    }
    let (along, lat) = if a[0] != b[0] { (0, 2) } else { (2, 0) };
    let half = (w - 1) / 2;
    let (mut lo, mut hi) = (a, a);
    lo[along] = a[along].min(b[along]);
    hi[along] = a[along].max(b[along]);
    lo[lat] = a[lat] - half;
    hi[lat] = a[lat] + (w - 1 - half);
    Ok((lo, hi))
}

pub(super) fn compile(
    name: &str,
    m: &Map<String, Value>,
    builds: &[Value],
) -> Result<Ops, HostError> {
    let mut ops = Vec::new();
    if name == "path" {
        fields(m, &["points", "width", "block", "clear_above"])?;
        let raw = m
            .get("points")
            .and_then(Value::as_array)
            .filter(|p| (2..=16).contains(&p.len()))
            .ok_or_else(bad)?;
        let pts = raw
            .iter()
            .map(|p| point_arg(p, builds))
            .collect::<Result<Vec<_>, _>>()?;
        let w = integer(m, "width", 1, 5)?;
        if !placeable(m.get("block")) {
            return Err(bad());
        }
        let above = if m.contains_key("clear_above") {
            integer(m, "clear_above", 0, 4)?
        } else {
            2
        };
        for pair in pts.windows(2) {
            let (lo, hi) = strip(pair[0], pair[1], w)?;
            if above > 0 {
                clear(
                    &mut ops,
                    [lo[0], lo[1] + 1, lo[2]],
                    [hi[0], lo[1] + above, hi[2]],
                    lo[1],
                    false,
                    262_144,
                )?;
            }
            fill_as(&mut ops, lo, hi, &m["block"], Some("replace_natural"))?;
        }
        return Ok(ops);
    }
    // span: deck + optional rails + optional support piers.
    fields(
        m,
        &[
            "from",
            "to",
            "width",
            "deck",
            "rail",
            "piers_down_to_y",
            "pier_spacing",
        ],
    )?;
    let (a, b) = (
        point_arg(m.get("from").ok_or_else(bad)?, builds)?,
        point_arg(m.get("to").ok_or_else(bad)?, builds)?,
    );
    let w = integer(m, "width", 1, 7)?;
    if !placeable(m.get("deck")) || m.get("rail").is_some_and(|r| !placeable(Some(r)) || w < 3) {
        return Err(bad());
    }
    let (lo, hi) = strip(a, b, w)?;
    let (along, lat) = if a[0] != b[0] { (0, 2) } else { (2, 0) };
    let length = hi[along] - lo[along] + 1;
    if length > 128 {
        return Err(bad());
    }
    fill_as(&mut ops, lo, hi, &m["deck"], Some("replace_natural"))?;
    if let Some(rail) = m.get("rail") {
        for edge in [lo[lat], hi[lat]] {
            let (mut p, mut q) = (lo, hi);
            p[lat] = edge;
            q[lat] = edge;
            p[1] += 1;
            q[1] += 1;
            fill_as(&mut ops, p, q, rail, None)?;
        }
    }
    if m.contains_key("piers_down_to_y") {
        let down = integer(m, "piers_down_to_y", -2048, 2047)?;
        let spacing = if m.contains_key("pier_spacing") {
            integer(m, "pier_spacing", 3, 8)?
        } else {
            4
        };
        if down >= lo[1] {
            return Err(bad());
        }
        let mut at: Vec<i64> = (0..length).step_by(spacing as usize).collect();
        if at.last() != Some(&(length - 1)) {
            at.push(length - 1);
        }
        for k in at {
            let (mut p, mut q) = (lo, hi);
            p[along] = lo[along] + k;
            q[along] = p[along];
            p[1] = down;
            q[1] = lo[1] - 1;
            fill_as(&mut ops, p, q, &m["deck"], Some("replace_natural"))?;
        }
    } else if m.contains_key("pier_spacing") {
        return Err(bad());
    }
    Ok(ops)
}
