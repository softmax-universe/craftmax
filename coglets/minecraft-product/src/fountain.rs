//! Compact sealed fountain geometry; ordinary Actor receipt barriers still apply.
use super::*;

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
