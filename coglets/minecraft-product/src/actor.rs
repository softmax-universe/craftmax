//! Minecraft Brain-to-Actor program contract. Adapter calls remain separately
//! validated at final admission; assigning a program never grants world access.
use super::geometry::{AIR_FILL_HINT, ValidationError, checked_integer, field_error, is_air};
use super::*;

pub(super) fn supports(job: &Job, args: &Value) -> bool {
    let required: &[&str] = match args["program"].as_str() {
        Some("clear_area") => &["mc.clear_area"],
        Some("level_area") => &["mc.clear_area", "mc.fill_area"],
        Some("follow_owner") => &["mc.follow"],
        Some("orbit_owner") => &["mc.goto"],
        Some("undo_last") => &["mc.place", "mc.dig", "mc.goto"],
        Some("build_plan") => {
            return args["params"]["steps"].as_array().is_some_and(|steps| {
                steps
                    .iter()
                    .all(|step| step["op"].as_str().is_some_and(|op| job.supports(op)))
            });
        }
        _ => return false,
    };
    required.iter().all(|op| job.supports(op))
}

fn validate_box_volume(m: &Map<String, Value>) -> Result<i64, ValidationError> {
    let mut volume = 1_i64;
    for (key, low, high) in AXES {
        let a = checked_integer(m, key, low, high)?;
        let b = checked_integer(m, &format!("{key}2"), low, high)?;
        volume = volume
            .checked_mul((b - a).abs() + 1)
            .ok_or_else(|| field_error("box volume overflows 64-bit integer bounds".into()))?;
        if volume > 262_144 {
            return Err(field_error(format!(
                "box volume {volume} exceeds maximum 262144 cells"
            )));
        }
    }
    Ok(volume)
}

fn validate_clear_area(m: &Map<String, Value>) -> Result<(), ValidationError> {
    let fields = [
        "x",
        "y",
        "z",
        "x2",
        "y2",
        "z2",
        "floor_y",
        "blocks",
        "include_crafted",
    ];
    if let Some(unknown) = m.keys().find(|k| !fields.contains(&k.as_str())) {
        return Err(field_error(format!(
            "unexpected clear_area field `{unknown}`"
        )));
    }
    validate_box_volume(m)?;
    let floor = checked_integer(m, "floor_y", -2048, 2047)?;
    let top = m["y"].as_i64().unwrap().max(m["y2"].as_i64().unwrap());
    if floor >= top {
        return Err(field_error(format!(
            "invalid clear_area: floor_y ({floor}) must be below max(y,y2) ({top}); check coordinates and blocks filter"
        )));
    }
    if !m.get("include_crafted").is_none_or(Value::is_boolean) {
        return Err(field_error("include_crafted must be a boolean".into()));
    }
    if let Some(blocks) = m.get("blocks") {
        let Some(arr) = blocks.as_array() else {
            return Err(field_error(
                "blocks must be an array of 1..=16 unique block IDs".into(),
            ));
        };
        if !(1..=16).contains(&arr.len()) {
            return Err(field_error(format!(
                "blocks array length {} must be in 1..=16",
                arr.len()
            )));
        }
        for (i, b) in arr.iter().enumerate() {
            if !resource(Some(b)) {
                return Err(field_error(format!(
                    "blocks[{i}] is not a valid minecraft:block ID"
                )));
            }
            // Bounded duplicate scan avoids HashSet's WASI random_get import.
            if arr[..i].contains(b) {
                return Err(field_error(format!(
                    "blocks[{i}] duplicates an earlier block ID"
                )));
            }
        }
    }
    Ok(())
}

fn validate_fill_area_in_plan(m: &Map<String, Value>) -> Result<(), ValidationError> {
    let fields = ["x", "y", "z", "x2", "y2", "z2", "block", "hollow", "mode"];
    if let Some(unknown) = m.keys().find(|k| !fields.contains(&k.as_str())) {
        return Err(field_error(format!(
            "unexpected fill_area field `{unknown}`"
        )));
    }
    validate_box_volume(m)?;
    if is_air(m.get("block")) {
        return Err(field_error(AIR_FILL_HINT.into()));
    }
    if !resource(m.get("block")) {
        return Err(field_error(
            "fill_area block must be a valid minecraft:block ID".into(),
        ));
    }
    if !m.get("hollow").is_none_or(Value::is_boolean) {
        return Err(field_error("fill_area hollow must be a boolean".into()));
    }
    if !super::geometry::fill_mode(m.get("mode")) {
        return Err(field_error(
            "fill_area mode must be replace_air, replace_natural, or overwrite".into(),
        ));
    }
    Ok(())
}

fn compile_build_step(
    step: &Step,
    builds: &[Value],
) -> Result<Vec<(&'static str, Value)>, ValidationError> {
    if step.args_json.len() > MAX_ARGS_BYTES {
        return Err(field_error(format!(
            "step args_json ({} bytes) exceeds {MAX_ARGS_BYTES}-byte limit",
            step.args_json.len()
        )));
    }
    let args: Value = serde_json::from_str(&step.args_json)
        .map_err(|err| field_error(format!("step args_json is not JSON: {err}")))?;
    let m = args
        .as_object()
        .ok_or_else(|| field_error("step args_json must be a JSON object".into()))?;
    let resolved;
    let (m, step) = if m.contains_key("anchor") && spatial::anchorable(&step.skill) {
        resolved = (
            spatial::resolve_origin(&step.skill, m, builds).map_err(|_| {
                field_error(format!(
                    "invalid spatial anchor or origin for {}",
                    step.skill
                ))
            })?,
            Step {
                skill: step.skill.clone(),
                args_json: String::new(),
            },
        );
        (
            &resolved.0,
            &Step {
                skill: step.skill.clone(),
                args_json: Value::Object(resolved.0.clone()).to_string(),
            },
        )
    } else {
        (m, step)
    };
    match step.skill.as_str() {
        "clear_area" => {
            validate_clear_area(m)?;
            Ok(vec![("mc.clear_area", args)])
        }
        "fill_area" => {
            validate_fill_area_in_plan(m)?;
            Ok(vec![("mc.fill_area", args)])
        }
        "hollow_box" | "cut_opening" | "stairs" | "path" | "span" | "pitched_roof" | "cylinder"
        | "repeat_line" | "perimeter_pattern" | "furnish_wall" | "step_back" => {
            spatial::compile(&step.skill, m, builds).map_err(|_| {
                field_error(format!(
                    "invalid arguments for {}; check bounds, dimensions, anchor, and block IDs",
                    step.skill
                ))
            })
        }
        "place" | "blueprint" | "goto" | "dig" => {
            geometry::validate_skill_with_memory(step, &[]).map(|op| vec![op])
        }
        _ => Err(field_error(format!(
            "unsupported step {}; supported steps: hollow_box, cut_opening, stairs, path, span, pitched_roof, cylinder, repeat_line, perimeter_pattern, furnish_wall, step_back, clear_area, dig, place, fill_area, blueprint, goto",
            step.skill
        ))),
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StepArgs {
    Text(String),
    Object(Map<String, Value>),
}
/// Canonical `{skill, args_json}` or wire-format alias `{op, args}` (`op` may carry an `mc.` prefix).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BuildStep {
    skill: Option<String>,
    args_json: Option<StepArgs>,
    op: Option<String>,
    args: Option<StepArgs>,
}
fn nested_step(item: &Value) -> Result<Step, ValidationError> {
    let step: BuildStep = serde_json::from_value(item.clone()).map_err(|_| {
        field_error(
            "expected {skill, args_json: JSON string or object} (alias {op, args} also accepted)"
                .to_owned(),
        )
    })?;
    let (skill, args) = match step {
        BuildStep {
            skill: Some(s),
            args_json: Some(a),
            op: None,
            args: None,
        } => (s, a),
        BuildStep {
            skill: None,
            args_json: None,
            op: Some(op),
            args: Some(a),
        } => {
            let name = op.strip_prefix("mc.").unwrap_or(&op);
            if name.is_empty() {
                return Err(field_error("step op cannot be empty".into()));
            }
            (name.to_owned(), a)
        }
        _ => return Err(field_error(
            "expected {skill, args_json: JSON string or object} (alias {op, args} also accepted)"
                .to_owned(),
        )),
    };
    Ok(Step {
        skill,
        args_json: match args {
            StepArgs::Text(s) => s,
            StepArgs::Object(m) => Value::Object(m).to_string(),
        },
    })
}

pub(super) fn skill(
    step: &Step,
    args: &Value,
    builds: &[Value],
) -> Result<Option<Value>, ValidationError> {
    let name = step.skill.as_str();
    if !matches!(
        name,
        "clear_area" | "level_area" | "build_plan" | "follow_owner" | "orbit_owner" | "undo_last"
    ) {
        return Ok(None);
    }
    let m = args.as_object().ok_or_else(bad)?;
    match name {
        "undo_last" => {
            if !m.is_empty() {
                return Err(field_error("undo_last takes {} with no arguments".into()));
            }
        }
        "clear_area" => validate_clear_area(m)?,
        "level_area" => {
            let fields = ["x", "y", "z", "x2", "y2", "z2", "floor_y", "fill_block"];
            if let Some(unknown) = m.keys().find(|k| !fields.contains(&k.as_str())) {
                return Err(field_error(format!(
                    "unexpected level_area field `{unknown}`"
                )));
            }
            validate_box_volume(m)?;
            let floor = checked_integer(m, "floor_y", -2048, 2047)?;
            let y = checked_integer(m, "y", -2047, 2047)?;
            let y2 = checked_integer(m, "y2", -2047, 2047)?;
            let (low_y, high_y) = (y.min(y2), y.max(y2));
            if floor < low_y || floor > high_y {
                return Err(field_error(format!(
                    "level_area floor_y ({floor}) must lie within [{low_y}..={high_y}]; set y..y2 to encompass floor_y"
                )));
            }
            let width = (checked_integer(m, "x2", -30000000, 30000000)?
                - checked_integer(m, "x", -30000000, 30000000)?)
            .abs()
                + 1;
            let depth = (checked_integer(m, "z2", -30000000, 30000000)?
                - checked_integer(m, "z", -30000000, 30000000)?)
            .abs()
                + 1;
            let acts = ((width + 1) / 2) * ((depth + 1) / 2) * (high_y - floor)
                + 2 * width * depth * (floor - low_y + 1);
            if acts > 100000 {
                return Err(field_error(format!(
                    "level_area estimated action budget {acts} exceeds limit 100000"
                )));
            }
            if m.get("fill_block").is_some_and(|b| {
                !resource(Some(b))
                    || [
                        "minecraft:air",
                        "minecraft:cave_air",
                        "minecraft:void_air",
                        "minecraft:water",
                        "minecraft:lava",
                    ]
                    .contains(&b.as_str().unwrap_or(""))
            }) {
                return Err(field_error("level_area fill_block must be a solid minecraft:block ID (not air, water, or lava)".into()));
            }
        }
        "follow_owner" => {
            if let Some(unknown) = m.keys().find(|k| *k != "dist") {
                return Err(field_error(format!(
                    "unexpected follow_owner field `{unknown}`"
                )));
            }
            checked_integer(m, "dist", 2, 8)?;
        }
        "orbit_owner" => {
            if let Some(unknown) = m
                .keys()
                .find(|k| !["radius", "height_offset", "laps"].contains(&k.as_str()))
            {
                return Err(field_error(format!(
                    "unexpected orbit_owner field `{unknown}`"
                )));
            }
            let get = |key: &str, default: i64, high: i64, low: i64| match m.get(key) {
                None => Ok(default),
                Some(_) => checked_integer(m, key, low, high),
            };
            let (radius, height, laps) = (
                get("radius", 4, 12, 2)?,
                get("height_offset", 2, 8, 0)?,
                get("laps", 3, 10, 1)?,
            );
            return Ok(Some(
                json!({"program":name,"params":{"radius":radius,"height_offset":height,"laps":laps}}),
            ));
        }
        "build_plan" => {
            if let Some(unknown) = m.keys().find(|k| *k != "steps" && *k != "name") {
                return Err(field_error(format!(
                    "unexpected build_plan field `{unknown}`; allowed: name, steps"
                )));
            }
            if let Some(n) = m.get("name") {
                let s = n.as_str().ok_or_else(|| {
                    field_error(
                        "build_plan name must be a string (1..=32 lowercase [a-z0-9_-])".into(),
                    )
                })?;
                if !spatial::valid_name(s) {
                    return Err(field_error(format!(
                        "invalid build_plan name {:?} ({} chars): must be 1..=32 lowercase [a-z0-9_-] characters",
                        super::clip_chars(s, 48),
                        s.chars().count()
                    )));
                }
            }
            let Some(steps) = m.get("steps").and_then(Value::as_array) else {
                return Err(field_error(
                    "build_plan requires 1..=256 input steps".into(),
                ));
            };
            if !(1..=256).contains(&steps.len()) {
                return Err(field_error(format!(
                    "build_plan requires 1..=256 input steps (got {})",
                    steps.len()
                )));
            }
            let mut compiled = Vec::new();
            for (i, item) in steps.iter().enumerate() {
                let label = item["skill"]
                    .as_str()
                    .or_else(|| item["op"].as_str())
                    .unwrap_or("?");
                let mut primitive = item.clone();
                let Some(obj) = primitive.as_object_mut() else {
                    return Err(field_error(format!(
                        "steps[{i}] ({label}): expected JSON object"
                    )));
                };
                let part = obj.remove("part_id");
                let step = nested_step(&primitive)
                    .map_err(|e| field_error(format!("steps[{i}] ({label}): {e}")))?;
                let ops = compile_build_step(&step, builds)
                    .map_err(|e| field_error(format!("steps[{i}] ({label}): {e}")))?;
                if compiled.len() + ops.len() > 512 {
                    return Err(field_error(format!(
                        "steps[{i}] ({label}): build_plan exceeds 512 compiled adapter steps"
                    )));
                }
                if let Some(id) = &part {
                    let pname = id.as_str().ok_or_else(|| {
                        field_error(format!("steps[{i}] ({label}): part_id must be a string"))
                    })?;
                    if pname.trim().is_empty()
                        || pname.len() > 64
                        || pname.chars().any(char::is_control)
                    {
                        return Err(field_error(format!(
                            "steps[{i}] ({label}): part_id must be 1..=64 non-control characters"
                        )));
                    }
                }
                for (op, step_args) in ops {
                    let mut child = json!({"op": op, "args": step_args});
                    if let Some(id) = &part {
                        child["part_id"] = json!(id.as_str().unwrap().trim());
                    }
                    compiled.push(child);
                }
            }
            let mut params = json!({"steps": compiled});
            if let Some(n) = m.get("name") {
                params["name"] = n.clone();
            }
            return Ok(Some(json!({"program": name, "params": params})));
        }
        _ => unreachable!(),
    }
    Ok(Some(json!({"program": name, "params": args.clone()})))
}
