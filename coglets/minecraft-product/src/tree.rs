//! Compact Minecraft tree core: disjoint foliage strips cannot overwrite its trunk.
//! Caller grounds the footprint; ordinary Actor admission and receipts still apply.
use super::*;

pub(super) fn steps(args: &Value) -> Result<Vec<Value>, HostError> {
    let m = args.as_object().ok_or_else(bad)?;
    if m.len() != 3 || m.keys().any(|k| !["x", "y", "z"].contains(&k.as_str())) { return Err(bad()); }
    // x/z is the trunk centre; y is the first layer above confirmed ground.
    let x = integer(m, "x", -29_999_998, 29_999_998)?;
    let y = integer(m, "y", -2048, 2043)?;
    let z = integer(m, "z", -29_999_998, 29_999_998)?;
    let mut steps = Vec::new();
    let mut fill = |x, y, z, x2, y2, z2, block| -> Result<(), HostError> {
        let args = json!({"x":x,"y":y,"z":z,"x2":x2,"y2":y2,"z2":z2,"block":block});
        let (op, args) = super::skill(&Step { skill:"fill_area".into(), args_json:args.to_string() })?;
        steps.push(json!({"op":op,"args":args}));
        Ok(())
    };
    // Topper first, before foliage can obstruct access. Never repair logs through a solid leaf slab.
    fill(x,y,z,x,y+3,z,"minecraft:spruce_log")?;
    fill(x,y+4,z,x,y+4,z,"minecraft:glowstone")?;
    // Presents before the low overhang; all writes remain disjoint.
    fill(x-1,y,z-1,x-1,y,z,"minecraft:blue_wool")?;
    fill(x+1,y,z,x+1,y,z+1,"minecraft:blue_wool")?;
    for (height, r) in [(y+1,2),(y+2,2),(y+3,1)] {
        for (x1,z1,x2,z2) in [(x-r,z-r,x+r,z-1),(x-r,z+1,x+r,z+r),
            (x-r,z,x-1,z),(x+1,z,x+r,z)] {
            fill(x1,height,z1,x2,height,z2,"minecraft:spruce_leaves")?;
        }
    }
    // Ornaments attach to the crown from outside its radius-one ring, never replace foliage.
    // Keep both inside the already-grounded 5x5 footprint and above the presents.
    fill(x-2,y+3,z,x-2,y+3,z,"minecraft:red_wool")?;
    fill(x+2,y+3,z,x+2,y+3,z,"minecraft:yellow_wool")?;
    Ok(steps)
}
