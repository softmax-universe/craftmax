//! Architectural and form primitives with bounded compiled step counts.
use super::anchor::point_arg;
use super::{Ops, fields, fill_as, flag, origin, put, state_arg};
use crate::geometry::{AXES, placeable};
use crate::{HostError, Map, Value, bad, integer, json};

pub(super) fn compile(
    name: &str,
    m: &Map<String, Value>,
    builds: &[Value],
) -> Result<Ops, HostError> {
    let mut ops = Vec::new();
    match name {
        "pitched_roof" => roof(&mut ops, m)?,
        "cylinder" => cylinder(&mut ops, m)?,
        "repeat_line" => {
            fields(m, &["from", "to", "spacing", "block", "state"])?;
            let (a, b) = (
                point_arg(m.get("from").ok_or_else(bad)?, builds)?,
                point_arg(m.get("to").ok_or_else(bad)?, builds)?,
            );
            let spacing = integer(m, "spacing", 1, 16)?;
            if !placeable(m.get("block")) {
                return Err(bad());
            }
            let state = state_arg(m)?;
            let diff: Vec<usize> = (0..3).filter(|&i| a[i] != b[i]).collect();
            if diff.len() > 1 {
                return Err(bad());
            }
            let (axis, len) = diff.first().map_or((0, 0), |&i| (i, (b[i] - a[i]).abs()));
            let sign = if diff.first().is_some_and(|&i| b[i] < a[i]) {
                -1
            } else {
                1
            };
            if len / spacing + 1 > 128 {
                return Err(bad());
            }
            for k in 0..=len / spacing {
                let mut p = a;
                p[axis] += sign * k * spacing;
                put(&mut ops, p, &m["block"], state)?;
            }
        }
        "perimeter_pattern" => {
            fields(
                m,
                &["x", "y", "z", "width", "depth", "spacing", "block", "state"],
            )?;
            let [x, y, z] = origin(m)?;
            let (w, d) = (integer(m, "width", 2, 32)?, integer(m, "depth", 2, 32)?);
            let spacing = integer(m, "spacing", 1, 16)? as usize;
            if !placeable(m.get("block")) {
                return Err(bad());
            }
            let state = state_arg(m)?;
            let mut ring = Vec::new();
            for i in 0..w - 1 {
                ring.push([x + i, y, z]);
            }
            for j in 0..d - 1 {
                ring.push([x + w - 1, y, z + j]);
            }
            for i in 0..w - 1 {
                ring.push([x + w - 1 - i, y, z + d - 1]);
            }
            for j in 0..d - 1 {
                ring.push([x, y, z + d - 1 - j]);
            }
            for p in ring.into_iter().step_by(spacing) {
                put(&mut ops, p, &m["block"], state)?;
            }
        }
        _ => return Err(bad()),
    }
    Ok(ops)
}

/// Stair rows ascend toward the ridge; odd spans get a full-block ridge cap and
/// even spans meet at the stairs. Gable ends are filled under the slope.
/// Steps <= footprint + 1 + 2 * 11, and the footprint is capped at 440.
fn roof(ops: &mut Ops, m: &Map<String, Value>) -> Result<(), HostError> {
    fields(
        m,
        &[
            "x",
            "y",
            "z",
            "width",
            "depth",
            "ridge_axis",
            "stair_block",
            "gable_block",
            "overhang",
        ],
    )?;
    let [x, y, z] = origin(m)?;
    let (w, d) = (integer(m, "width", 3, 20)?, integer(m, "depth", 3, 20)?);
    let o = if m.contains_key("overhang") {
        integer(m, "overhang", 0, 1)?
    } else {
        0
    };
    if (w + 2 * o) * (d + 2 * o) > 440 {
        return Err(bad());
    }
    if !placeable(m.get("stair_block"))
        || !m["stair_block"].as_str().unwrap().ends_with("_stairs")
        || !placeable(m.get("gable_block"))
    {
        return Err(bad());
    }
    let ridge_x = match m.get("ridge_axis").and_then(Value::as_str) {
        Some("x") => true,
        Some("z") => false,
        _ => return Err(bad()),
    };
    let (span, len) = if ridge_x {
        (d + 2 * o, w + 2 * o)
    } else {
        (w + 2 * o, d + 2 * o)
    };
    let (x0, z0) = (x - o, z - o);
    let cell = |i: i64, j: i64, h: i64| {
        if ridge_x {
            [x0 + j, y + h, z0 + i]
        } else {
            [x0 + i, y + h, z0 + j]
        }
    };
    let (low, high) = if ridge_x {
        ("south", "north")
    } else {
        ("east", "west")
    };
    let half = span / 2;
    for i in 0..span {
        let h = i.min(span - 1 - i);
        if span % 2 == 1 && i == half {
            fill_as(
                ops,
                cell(i, 0, h),
                cell(i, len - 1, h),
                &m["gable_block"],
                None,
            )?;
            continue;
        }
        let state = json!(format!("[facing={}]", if i < half { low } else { high }));
        for j in 0..len {
            put(ops, cell(i, j, h), &m["stair_block"], Some(&state))?;
        }
    }
    for j in [o, len - 1 - o] {
        for h in 0.. {
            if h + 1 > span - 2 - h {
                break;
            }
            fill_as(
                ops,
                cell(h + 1, j, h),
                cell(span - 2 - h, j, h),
                &m["gable_block"],
                None,
            )?;
        }
    }
    Ok(())
}

/// Vertical scanline slabs: <= 2r+1 (solid) or <= 2(2r-1)+2 (hollow) steps.
fn cylinder(ops: &mut Ops, m: &Map<String, Value>) -> Result<(), HostError> {
    fields(m, &["cx", "y", "cz", "radius", "height", "block", "hollow"])?;
    let [cx, cz] = [
        integer(m, "cx", AXES[0].1, AXES[0].2)?,
        integer(m, "cz", AXES[2].1, AXES[2].2)?,
    ];
    let y = integer(m, "y", AXES[1].1, AXES[1].2)?;
    let (r, h) = (integer(m, "radius", 1, 12)?, integer(m, "height", 1, 24)?);
    if !placeable(m.get("block")) {
        return Err(bad());
    }
    let hollow = flag(m, "hollow", false)?;
    let reach = |dz: i64, rr: i64| {
        let mut d = 0;
        while (d + 1) * (d + 1) + dz * dz <= rr * rr + rr {
            d += 1;
        }
        d
    };
    for dz in -r..=r {
        let ho = reach(dz, r);
        let row = |a: i64, b: i64| [[a, y, cz + dz], [b, y + h - 1, cz + dz]];
        if !hollow || r == 1 || dz.abs() == r {
            let [a, b] = row(cx - ho, cx + ho);
            fill_as(ops, a, b, &m["block"], None)?;
        } else {
            let hi = reach(dz, r - 1).min(ho - 1);
            let [a, b] = row(cx - ho, cx - hi - 1);
            fill_as(ops, a, b, &m["block"], None)?;
            let [a, b] = row(cx + hi + 1, cx + ho);
            fill_as(ops, a, b, &m["block"], None)?;
        }
    }
    Ok(())
}
