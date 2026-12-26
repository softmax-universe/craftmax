//! Semantic interior and vantage primitives computed in Rust, not by the model.
use super::anchor::bounds_arg;
use super::{Ops, fields, point};
use crate::geometry::placeable;
use crate::{HostError, Map, Value, bad, integer, json};

pub(super) fn compile(
    name: &str,
    m: &Map<String, Value>,
    builds: &[Value],
) -> Result<Ops, HostError> {
    let mut ops = Vec::new();
    if name == "step_back" {
        fields(m, &["bounds", "ref", "clearance", "side"])?;
        let (lo, hi) = bounds_arg(m, "bounds", builds)?;
        let c = if m.contains_key("clearance") {
            integer(m, "clearance", 1, 8)?
        } else {
            3
        };
        let (cx, cz) = (lo[0] + (hi[0] - lo[0]) / 2, lo[2] + (hi[2] - lo[2]) / 2);
        let p = match m
            .get("side")
            .and_then(Value::as_str)
            .or(if m.contains_key("side") {
                None
            } else {
                Some("south")
            }) {
            Some("south") => [cx, lo[1], hi[2] + c],
            Some("north") => [cx, lo[1], lo[2] - c],
            Some("east") => [hi[0] + c, lo[1], cz],
            Some("west") => [lo[0] - c, lo[1], cz],
            _ => return Err(bad()),
        };
        point(p)?;
        ops.push(("mc.goto", json!({"x":p[0],"y":p[1],"z":p[2],"r":2})));
        return Ok(ops);
    }
    // furnish_wall: bounds include the wall shell; items stand on the floor inside.
    fields(m, &["room_bounds", "ref", "wall", "item", "offset"])?;
    let (lo, hi) = bounds_arg(m, "room_bounds", builds)?;
    if !placeable(m.get("item")) || (0..3).any(|i| hi[i] - lo[i] < 2) {
        return Err(bad());
    }
    let off = if m.contains_key("offset") {
        integer(m, "offset", -64, 64)?
    } else {
        0
    };
    let (cx, cz, y) = (
        lo[0] + (hi[0] - lo[0]) / 2,
        lo[2] + (hi[2] - lo[2]) / 2,
        lo[1] + 1,
    );
    let wall = m.get("wall").and_then(Value::as_str).ok_or_else(bad)?;
    let p = match wall {
        "north" => [cx + off, y, lo[2] + 1],
        "south" => [cx + off, y, hi[2] - 1],
        "west" => [lo[0] + 1, y, cz + off],
        "east" => [hi[0] - 1, y, cz + off],
        "center" => [cx + off, y, cz],
        _ => return Err(bad()),
    };
    if !(lo[0] + 1..hi[0]).contains(&p[0]) || !(lo[2] + 1..hi[2]).contains(&p[2]) {
        return Err(bad());
    }
    point(p)?;
    let mut args = json!({"x":p[0],"y":p[1],"z":p[2],"block":m["item"]});
    if wall != "center" {
        if p[0] == cx && p[2] == cz {
            return Err(bad());
        }
        args["orient"] = json!({"face_toward":{"x":cx,"y":y,"z":cz}});
    }
    ops.push(("mc.place", args));
    Ok(ops)
}
