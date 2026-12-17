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

pub(super) fn skill(step: &Step, args: &Value) -> Result<Option<Value>, HostError> {
    let name = step.skill.as_str();
    if !matches!(name, "clear_area" | "level_area" | "build_plan" | "follow_owner") { return Ok(None); }
    let m = args.as_object().ok_or_else(bad)?;
    match name {
        "clear_area" | "level_area" => {
            let fields: &[&str] = if name == "level_area" { &["x","y","z","x2","y2","z2","floor_y","fill_block"] }
                else { &["x","y","z","x2","y2","z2","floor_y","blocks"] };
            if m.keys().any(|k| !fields.contains(&k.as_str())) { return Err(bad()); }
            let mut volume = 1_i64;
            for (key, low, high) in AXES {
                let a = integer(m, key, low, high)?;
                let b = integer(m, &format!("{key}2"), low, high)?;
                volume = volume.checked_mul((b-a).abs()+1).ok_or_else(bad)?;
                if volume > 262144 { return Err(bad()); }
            }
            let floor = integer(m, "floor_y", -2048, 2047)?;
            if name == "level_area" {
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
            if m.get("blocks").is_some_and(|v| !v.as_array().is_some_and(|a|
                (1..=16).contains(&a.len()) && a.iter().all(|b| resource(Some(b))) &&
                // Bounded duplicate scan avoids HashSet's WASI random_get import.
                a.iter().enumerate().all(|(i, b)| !a[..i].contains(b)))) { return Err(bad()); }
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
            for item in steps {
                let step: Step = serde_json::from_value(item.clone()).map_err(|_| bad())?;
                if !matches!(step.skill.as_str(), "place" | "fill_area" | "blueprint" | "goto") { return Err(bad()); }
                super::skill(&step)?;
            }
        }
        _ => unreachable!(),
    }
    let params = if name == "build_plan" {
        let steps: Result<Vec<Value>, HostError> = m["steps"].as_array().ok_or_else(bad)?.iter().map(|item| {
            let step: Step = serde_json::from_value(item.clone()).map_err(|_| bad())?;
            let (op, args) = super::skill(&step)?;
            Ok(json!({"op":op,"args":args}))
        }).collect();
        json!({"steps":steps?})
    } else { args.clone() };
    Ok(Some(json!({"program":name,"params":params})))
}


