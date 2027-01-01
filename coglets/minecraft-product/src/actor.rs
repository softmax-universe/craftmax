//! Minecraft Brain-to-Actor program contract. Adapter calls remain separately
//! validated at final admission; assigning a program never grants world access.
use super::*;
use super::geometry::{AIR_FILL_HINT, ValidationError, checked_integer, field_error, is_air};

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

fn validate_box_volume(m: &Map<String, Value>) -> Result<i64, ValidationError> {
    let mut volume = 1_i64;
    for (key, low, high) in AXES {
        let a = checked_integer(m, key, low, high)?;
        let b = checked_integer(m, &format!("{key}2"), low, high)?;
        volume = volume
            .checked_mul((b - a).abs() + 1)
            .ok_or_else(|| field_error("box volume overflows 64-bit integer bounds".into()))?;
        if volume > 262_144 {
            return Err(field_error(format!("box volume {volume} exceeds maximum 262144 cells")));
        }
    }
    Ok(volume)
}

fn validate_clear_area(m: &Map<String, Value>) -> Result<(), ValidationError> {
    let fields = ["x", "y", "z", "x2", "y2", "z2", "floor_y", "blocks", "include_crafted"];
    if let Some(unknown) = m.keys().find(|k| !fields.contains(&k.as_str())) {
        return Err(field_error(format!("unexpected clear_area field `{unknown}`")));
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
            return Err(field_error("blocks must be an array of 1..=16 unique block IDs".into()));
        };
        if !(1..=16).contains(&arr.len()) {
            return Err(field_error(format!("blocks array length {} must be in 1..=16", arr.len())));
        }
        for (i, b) in arr.iter().enumerate() {
            if !resource(Some(b)) {
                return Err(field_error(format!("blocks[{i}] is not a valid minecraft:block ID")));
            }
            // Bounded duplicate scan avoids HashSet's WASI random_get import.
            if arr[..i].contains(b) {
                return Err(field_error(format!("blocks[{i}] duplicates an earlier block ID")));
            }
        }
    }
    Ok(())
}

fn validate_fill_area_in_plan(m: &Map<String, Value>) -> Result<(), ValidationError> {
    let fields = ["x", "y", "z", "x2", "y2", "z2", "block", "hollow", "mode"];
    if let Some(unknown) = m.keys().find(|k| !fields.contains(&k.as_str())) {
        return Err(field_error(format!("unexpected fill_area field `{unknown}`")));
    }
    validate_box_volume(m)?;
    if is_air(m.get("block")) {
        return Err(field_error(AIR_FILL_HINT.into()));
    }
    if !resource(m.get("block")) {
        return Err(field_error("fill_area block must be a valid minecraft:block ID".into()));
    }
    if !m.get("hollow").is_none_or(Value::is_boolean) {
        return Err(field_error("fill_area hollow must be a boolean".into()));
    }
    if !super::geometry::fill_mode(m.get("mode")) {
        return Err(field_error("fill_area mode must be replace_air, replace_natural, or overwrite".into()));
    }
    Ok(())
}

struct CompiledStep {
    ops: Vec<(&'static str, Value)>,
    shell: Option<Value>,
    wall_edit: Option<(String, [i64; 6], Option<String>)>,
}

fn compile_build_step(step: &Step, plan: &mut spatial::PlanGeometry, part: Option<&str>) -> Result<CompiledStep, ValidationError> {
    if step.args_json.len() > MAX_ARGS_BYTES {
        return Err(field_error(format!("step args_json ({} bytes) exceeds {MAX_ARGS_BYTES}-byte limit", step.args_json.len())));
    }
    let args: Value = serde_json::from_str(&step.args_json)
        .map_err(|err| field_error(format!("step args_json is not JSON: {err}")))?;
    let m = args.as_object().ok_or_else(|| field_error("step args_json must be a JSON object".into()))?;
    let resolved;
    let (m, step) = if m.contains_key("anchor") && spatial::anchorable(&step.skill) {
        resolved = (
            spatial::resolve_origin(&step.skill, m, &plan.builds)
                .map_err(|_| field_error(format!("invalid spatial anchor or origin for {}", step.skill)))?,
            Step { skill: step.skill.clone(), args_json: String::new() },
        );
        (&resolved.0, &Step { skill: step.skill.clone(), args_json: Value::Object(resolved.0.clone()).to_string() })
    } else { (m, step) };
    let mut shell_meta = None;
    let mut wall_edit = None;
    let ops = match step.skill.as_str() {
        "clear_area" => {
            validate_clear_area(m)?;
            Ok(vec![("mc.clear_area", args)])
        }
        "fill_area" => {
            validate_fill_area_in_plan(m)?;
            Ok(vec![("mc.fill_area", args)])
        }
        "stairs" => plan.stairs(m).map_err(|e| match e {
            ValidationError::Host(_) => field_error("invalid arguments for stairs; check bounds, dimensions, anchor, and block IDs".into()),
            e => e,
        }),
        "wall_opening" => {
            let (ops, ref_name, target_box, target_block) = spatial::edit::compile(m, &plan.builds)?;
            wall_edit = Some((ref_name, target_box, target_block));
            Ok(ops)
        }
        "hollow_box" | "cut_opening" | "path" | "span" | "pitched_roof" | "cylinder" | "repeat_line"
        | "perimeter_pattern" | "furnish_wall" | "step_back" => {
            let ops = spatial::compile(&step.skill, m, &plan.builds)
                .map_err(|_| field_error(format!("invalid arguments for {}; check bounds, dimensions, anchor, and block IDs", step.skill)))?;
            if step.skill == "hollow_box" { shell_meta = Some(plan.record_shell(m, part)?); }
            Ok(ops)
        }
        "place" | "blueprint" | "goto" | "dig" => geometry::validate_skill_with_memory(step, &[]).map(|op| vec![op]),
        _ => Err(field_error(format!(
            "unsupported step {}; supported steps: hollow_box, cut_opening, wall_opening, stairs, path, span, pitched_roof, cylinder, repeat_line, perimeter_pattern, furnish_wall, step_back, clear_area, dig, place, fill_area, blueprint, goto",
            step.skill
        ))),
    }?;
    plan.dry_run.record(&step.skill, &ops);
    Ok(CompiledStep { ops, shell: shell_meta, wall_edit })
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StepArgs { Text(String), Object(Map<String, Value>) }
/// Canonical `{skill, args_json}` or wire-format alias `{op, args}` (`op` may carry an `mc.` prefix).
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BuildStep { skill: Option<String>, args_json: Option<StepArgs>, op: Option<String>, args: Option<StepArgs> }
fn nested_step(item: &Value) -> Result<Step, ValidationError> {
    let step: BuildStep = serde_json::from_value(item.clone())
        .map_err(|_| field_error("expected {skill, args_json: JSON string or object} (alias {op, args} also accepted)".to_owned()))?;
    let (skill, args) = match step {
        BuildStep { skill: Some(s), args_json: Some(a), op: None, args: None } => (s, a),
        BuildStep { skill: None, args_json: None, op: Some(op), args: Some(a) } => {
            let name = op.strip_prefix("mc.").unwrap_or(&op);
            if name.is_empty() { return Err(field_error("step op cannot be empty".into())); }
            (name.to_owned(), a)
        }
        _ => return Err(field_error("expected {skill, args_json: JSON string or object} (alias {op, args} also accepted)".to_owned())),
    };
    Ok(Step { skill, args_json: match args {
        StepArgs::Text(s) => s, StepArgs::Object(m) => Value::Object(m).to_string(),
    } })
}

fn parse_part_id(id: &Value) -> Result<String, ValidationError> {
    let pname = id.as_str().ok_or_else(|| field_error("part_id must be a string".into()))?;
    if pname.trim().is_empty() || pname.len() > 64 || pname.chars().any(char::is_control) {
        return Err(field_error("part_id must be 1..=64 non-control characters".into()));
    }
    Ok(pname.trim().to_owned())
}

fn validate_build_plan_fields<'a>(m: &'a Map<String, Value>, allow_edit_ref: bool, builds: &[Value]) -> Result<&'a Vec<Value>, ValidationError> {
    if let Some(unknown) = m.keys().find(|k| *k != "steps" && *k != "name" && !(allow_edit_ref && *k == "edit_ref")) {
        let allowed = if allow_edit_ref { "name, edit_ref, steps" } else { "name, steps" };
        return Err(field_error(format!("unexpected build_plan field `{unknown}`; allowed: {allowed}")));
    }
    if let Some(n) = m.get("name") {
        let s = n.as_str().ok_or_else(|| field_error("build_plan name must be a string (1..=32 lowercase [a-z0-9_-])".into()))?;
        if !spatial::valid_name(s) {
            return Err(field_error(format!(
                "invalid build_plan name {:?} ({} chars): must be 1..=32 lowercase [a-z0-9_-] characters",
                super::clip_chars(s, 48), s.chars().count()
            )));
        }
    }
    if let Some(er) = m.get("edit_ref") {
        let s = er.as_str().ok_or_else(|| field_error("build_plan edit_ref must be a string (1..=32 lowercase [a-z0-9_-])".into()))?;
        if !spatial::valid_name(s) {
            return Err(field_error(format!("invalid build_plan edit_ref {:?}: must be 1..=32 lowercase [a-z0-9_-]", super::clip_chars(s, 48))));
        }
        if !builds.iter().any(|b| b["name"].as_str() == Some(s)) {
            return Err(field_error(format!("build_plan edit_ref `{s}` does not match any remembered named build")));
        }
        if let Some(n) = m.get("name").and_then(Value::as_str) {
            if n != s {
                return Err(field_error(format!("build_plan name `{n}` conflicts with edit_ref `{s}`")));
            }
        }
    }
    let Some(steps) = m.get("steps").and_then(Value::as_array) else {
        return Err(field_error("build_plan requires 1..=256 input steps".into()));
    };
    if !(1..=256).contains(&steps.len()) {
        return Err(field_error(format!("build_plan requires 1..=256 input steps (got {})", steps.len())));
    }
    Ok(steps)
}

fn disambiguate_id(existing: &[Value], base: &str) -> String {
    if !existing.iter().any(|e| e["id"].as_str() == Some(base)) {
        return base.to_owned();
    }
    for n in 2..=64 {
        let cand = format!("{base}_{n}");
        if !existing.iter().any(|e| e["id"].as_str() == Some(cand.as_str())) {
            return cand;
        }
    }
    format!("{base}_{}", existing.len() + 1)
}

fn collect_build_steps(
    steps: &[Value],
    inherited_part: Option<&str>,
    depth: u8,
    plan: &mut spatial::PlanGeometry,
    compiled: &mut Vec<Value>,
    shells_meta: &mut Vec<Value>,
    external_edit_refs: &mut Vec<String>,
) -> Result<(), ValidationError> {
    for (i, item) in steps.iter().enumerate() {
        let label = item["skill"].as_str().or_else(|| item["op"].as_str()).unwrap_or("?");
        let mut primitive = item.clone();
        let Some(obj) = primitive.as_object_mut() else {
            return Err(field_error(format!("steps[{i}] ({label}): expected JSON object")));
        };
        let step_part = match obj.remove("part_id") {
            Some(id) => Some(parse_part_id(&id).map_err(|e| field_error(format!("steps[{i}] ({label}): {e}")))?),
            None => inherited_part.map(str::to_owned),
        };
        let step = nested_step(&primitive).map_err(|e| field_error(format!("steps[{i}] ({label}): {e}")))?;
        if step.skill == "build_plan" {
            if depth >= 2 {
                return Err(field_error(format!("steps[{i}] (build_plan): nested build_plan depth exceeds limit 2")));
            }
            if step.args_json.len() > MAX_ARGS_BYTES {
                return Err(field_error(format!("steps[{i}] (build_plan): step args_json exceeds {MAX_ARGS_BYTES}-byte limit")));
            }
            let inner_args: Value = serde_json::from_str(&step.args_json)
                .map_err(|err| field_error(format!("steps[{i}] (build_plan): step args_json is not JSON: {err}")))?;
            let inner_map = inner_args.as_object()
                .ok_or_else(|| field_error(format!("steps[{i}] (build_plan): step args_json must be a JSON object")))?;
            let inner_steps = validate_build_plan_fields(inner_map, false, &plan.builds)
                .map_err(|e| field_error(format!("steps[{i}] (build_plan): {e}")))?;
            collect_build_steps(inner_steps, step_part.as_deref(), depth + 1, plan, compiled, shells_meta, external_edit_refs)?;
            continue;
        }
        let CompiledStep { ops, shell: shell_meta, wall_edit } =
            compile_build_step(&step, plan, step_part.as_deref()).map_err(|e| field_error(format!("steps[{i}] ({label}): {e}")))?;
        if compiled.len() + ops.len() > 512 {
            return Err(field_error(format!("steps[{i}] ({label}): build_plan exceeds 512 compiled adapter steps")));
        }
        if let Some((ref ref_name, _, _)) = wall_edit {
            if plan.is_external_ref(ref_name) && !external_edit_refs.iter().any(|r| r == ref_name) {
                external_edit_refs.push(ref_name.clone());
            }
        }
        plan.index += 1;
        for (op, step_args) in ops {
            let mut child = json!({"op": op, "args": step_args, "skill": step.skill, "part_index": plan.index});
            if let Some(pname) = &step_part { child["part_id"] = json!(pname); }
            compiled.push(child);
        }
        let step_end = compiled.len();
        if let Some(mut sh) = shell_meta {
            let base = step_part.as_deref().unwrap_or("shell");
            let id = disambiguate_id(shells_meta, base);
            sh["id"] = json!(id);
            sh["step_end"] = json!(step_end);
            if shells_meta.len() < 6 { shells_meta.push(sh); }
        }
    }
    Ok(())
}

pub(super) fn skill(step: &Step, args: &Value, builds: &[Value], observed: &[spatial::dry_run::Box3]) -> Result<Option<Value>, ValidationError> {
    let name = step.skill.as_str();
    if !matches!(name, "clear_area" | "level_area" | "build_plan" | "follow_owner" | "orbit_owner" | "undo_last") { return Ok(None); }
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
                return Err(field_error(format!("unexpected level_area field `{unknown}`")));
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
            let width = (checked_integer(m, "x2", -30000000, 30000000)? - checked_integer(m, "x", -30000000, 30000000)?).abs()+1;
            let depth = (checked_integer(m, "z2", -30000000, 30000000)? - checked_integer(m, "z", -30000000, 30000000)?).abs()+1;
            let acts = ((width+1)/2)*((depth+1)/2)*(high_y-floor)+2*width*depth*(floor-low_y+1);
            if acts > 100000 {
                return Err(field_error(format!("level_area estimated action budget {acts} exceeds limit 100000")));
            }
            if m.get("fill_block").is_some_and(|b| !resource(Some(b)) ||
                ["minecraft:air","minecraft:cave_air","minecraft:void_air","minecraft:water","minecraft:lava"].contains(&b.as_str().unwrap_or(""))) {
                return Err(field_error("level_area fill_block must be a solid minecraft:block ID (not air, water, or lava)".into()));
            }
        }
        "follow_owner" => {
            if let Some(unknown) = m.keys().find(|k| *k != "dist") {
                return Err(field_error(format!("unexpected follow_owner field `{unknown}`")));
            }
            checked_integer(m, "dist", 2, 8)?;
        }
        "orbit_owner" => {
            if let Some(unknown) = m.keys().find(|k| !["radius", "height_offset", "laps"].contains(&k.as_str())) {
                return Err(field_error(format!("unexpected orbit_owner field `{unknown}`")));
            }
            let get = |key: &str, default: i64, high: i64, low: i64| match m.get(key) {
                None => Ok(default),
                Some(_) => checked_integer(m, key, low, high),
            };
            let (radius, height, laps) = (get("radius", 4, 12, 2)?, get("height_offset", 2, 8, 0)?, get("laps", 3, 10, 1)?);
            return Ok(Some(json!({"program":name,"params":{"radius":radius,"height_offset":height,"laps":laps}})));
        }
        "build_plan" => {
            let steps = validate_build_plan_fields(m, true, builds)?;
            let mut compiled = Vec::new();
            let mut shells_meta = Vec::new();
            let mut external_edit_refs = Vec::new();
            let mut plan = spatial::PlanGeometry::new(builds);
            plan.observe_shells(observed);
            collect_build_steps(steps, None, 0, &mut plan, &mut compiled, &mut shells_meta, &mut external_edit_refs)?;
            plan.validate()?;
            let mut params = json!({"steps": compiled});
            if let Some(n) = m.get("name") { params["name"] = n.clone(); }
            if let Some(er) = m.get("edit_ref") {
                params["edit_ref"] = er.clone();
            } else if external_edit_refs.len() == 1 {
                let er = &external_edit_refs[0];
                if m.get("name").and_then(Value::as_str).is_none_or(|n| n == er.as_str()) {
                    params["edit_ref"] = json!(er);
                }
            }
            if !shells_meta.is_empty() { params["shells"] = json!(shells_meta); }
            return Ok(Some(json!({"program": name, "params": params})));
        }
        _ => unreachable!(),
    }
    Ok(Some(json!({"program": name, "params": args.clone()})))
}


