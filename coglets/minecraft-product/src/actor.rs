//! Minecraft Brain-to-Actor program contract. Adapter calls remain separately
//! validated at final admission; assigning a program never grants world access.
use super::*;
use super::geometry::{is_air, AIR_FILL_HINT};

pub(super) fn supports(job: &Job, args: &Value) -> bool {
    let required: &[&str] = match args["program"].as_str() {
        Some("clear_area") => &["mc.clear_area"],
        Some("level_area") => &["mc.clear_area", "mc.fill_area"],
        Some("follow_owner") => &["mc.follow"],
        Some("orbit_owner") => &["mc.goto"],
        Some("undo_last") => &["mc.place", "mc.dig", "mc.goto"],
        Some("build_plan") => return args["params"]["steps"].as_array().is_some_and(|steps|
            steps.iter().all(|step| step["op"].as_str().is_some_and(|op| job.supports(op)))),
        _ => return false,
    };
    required.iter().all(|op| job.supports(op))
}

fn validate_box_volume(m: &Map<String, Value>) -> Result<i64, HostError> {
    let mut volume = 1_i64;
    for (key, low, high) in AXES {
        let a = integer(m, key, low, high)?;
        let b = integer(m, &format!("{key}2"), low, high)?;
        volume = volume.checked_mul((b - a).abs() + 1).ok_or_else(bad)?;
        if volume > 262_144 {
            return Err(bad());
        }
    }
    Ok(volume)
}

fn validate_clear_area(m: &Map<String, Value>) -> Result<(), HostError> {
    let fields = ["x", "y", "z", "x2", "y2", "z2", "floor_y", "blocks", "include_crafted"];
    if m.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err(bad());
    }
    validate_box_volume(m)?;
    let floor = integer(m, "floor_y", -2048, 2047)?;
    if floor >= m["y"].as_i64().unwrap().max(m["y2"].as_i64().unwrap()) { return Err(bad()); }
    if !m.get("include_crafted").is_none_or(Value::is_boolean) {
        return Err(bad());
    }
    if m.get("blocks").is_some_and(|v| {
        !v.as_array().is_some_and(|a| {
            (1..=16).contains(&a.len())
                && a.iter().all(|b| resource(Some(b)))
                // Bounded duplicate scan avoids HashSet's WASI random_get import.
                && a.iter().enumerate().all(|(i, b)| !a[..i].contains(b))
        })
    }) {
        return Err(bad());
    }
    Ok(())
}

fn validate_fill_area_in_plan(m: &Map<String, Value>) -> Result<(), HostError> {
    let fields = ["x", "y", "z", "x2", "y2", "z2", "block", "hollow", "mode"];
    if m.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err(bad());
    }
    validate_box_volume(m)?;
    if !resource(m.get("block")) || is_air(m.get("block")) || !m.get("hollow").is_none_or(Value::is_boolean) || !super::geometry::fill_mode(m.get("mode")) {
        return Err(bad());
    }
    Ok(())
}

fn compile_build_step(step: &Step, builds: &[Value]) -> Result<Vec<(&'static str, Value)>, HostError> {
    if step.args_json.len() > MAX_ARGS_BYTES {
        return Err(bad());
    }
    let args: Value = serde_json::from_str(&step.args_json).map_err(|_| bad())?;
    let m = args.as_object().ok_or_else(bad)?;
    let resolved;
    let (m, step) = if m.contains_key("anchor") && spatial::anchorable(&step.skill) {
        resolved = (spatial::resolve_origin(&step.skill, m, builds)?, Step { skill: step.skill.clone(), args_json: String::new() });
        (&resolved.0, &Step { skill: step.skill.clone(), args_json: Value::Object(resolved.0.clone()).to_string() })
    } else { (m, step) };
    match step.skill.as_str() {
        "clear_area" => {
            validate_clear_area(m)?;
            Ok(vec![("mc.clear_area", args)])
        }
        "fill_area" => {
            validate_fill_area_in_plan(m)?;
            Ok(vec![("mc.fill_area", args)])
        }
        "hollow_box" | "cut_opening" | "stairs" | "path" | "span" | "pitched_roof" | "cylinder" | "repeat_line"
        | "perimeter_pattern" | "furnish_wall" | "step_back" => spatial::compile(&step.skill, m, builds),
        "place" | "blueprint" | "goto" | "dig" => super::skill(step).map(|op| vec![op]),
        _ => Err(bad()),
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StepArgs { Text(String), Object(Map<String, Value>) }
/// Canonical `{skill, args_json}` or wire-format alias `{op, args}` (`op` may carry an `mc.` prefix).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BuildStep { skill: Option<String>, args_json: Option<StepArgs>, op: Option<String>, args: Option<StepArgs> }
fn nested_step(item: &Value) -> Result<Step, HostError> {
    let step: BuildStep = serde_json::from_value(item.clone()).map_err(|_| bad())?;
    let (skill, args) = match step {
        BuildStep { skill: Some(s), args_json: Some(a), op: None, args: None } => (s, a),
        BuildStep { skill: None, args_json: None, op: Some(op), args: Some(a) } => {
            let name = op.strip_prefix("mc.").unwrap_or(&op);
            if name.is_empty() { return Err(bad()); }
            (name.to_owned(), a)
        }
        _ => return Err(bad()),
    };
    Ok(Step { skill, args_json: match args {
        StepArgs::Text(s) => s, StepArgs::Object(m) => Value::Object(m).to_string(),
    } })
}
pub(super) fn diagnose_build_plan(args: &Value, builds: &[Value]) -> Option<String> {
    let steps = args["steps"].as_array()?;
    if !(1..=256).contains(&steps.len()) { return Some("build_plan requires 1..256 input steps".into()); }
    let mut total = 0;
    for (i, item) in steps.iter().enumerate() {
        let mut primitive = item.clone();
        primitive.as_object_mut()?.remove("part_id");
        let reason = match nested_step(&primitive) {
            Err(_) => Some("expected {skill, args_json: JSON string or object} (alias {op, args} also accepted)".to_owned()),
            Ok(step) => match compile_build_step(&step, builds) {
                Ok(ops) => {
                    total += ops.len();
                    if total > 512 { Some("build_plan exceeds 512 compiled adapter steps".into()) } else { None }
                }
                Err(_) => Some({
                if step.skill == "fill_area" && serde_json::from_str::<Value>(&step.args_json).is_ok_and(|a| is_air(a.get("block"))) { AIR_FILL_HINT.into() }
                else if step.skill == "clear_area" { "invalid clear_area: floor_y must be below max(y,y2); check coordinates and blocks filter".into() }
                else { format!("invalid arguments for {}; supported steps: hollow_box, cut_opening, stairs, path, span, pitched_roof, cylinder, repeat_line, perimeter_pattern, furnish_wall, step_back, clear_area, dig, place, fill_area, blueprint, goto", step.skill) }
                }),
            },
        };
        if let Some(reason) = reason { return Some(format!("steps[{i}] ({}): {reason}", item["skill"].as_str().or_else(|| item["op"].as_str()).unwrap_or("?"))); }
    }
    None
}

pub(super) fn skill(step: &Step, args: &Value, builds: &[Value]) -> Result<Option<Value>, HostError> {
    let name = step.skill.as_str();
    if !matches!(name, "clear_area" | "level_area" | "build_plan" | "follow_owner" | "orbit_owner" | "undo_last") { return Ok(None); }
    let m = args.as_object().ok_or_else(bad)?;
    match name {
        "undo_last" => {
            if !m.is_empty() {
                return Err(bad());
            }
        }
        "clear_area" => validate_clear_area(m)?,
        "level_area" => {
            let fields = ["x", "y", "z", "x2", "y2", "z2", "floor_y", "fill_block"];
            if m.keys().any(|k| !fields.contains(&k.as_str())) { return Err(bad()); }
            validate_box_volume(m)?;
            let floor = integer(m, "floor_y", -2048, 2047)?;
            let y = integer(m, "y", -2047, 2047)?;
            let y2 = integer(m, "y2", -2047, 2047)?;
            if floor < y.min(y2) || floor > y.max(y2) { return Err(bad()); }
            let width = (integer(m, "x2", -30000000, 30000000)? - integer(m, "x", -30000000, 30000000)?).abs()+1;
            let depth = (integer(m, "z2", -30000000, 30000000)? - integer(m, "z", -30000000, 30000000)?).abs()+1;
            let acts = ((width+1)/2)*((depth+1)/2)*(y.max(y2)-floor)+2*width*depth*(floor-y.min(y2)+1);
            if acts > 100000 { return Err(bad()); }
            if m.get("fill_block").is_some_and(|b| !resource(Some(b)) ||
                ["minecraft:air","minecraft:cave_air","minecraft:void_air","minecraft:water","minecraft:lava"].contains(&b.as_str().unwrap_or(""))) { return Err(bad()); }
        }
        "follow_owner" => {
            if m.keys().any(|k| k != "dist") { return Err(bad()); }
            integer(m, "dist", 2, 8)?;
        }
        "orbit_owner" => {
            if m.keys().any(|k| !["radius", "height_offset", "laps"].contains(&k.as_str())) { return Err(bad()); }
            let get = |key: &str, default: i64, high: i64, low: i64| match m.get(key) {
                None => Ok(default),
                Some(_) => integer(m, key, low, high),
            };
            let (radius, height, laps) = (get("radius", 4, 12, 2)?, get("height_offset", 2, 8, 0)?, get("laps", 3, 10, 1)?);
            return Ok(Some(json!({"program":name,"params":{"radius":radius,"height_offset":height,"laps":laps}})));
        }
        "build_plan" if m.contains_key("tree") => {
            if m.len() != 1 { return Err(bad()); }
            let steps = tree::steps(&m["tree"])?;
            return Ok(Some(json!({"program":name,"params":{"steps":steps}})));
        }
        "build_plan" if m.contains_key("fountain") => {
            if m.len() != 1 { return Err(bad()); }
            let steps = fountain::steps(&m["fountain"])?;
            return Ok(Some(json!({"program":name,"params":{"steps":steps}})));
        }
        "build_plan" if m.contains_key("bench") => {
            if m.len() != 1 { return Err(bad()); }
            let steps = bench::steps(&m["bench"])?;
            return Ok(Some(json!({"program":name,"params":{"steps":steps}})));
        }
        "build_plan" => {
            if m.keys().any(|k| k != "steps" && k != "name") { return Err(bad()); }
            if m.get("name").is_some_and(|n| !n.as_str().is_some_and(spatial::valid_name)) { return Err(bad()); }
            let steps = m["steps"].as_array().filter(|s| (1..=256).contains(&s.len())).ok_or_else(bad)?;
            let mut compiled = Vec::new();
            for item in steps {
                let mut primitive = item.clone();
                let part = primitive.as_object_mut().ok_or_else(bad)?.remove("part_id");
                let step = nested_step(&primitive)?;
                let ops = compile_build_step(&step, builds)?;
                if compiled.len() + ops.len() > 512 { return Err(bad()); }
                if let Some(id) = &part {
                    let name = id.as_str().ok_or_else(bad)?;
                    if name.trim().is_empty() || name.len() > 64 || name.chars().any(char::is_control) {
                        return Err(bad());
                    }
                }
                for (op, step_args) in ops {
                    let mut child = json!({"op": op, "args": step_args});
                    if let Some(id) = &part { child["part_id"] = json!(id.as_str().unwrap().trim()); }
                    compiled.push(child);
                }
            }
            let mut params = json!({"steps": compiled});
            if let Some(n) = m.get("name") { params["name"] = n.clone(); }
            return Ok(Some(json!({"program": name, "params": params})));
        }
        _ => unreachable!(),
    }
    Ok(Some(json!({"program": name, "params": args.clone()})))
}


