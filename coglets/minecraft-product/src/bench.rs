//! Compact Minecraft bench layout compiled to ordinary validated Actor steps.
//! Coordinates are caller-grounded proposals; adapter authority remains unchanged.
use super::*;

pub(super) fn steps(args: &Value) -> Result<Vec<Value>, HostError> {
    let m = args.as_object().ok_or_else(bad)?;
    if m.keys().any(|k| !["x","y","z","width","depth","facing","log","planks"].contains(&k.as_str())) { return Err(bad()); }
    let anchor = geometry::Pos {
        x: integer(m,"x",-30_000_000,30_000_000)? as i32,
        // y is the first support layer, not the hit surface.
        y: integer(m,"y",-2048,2045)? as i32,
        z: integer(m,"z",-30_000_000,30_000_000)? as i32,
    };
    let width = integer(m,"width",2,8)? as i32;
    let depth = integer(m,"depth",2,4)? as i32;
    let facing = match m.get("facing").and_then(Value::as_str) {
        Some("north") => geometry::Facing::North, Some("east") => geometry::Facing::East,
        Some("south") => geometry::Facing::South, Some("west") => geometry::Facing::West,
        _ => return Err(bad()),
    };
    let log = m.get("log").and_then(Value::as_str).filter(|s|
        resource(Some(&json!(s))) && s.starts_with("minecraft:") && s.ends_with("_log")).ok_or_else(bad)?;
    let planks = m.get("planks").and_then(Value::as_str).filter(|s|
        resource(Some(&json!(s))) && s.starts_with("minecraft:") && s.ends_with("_planks")).ok_or_else(bad)?;
    let mut steps = Vec::new();
    let mut add = |x,y,z,block| -> Result<(), HostError> {
        let p = facing.translate(anchor,geometry::Pos{x,y,z}).map_err(|_|bad())?;
        let args = json!({"x":p.x,"y":p.y,"z":p.z,"block":block});
        // Same primitive admission as a handwritten build_plan, including bounds.
        let (op,args) = super::skill(&Step{skill:"place".into(),args_json:args.to_string()})?;
        steps.push(json!({"op":op,"args":args}));
        Ok(())
    };
    for x in [0,width-1] { for z in [0,depth-1] { add(x,0,z,log)?; }}
    // Seat spans the entire footprint, including directly below the backrest.
    for x in 0..width { for z in 0..depth { add(x,1,z,planks)?; }}
    for x in 0..width { add(x,2,depth-1,planks)?; }
    Ok(steps)
}
