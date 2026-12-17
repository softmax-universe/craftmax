//! Minecraft Brain-to-Actor program contract. Adapter calls remain separately
//! validated at final admission; assigning a program never grants world access.
use super::*;

pub(super) fn supports(job: &Job, args: &Value) -> bool {
    let required: &[&str] = match args["program"].as_str() {
        Some("clear_area") => &["mc.clear_area"],
        Some("level_area") => &["mc.clear_area", "mc.fill_area"],
        Some("follow_owner") => &["mc.follow"],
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
    let fields = ["x", "y", "z", "x2", "y2", "z2", "floor_y", "blocks"];
    if m.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err(bad());
    }
    validate_box_volume(m)?;
    integer(m, "floor_y", -2048, 2047)?;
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
    let fields = ["x", "y", "z", "x2", "y2", "z2", "block", "hollow"];
    if m.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err(bad());
    }
    validate_box_volume(m)?;
    if !resource(m.get("block")) || !m.get("hollow").is_none_or(Value::is_boolean) {
        return Err(bad());
    }
    Ok(())
}

fn parse_build_step(item: &Value) -> Result<Step, HostError> {
    let m = item.as_object().ok_or_else(bad)?;
    if m.keys().any(|k| !matches!(k.as_str(), "skill" | "args_json")) { return Err(bad()); }
    let skill = m.get("skill").and_then(Value::as_str).ok_or_else(bad)?.to_owned();
    let args_json = match m.get("args_json") {
        Some(Value::String(s)) => s.clone(),
        Some(v @ Value::Object(_)) => v.to_string(),
        _ => return Err(bad()),
    };
    Ok(Step { skill, args_json })
}

pub(super) fn diagnose_build_plan(args_json: &str) -> Option<String> {
    let v: Value = serde_json::from_str(args_json).ok()?;
    let m = v.as_object()?;
    if m.contains_key("bench") { return None; }
    if m.keys().any(|k| k != "steps") { return Some("expected {steps:[{skill,args_json},...]} or {bench:{...}}".into()); }
    let steps = m.get("steps").and_then(Value::as_array)?;
    if !(1..=256).contains(&steps.len()) { return Some(format!("steps count {} must be 1..=256", steps.len())); }
    for (i, item) in steps.iter().enumerate() {
        let Ok(step) = parse_build_step(item) else {
            return Some(format!("steps[{i}]: expected {{skill, args_json}} (args_json object or JSON string)"));
        };
        if compile_build_step(&step).is_err() {
            return Some(format!("steps[{i}] ({}): invalid arguments or unsupported step skill", super::clip_chars(&step.skill, 32)));
        }
    }
    None
}

fn compile_build_step(step: &Step) -> Result<(&'static str, Value), HostError> {
    if step.args_json.len() > MAX_ARGS_BYTES {
        return Err(bad());
    }
    let args: Value = serde_json::from_str(&step.args_json).map_err(|_| bad())?;
    let m = args.as_object().ok_or_else(bad)?;
    match step.skill.as_str() {
        "clear_area" => {
            validate_clear_area(m)?;
            Ok(("mc.clear_area", args))
        }
        "fill_area" => {
            validate_fill_area_in_plan(m)?;
            Ok(("mc.fill_area", args))
        }
        "place" | "blueprint" | "goto" => super::skill(step),
        _ => Err(bad()),
    }
}

pub(super) fn skill(step: &Step, args: &Value) -> Result<Option<Value>, HostError> {
    let name = step.skill.as_str();
    if !matches!(name, "clear_area" | "level_area" | "build_plan" | "follow_owner") { return Ok(None); }
    let m = args.as_object().ok_or_else(bad)?;
    match name {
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
        "build_plan" if m.contains_key("bench") => {
            if m.len() != 1 { return Err(bad()); }
            let steps = bench::steps(&m["bench"])?;
            return Ok(Some(json!({"program":name,"params":{"steps":steps}})));
        }
        "build_plan" => {
            if m.keys().any(|k| k != "steps") { return Err(bad()); }
            let steps = m["steps"].as_array().filter(|s| (1..=256).contains(&s.len())).ok_or_else(bad)?;
            let compiled: Result<Vec<Value>, HostError> = steps.iter().map(|item| {
                let step = parse_build_step(item)?;
                let (op, step_args) = compile_build_step(&step)?;
                Ok(json!({"op": op, "args": step_args}))
            }).collect();
            return Ok(Some(json!({"program": name, "params": {"steps": compiled?}})));
        }
        _ => unreachable!(),
    }
    Ok(Some(json!({"program": name, "params": args.clone()})))
}


