//! Declarative wall-plane opening and relocation macro backed by remembered shell geometry.
use super::anchor::valid_name;
use super::{Ops, clear, fill_as};
use crate::geometry::{ValidationError, field_error, placeable};
use crate::{Map, Value, integer, json};

fn tuple6(v: &Value) -> Option<[i64; 6]> {
    Some([
        v[0].as_i64()?, v[1].as_i64()?, v[2].as_i64()?,
        v[3].as_i64()?, v[4].as_i64()?, v[5].as_i64()?,
    ])
}

fn contains_box(outer: [i64; 6], inner: [i64; 6]) -> bool {
    outer[0] <= inner[0] && inner[3] <= outer[3]
        && outer[1] <= inner[1] && inner[4] <= outer[4]
        && outer[2] <= inner[2] && inner[5] <= outer[5]
}

fn shell_fields(s: &Value) -> Option<([i64; 6], &str, [i64; 2])> {
    let b = tuple6(&s["bounds"])?;
    let wall = s["wall"].as_str().filter(|w| !w.is_empty())?;
    let iy = match (s["interior_y"][0].as_i64(), s["interior_y"][1].as_i64()) {
        (Some(a), Some(c)) if a <= c => [a, c],
        _ => [b[1] + 1, b[4] - 1],
    };
    Some((b, wall, iy))
}

/// Compile `wall_opening` against remembered builds (or same-plan `PlanGeometry.builds`).
/// Returns `(ops, ref_name, target_opening_bounds, target_block)`.
pub(crate) fn compile(
    m: &Map<String, Value>,
    builds: &[Value],
) -> Result<(Ops, String, [i64; 6], Option<String>), ValidationError> {
    let allowed = ["ref", "part", "face", "width", "offset", "height", "sill", "block", "replace_part"];
    if let Some(u) = m.keys().find(|k| !allowed.contains(&k.as_str())) {
        return Err(field_error(format!("unexpected wall_opening field `{u}`")));
    }
    let ref_name = m.get("ref").and_then(Value::as_str)
        .filter(|s| valid_name(s))
        .ok_or_else(|| field_error("wall_opening requires valid `ref` naming a remembered build".into()))?;
    let face = m.get("face").and_then(Value::as_str)
        .filter(|s| matches!(*s, "north" | "south" | "east" | "west"))
        .ok_or_else(|| field_error("wall_opening `face` must be north, south, east, or west".into()))?;
    let width = integer(m, "width", 1, 30)
        .map_err(|_| field_error("wall_opening `width` must be an integer in 1..=30".into()))?;
    let offset = if m.contains_key("offset") {
        integer(m, "offset", -30, 30)
            .map_err(|_| field_error("wall_opening `offset` must be an integer in -30..=30".into()))?
    } else { 0 };
    let sill = if m.contains_key("sill") {
        integer(m, "sill", 0, 10)
            .map_err(|_| field_error("wall_opening `sill` must be an integer in 0..=10".into()))?
    } else { 0 };
    let height_spec = match m.get("height") {
        Some(Value::String(s)) if s == "floor_to_ceiling" => {
            if sill != 0 {
                return Err(field_error("wall_opening `sill` must be 0 when height is \"floor_to_ceiling\"".into()));
            }
            None
        }
        Some(Value::Number(_)) => {
            let h = integer(m, "height", 1, 10)
                .map_err(|_| field_error("wall_opening `height` must be \"floor_to_ceiling\" or integer 1..=10".into()))?;
            Some(h)
        }
        _ => return Err(field_error("wall_opening `height` must be \"floor_to_ceiling\" or integer 1..=10".into())),
    };
    let part_sel = match m.get("part") {
        None => None,
        Some(v) => Some(v.as_str().filter(|s| !s.is_empty() && s.len() <= 64 && !s.chars().any(char::is_control))
            .ok_or_else(|| field_error("wall_opening `part` must be a 1..=64 char shell id".into()))?),
    };
    let block = match m.get("block") {
        None => None,
        Some(v) if placeable(Some(v)) => Some(v.clone()),
        _ => return Err(field_error("wall_opening `block` must be a placeable minecraft:block ID".into())),
    };
    let replace_part = match m.get("replace_part") {
        None => None,
        Some(v) => Some(v.as_str().filter(|s| !s.is_empty() && s.len() <= 64 && !s.chars().any(char::is_control))
            .ok_or_else(|| field_error("wall_opening `replace_part` must be a 1..=64 char part id".into()))?),
    };

    let build = builds.iter().rev().find(|b| b["name"].as_str() == Some(ref_name))
        .ok_or_else(|| field_error(format!("wall_opening `ref` `{ref_name}` does not match any remembered build")))?;
    let shells = build["shells"].as_array().filter(|s| !s.is_empty())
        .ok_or_else(|| field_error(format!("wall_opening `ref` `{ref_name}` has no recorded hollow_box shell")))?;
    let target_shell = if let Some(pid) = part_sel {
        shells.iter().find(|s| s["id"].as_str() == Some(pid))
            .ok_or_else(|| field_error(format!("wall_opening `part` `{pid}` not found in `{ref_name}` shells")))?
    } else {
        shells.iter().min_by_key(|s| s["bounds"][1].as_i64().unwrap_or(i64::MAX))
            .ok_or_else(|| field_error(format!("wall_opening `ref` `{ref_name}` has no valid shell")))?
    };
    let (sb, wall_block, iy) = shell_fields(target_shell)
        .ok_or_else(|| field_error(format!("wall_opening target shell on `{ref_name}` is missing bounds or wall material")))?;

    let (c_lo, c_hi) = match face {
        "north" | "south" => (sb[0] + 1, sb[3] - 1),
        _ => (sb[2] + 1, sb[5] - 1),
    };
    let avail_w = c_hi - c_lo + 1;
    if avail_w < 1 {
        return Err(field_error(format!("wall_opening on `{face}` face has no interior span between corners")));
    }
    let mid = c_lo + (c_hi - c_lo) / 2;
    let span_lo = mid - (width - 1) / 2 + offset;
    let span_hi = span_lo + width - 1;
    if span_lo < c_lo || span_hi > c_hi {
        return Err(field_error(format!(
            "wall_opening width={width} offset={offset} exceeds `{face}` interior span ({avail_w} blocks, [{c_lo}..={c_hi}])"
        )));
    }

    let avail_h = iy[1] - iy[0] + 1;
    let (y_lo, y_hi) = match height_spec {
        None => (iy[0], iy[1]),
        Some(h) => {
            let lo = iy[0] + sill;
            let hi = lo + h - 1;
            if hi > iy[1] {
                return Err(field_error(format!(
                    "wall_opening height={h} sill={sill} exceeds interior wall height ({avail_h} blocks, y={}..={})",
                    iy[0], iy[1]
                )));
            }
            (lo, hi)
        }
    };

    let (lo, hi) = match face {
        "north" => ([span_lo, y_lo, sb[2]], [span_hi, y_hi, sb[2]]),
        "south" => ([span_lo, y_lo, sb[5]], [span_hi, y_hi, sb[5]]),
        "west" => ([sb[0], y_lo, span_lo], [sb[0], y_hi, span_hi]),
        "east" => ([sb[3], y_lo, span_lo], [sb[3], y_hi, span_hi]),
        _ => unreachable!(),
    };

    let mut ops = Vec::new();
    if let Some(old_id) = replace_part {
        let old_part = build["parts"].as_array().into_iter().flatten()
            .find(|p| p["id"].as_str() == Some(old_id))
            .ok_or_else(|| field_error(format!("wall_opening `replace_part` `{old_id}` not found in `{ref_name}` parts")))?;
        if !matches!(old_part["k"].as_str(), Some("opening" | "glazing" | "door")) {
            return Err(field_error(format!(
                "wall_opening `replace_part` `{old_id}` has kind `{}` (only opening, glazing, or door may be replaced)",
                old_part["k"].as_str().unwrap_or("unknown")
            )));
        }
        let pb = tuple6(&old_part["b"])
            .ok_or_else(|| field_error(format!("wall_opening `replace_part` `{old_id}` has invalid bounds")))?;
        let restore_wall = shells.iter()
            .filter_map(shell_fields)
            .find(|(ob, _, _)| contains_box(*ob, pb))
            .map(|(_, w, _)| w)
            .unwrap_or(wall_block);
        fill_as(&mut ops, [pb[0], pb[1], pb[2]], [pb[3], pb[4], pb[5]], &json!(restore_wall), Some("overwrite"))
            .map_err(|_| field_error("wall_opening replace_part restore exceeds bounds".into()))?;
    }

    clear(&mut ops, lo, hi, y_lo - 1, true, 256)
        .map_err(|_| field_error("wall_opening clear_area exceeds 256-cell limit".into()))?;
    if let Some(ref blk) = block {
        fill_as(&mut ops, lo, hi, blk, Some("overwrite"))
            .map_err(|_| field_error("wall_opening fill_area exceeds bounds".into()))?;
    }
    let target_box = [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]];
    let block_str = block.and_then(|v| v.as_str().map(str::to_owned));
    Ok((ops, ref_name.to_owned(), target_box, block_str))
}

#[cfg(test)]
mod tests {
    use crate::{Step, actor};
    use serde_json::{Value, json};

    fn remembered_house() -> Vec<Value> {
        vec![json!({
            "name": "cottage",
            "bounds": {"min": {"x": -54, "y": 88, "z": -14}, "max": {"x": -44, "y": 98, "z": -6}},
            "shells": [
                {"id": "story_1", "bounds": [-53, 88, -13, -45, 92, -7], "wall": "minecraft:oak_planks", "interior_y": [89, 91]},
                {"id": "story_2", "bounds": [-53, 92, -13, -45, 96, -7], "wall": "minecraft:spruce_planks", "interior_y": [93, 95]}
            ],
            "parts": [
                {"id": "story_1", "k": "shell", "b": [-53, 88, -13, -45, 92, -7], "m": "minecraft:oak_planks"},
                {"id": "win_n", "k": "glazing", "b": [-50, 90, -13, -48, 90, -13], "m": "minecraft:glass_pane"},
                {"id": "win_top", "k": "glazing", "b": [-50, 94, -13, -48, 94, -13], "m": "minecraft:glass_pane"}
            ]
        })]
    }

    fn run_plan(args: Value, builds: &[Value]) -> Result<Value, String> {
        let step = Step { skill: "build_plan".into(), args_json: args.to_string() };
        actor::skill(&step, &args, builds, &[]).map(|o| o.unwrap()).map_err(|e| e.to_string())
    }

    #[test]
    fn wall_opening_floor_to_ceiling_snaps_to_shell_and_sets_edit_ref() {
        let builds = remembered_house();
        let res = run_plan(json!({
            "steps": [{
                "skill": "wall_opening",
                "part_id": "win_east",
                "args_json": {
                    "ref": "cottage",
                    "face": "east",
                    "width": 3,
                    "height": "floor_to_ceiling",
                    "block": "minecraft:glass_pane",
                    "replace_part": "win_n"
                }
            }]
        }), &builds).expect("wall_opening should compile");
        assert_eq!(res["params"]["edit_ref"], "cottage");
        let steps = res["params"]["steps"].as_array().unwrap();
        assert_eq!(steps.len(), 3);
        // Step 0 restores old north window with story_1's oak_planks.
        assert_eq!(steps[0]["op"], "mc.fill_area");
        assert_eq!(steps[0]["args"]["block"], "minecraft:oak_planks");
        assert_eq!(steps[0]["args"]["mode"], "overwrite");
        assert_eq!(steps[0]["args"]["z"], -13);
        // Step 1 & 2 cut & glaze flush on east wall x=-45, y=89..91 (never roof overhang x=-44!).
        assert_eq!(steps[1]["op"], "mc.clear_area");
        assert_eq!(steps[1]["args"]["x"], -45);
        assert_eq!(steps[1]["args"]["x2"], -45);
        assert_eq!(steps[1]["args"]["y"], 89);
        assert_eq!(steps[1]["args"]["y2"], 91);
        assert_eq!(steps[2]["op"], "mc.fill_area");
        assert_eq!(steps[2]["args"]["block"], "minecraft:glass_pane");
        assert_eq!(steps[2]["args"]["x"], -45);
    }

    #[test]
    fn cross_story_replace_uses_owning_shell_wall_and_rejects_shell_overwrite() {
        let builds = remembered_house();
        let res = run_plan(json!({
            "steps": [{
                "skill": "wall_opening",
                "args_json": {
                    "ref": "cottage",
                    "part": "story_1",
                    "face": "south",
                    "width": 3,
                    "height": "floor_to_ceiling",
                    "block": "minecraft:glass_pane",
                    "replace_part": "win_top"
                }
            }]
        }), &builds).expect("cross-story move should compile");
        // Restoring win_top (inside story_2) must use story_2's spruce_planks, not story_1's oak_planks.
        assert_eq!(res["params"]["steps"][0]["args"]["block"], "minecraft:spruce_planks");

        // Replacing a shell part must be rejected.
        let err = run_plan(json!({
            "steps": [{
                "skill": "wall_opening",
                "args_json": {
                    "ref": "cottage",
                    "face": "south",
                    "width": 3,
                    "height": 2,
                    "replace_part": "story_1"
                }
            }]
        }), &builds).unwrap_err();
        assert!(err.contains("only opening, glazing, or door"));

        // Out-of-bounds width (touches corners) must be rejected cleanly without silent clamping.
        let err2 = run_plan(json!({
            "steps": [{
                "skill": "wall_opening",
                "args_json": {
                    "ref": "cottage",
                    "face": "east",
                    "width": 7,
                    "height": "floor_to_ceiling"
                }
            }]
        }), &builds).unwrap_err();
        assert!(err2.contains("exceeds `east` interior span"));
    }

    #[test]
    fn same_plan_shell_reference_does_not_set_external_edit_ref() {
        let builds = remembered_house();
        let res = run_plan(json!({
            "name": "new_cabin",
            "steps": [
                {"skill": "hollow_box", "part_id": "cottage", "args_json": {"x": 10, "y": 64, "z": 10, "width": 7, "depth": 7, "height": 5, "wall": "minecraft:oak_planks", "floor": "minecraft:oak_planks", "roof": "minecraft:oak_planks"}},
                {"skill": "wall_opening", "part_id": "front_win", "args_json": {"ref": "cottage", "face": "north", "width": 3, "height": "floor_to_ceiling", "block": "minecraft:glass_pane"}}
            ]
        }), &builds).expect("same-plan shadow ref should compile");
        assert!(res["params"].get("edit_ref").is_none(), "same-plan shadowed part_id must not hijack external cottage");
        // Must land on new_cabin's north wall z=10, y=65..67.
        let steps = res["params"]["steps"].as_array().unwrap();
        let clear = steps.iter().find(|s| s["op"] == "mc.clear_area").unwrap();
        assert_eq!(clear["args"]["z"], 10);
        assert_eq!(clear["args"]["y"], 65);
        assert_eq!(clear["args"]["y2"], 67);
    }
}

