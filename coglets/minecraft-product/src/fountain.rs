//! Compact sealed fountain geometry; ordinary Actor receipt barriers still apply.
use super::*;

/// An elevated source needs two stone courses directly beneath it. Ordered
/// proposals may supply them because dispatch waits for each receipt; historical
/// proposals count only when confirmed, and later removals invalidate them.
pub(super) fn validate_spouts(job: &Job, calls: &[(&str, &Value)], ground_y: i64) -> Result<(), String> {
    let mut history = Vec::new();
    for raw in &job.receipts {
        let Ok(row) = serde_json::from_str::<Value>(raw) else { continue; };
        for step in crate::validation::fill_projection(&row).as_array().into_iter().flatten() {
            history.push((step["op"].as_str().unwrap_or("").to_owned(), step["args"].clone(),
                row["superseded"] != true && step["confirmed"] == true));
        }
    }
    for (op, args) in calls {
        if matches!(*op, "mc.place" | "mc.fill_area") && args["block"] == "minecraft:water" {
            let y = args["y"].as_i64().unwrap_or(ground_y);
            let y2 = args["y2"].as_i64().unwrap_or(y);
            // Basin fills are not spouts. A single-cell elevated source is the
            // custom planner's explicit spout, including the failing #1217 call.
            if y == y2 && y >= ground_y + 4 && ["x", "z"].iter().all(|k|
                args[format!("{k}2")].as_i64().unwrap_or_else(|| args[*k].as_i64().unwrap_or(0)) == args[*k].as_i64().unwrap_or(0)) {
                let x = args["x"].as_i64().unwrap_or(0);
                let z = args["z"].as_i64().unwrap_or(0);
                for py in [y-2, y-1] {
                    let mut stone = false;
                    for (prior_op, a, confirmed) in &history {
                        if covers(prior_op, a, [x,py,z]) {
                            stone = *confirmed && matches!(prior_op.as_str(), "mc.place" | "mc.fill_area") && stone_block(a);
                        }
                    }
                    if !stone { return Err(format!("fountain_spout_without_pedestal: source at {x},{y},{z} needs receipt-confirmed stone at {x},{py},{z}, or an earlier ordered stone step; build both pedestal courses before spout water")); }
                }
            }
        }
        history.push(((*op).into(), (*args).clone(), true));
    }
    Ok(())
}
fn stone_block(a: &Value) -> bool {
    matches!(a["block"].as_str(), Some("minecraft:stone" | "minecraft:stone_bricks" | "minecraft:chiseled_stone_bricks" |
        "minecraft:smooth_stone" | "minecraft:cobblestone" | "minecraft:mossy_stone_bricks" |
        "minecraft:cracked_stone_bricks" | "minecraft:mossy_cobblestone" | "minecraft:polished_andesite" | "minecraft:andesite"))
}
fn covers(op: &str, a: &Value, p: [i64;3]) -> bool {
    if !matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig" | "mc.blueprint") { return false; }
    if op == "mc.clear_area" && p[1] <= a["floor_y"].as_i64().unwrap_or(i64::MIN) { return false; }
    let mut interior = true;
    for (i,k) in ["x","y","z"].iter().enumerate() {
        let Some(lo) = a[*k].as_i64() else { return false; };
        let hi = if op == "mc.blueprint" { lo + a["size"][*k].as_i64().unwrap_or(1) - 1 }
            else { a[format!("{k}2")].as_i64().unwrap_or(lo) };
        if p[i] < lo.min(hi) || p[i] > lo.max(hi) { return false; }
        interior &= p[i] > lo.min(hi) && p[i] < lo.max(hi);
    }
    !(a["hollow"] == true && interior)
}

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
