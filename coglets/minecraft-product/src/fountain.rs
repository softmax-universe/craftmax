//! Compact stone fountain compiled to ordinary validated Actor steps (#1001).
//! Coordinates are caller-grounded proposals; adapter authority remains unchanged.
//! Layout (floor y, rim/water y+1): sealed floor, one-cell closed rim, central
//! two-block pedestal, then the spout and face-connected spillway before basin
//! filling. All water follows stone; spout-first survives interrupted basin fills.
use super::*;

const BLOCKS: [&str; 5] = ["minecraft:stone_bricks", "minecraft:stone", "minecraft:cobblestone",
    "minecraft:mossy_stone_bricks", "minecraft:smooth_stone"];

pub(super) fn steps(args: &Value) -> Result<Vec<Value>, HostError> {
    let m = args.as_object().ok_or_else(bad)?;
    if m.keys().any(|k| !["x","y","z","size","block"].contains(&k.as_str())) { return Err(bad()); }
    let x = integer(m, "x", -30_000_000, 30_000_000)?;
    let y = integer(m, "y", -2048, 2040)?;
    let z = integer(m, "z", -30_000_000, 30_000_000)?;
    let size = integer(m, "size", 5, 7)?;
    if size != 5 && size != 7 { return Err(bad()); }
    let block = m.get("block").and_then(Value::as_str).filter(|b| BLOCKS.contains(b)).ok_or_else(bad)?;
    let (x2, z2, c) = (x + size - 1, z + size - 1, size / 2);
    let (cx, cz) = (x + c, z + c);
    let mut steps = Vec::new();
    let mut fill = |a: (i64, i64, i64), b: (i64, i64, i64), block: &str| -> Result<(), HostError> {
        let args = json!({"x":a.0,"y":a.1,"z":a.2,"x2":b.0,"y2":b.1,"z2":b.2,"block":block});
        let (op, args) = actor::compile_build_step(&Step { skill: "fill_area".into(), args_json: args.to_string() })?;
        steps.push(json!({"op":op,"args":args}));
        Ok(())
    };
    // Sealed floor beneath every water cell, then a one-cell perimeter rim.
    fill((x, y, z), (x2, y, z2), block)?;
    let r = y + 1;
    fill((x, r, z), (x2, r, z), block)?;
    fill((x, r, z2), (x2, r, z2), block)?;
    fill((x, r, z + 1), (x, r, z2 - 1), block)?;
    fill((x2, r, z + 1), (x2, r, z2 - 1), block)?;
    // Pedestal at water level B=r and B+1; stone is placed before any water.
    fill((cx, r, cz), (cx, r + 1, cz), block)?;
    // Spout first, so interrupted basin filling cannot omit the defining spout.
    let w = "minecraft:water";
    fill((cx, r + 2, cz), (cx, r + 2, cz), w)?;
    fill((cx + 1, r + 1, cz), (cx + 1, r + 2, cz), w)?;
    // Basin interior strips around the pedestal; the pedestal cell is never filled.
    fill((x + 1, r, z + 1), (x2 - 1, r, cz - 1), w)?;
    fill((x + 1, r, cz + 1), (x2 - 1, r, z2 - 1), w)?;
    fill((x + 1, r, cz), (cx - 1, r, cz), w)?;
    fill((cx + 1, r, cz), (x2 - 1, r, cz), w)?;

    Ok(steps)
}
