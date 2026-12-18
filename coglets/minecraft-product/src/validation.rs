//! Pre-dispatch validation and bounded, actionable planner feedback.
use super::*;

fn skill_contract(id: &str) -> String {
    let catalog: Value = serde_json::from_str(CATALOG).unwrap_or(Value::Null);
    catalog["skills"].as_array().into_iter().flatten().find(|s| s["id"] == id)
        .and_then(|s| s["description"].as_str()).map(|s| clip_chars(s, 600))
        .unwrap_or_else(|| "an installed skill ID from the catalog".into())
}

fn is_non_floor_clear_target(block: &str) -> bool {
    let b = block.rsplit(':').next().unwrap_or(block);
    b.ends_with("_log") || b.ends_with("_wood") || b.ends_with("_stem") || b.ends_with("_hyphae")
        || b.ends_with("_leaves") || b.ends_with("_sapling") || b.ends_with("_wool")
        || matches!(b, "mangrove_roots" | "muddy_mangrove_roots" | "bamboo" | "cactus" | "azalea" | "flowering_azalea")
}

fn coord(v: &Value, k: &str) -> Option<i64> {
    let val = v.get(k)?;
    val.as_i64().or_else(|| val.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64))
}

fn check_clear_floor_target(job: &Job, params: &Value) -> Result<(), String> {
    if params.get("blocks").is_some_and(Value::is_array) { return Ok(()); }
    let words: Vec<String> = job.active_request.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty()).map(|w| w.to_ascii_lowercase()).collect();
    if words.iter().any(|w| matches!(w.as_str(), "above" | "floor" | "rug" | "carpet" | "deck" | "bridge" | "platform" | "upper" | "story" | "storey")) {
        return Ok(());
    }
    let Some(look) = job.command_owner_snapshot.as_ref().and_then(|s| s.get("looking_at")) else { return Ok(()); };
    let (Some(block), Some(lx), Some(ly), Some(lz), Some(fy)) = (
        look.get("block").and_then(Value::as_str),
        coord(look, "x"), coord(look, "y"), coord(look, "z"), coord(params, "floor_y"),
    ) else { return Ok(()); };
    if !is_non_floor_clear_target(block) { return Ok(()); }
    let (Some(x), Some(x2), Some(y), Some(y2), Some(z), Some(z2)) = (
        coord(params, "x"), coord(params, "x2"), coord(params, "y"), coord(params, "y2"), coord(params, "z"), coord(params, "z2"),
    ) else { return Ok(()); };
    let min_y = y.min(y2).max(fy + 1);
    let max_y = y.max(y2);
    if lx >= x.min(x2) && lx <= x.max(x2) && lz >= z.min(z2) && lz <= z.max(z2)
        && max_y > ly && min_y > ly && min_y <= ly + 4 {
        return Err(format!("clear_floor_excludes_target: clear box y={min_y}..{max_y} (floor_y={fy}) excludes looking_at.y ({ly}) on {block}, leaving the bottom/stump standing; mc.clear_area only clears y > floor_y, so query {{what:\"structure\",seed:{{x:{lx},y:{ly},z:{lz}}}}} or ground first and set both floor_y < {ly} and y <= {ly}"));
    }
    Ok(())
}

fn is_deictic_target_request(req: &str) -> bool {
    let lower = req.to_ascii_lowercase();
    let words: Vec<&str> = lower.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).collect();
    if words.is_empty() || words.iter().any(|w| matches!(*w,
        "what" | "how" | "why" | "where" | "who" | "when" | "which" | "follow" | "come" | "spawn" | "summon"
        | "chest" | "barrel" | "hopper" | "furnace" | "container" | "shulker" | "entity" | "entities"
        | "animal" | "mob" | "villager" | "helper" | "player" | "item" | "items" | "drop" | "dropped"
        | "pickup" | "craft" | "recipe" | "inventory")) {
        return false;
    }
    if lower.contains("x=") || lower.contains("y=") || lower.contains("z=")
        || lower.contains("x:") || lower.contains("y:") || lower.contains("z:")
        || words.windows(3).any(|w| w.iter().all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))) {
        return false;
    }
    let has_verb = words.iter().any(|w| matches!(*w,
        "pick" | "clear" | "cut" | "chop" | "dig" | "break" | "mine" | "remove" | "destroy" | "tear"
        | "demolish" | "level" | "flatten" | "replace" | "recolor" | "paint" | "expand" | "enlarge"
        | "shrink" | "extend" | "trim" | "harvest" | "gather" | "collect" | "build" | "put" | "place"
        | "make" | "fill" | "drain" | "empty" | "clean" | "wipe" | "get" | "take" | "grab"));
    if !has_verb { return false; }
    words.iter().enumerate().any(|(i, w)| {
        if !matches!(*w, "this" | "these" | "that" | "those") { return false; }
        if *w == "that" && i > 0 && words[i - 1] == "so" { return false; }
        let mut j = i + 1;
        while j < words.len() && matches!(words[j], "all" | "of" | "same") { j += 1; }
        j >= words.len() || !matches!(words[j],
            "is" | "are" | "was" | "were" | "has" | "have" | "had" | "can" | "could"
            | "will" | "would" | "should" | "may" | "might" | "looks" | "seems" | "goes" | "makes" | "needs" | "fits")
    })
}

fn looking_at_xyz(job: &Job) -> Option<(i64, i64, i64, &str)> {
    let look = job.command_owner_snapshot.as_ref()?.get("looking_at")?;
    Some((coord(look, "x")?, coord(look, "y")?, coord(look, "z")?,
        look.get("block").and_then(Value::as_str).unwrap_or("target")))
}

fn pos_xyz(v: &Value) -> Option<(i64, i64, i64)> {
    Some((coord(v, "x")?, coord(v, "y")?, coord(v, "z")?))
}

fn current_helper_pos(job: &Job, obs_pos: Option<&Value>) -> Option<(i64, i64, i64)> {
    let obs = obs_pos.and_then(pos_xyz);
    let mut saw_non_goto_world = false;
    for raw in job.receipts.iter().rev() {
        let Ok(r) = serde_json::from_str::<Value>(raw) else { continue; };
        if r["superseded"] == true { continue; }
        let op = r["op"].as_str().unwrap_or("");
        if op == "mc.goto" && r["outcome"]["result"]["status"] == "done" {
            if saw_non_goto_world { if let Some(p) = obs { return Some(p); } }
            if let Some(p) = pos_xyz(&r["outcome"]["result"]["evidence"]["pos"]) { return Some(p); }
            if let Some(p) = r["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).and_then(|a| pos_xyz(&a)) { return Some(p); }
        } else if matches!(op, "mc.dig" | "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "actor.assign_program") {
            saw_non_goto_world = true;
        }
    }
    if saw_non_goto_world { if let Some(p) = obs { return Some(p); } }
    job.start_pos.as_ref().and_then(pos_xyz).or(obs)
}

fn near_gaze(a: (i64, i64, i64), b: (i64, i64, i64)) -> bool {
    (a.0 - b.0).abs() <= 8 && (a.2 - b.2).abs() <= 8 && (a.1 - b.1).abs() <= 16
}

pub(super) fn steps_xz_bounds(steps: &Value) -> Option<(i64, i64, i64, i64)> {
    let mut bounds: Option<(i64, i64, i64, i64)> = None;
    for s in steps.as_array()? {
        let (op, a) = (s["op"].as_str().unwrap_or(""), &s["args"]);
        let b = match op {
            "mc.dig" | "mc.place" => coord(a, "x").zip(coord(a, "z")).map(|(x, z)| (x, x, z, z)),
            "mc.blueprint" => coord(a, "x").zip(coord(a, "z")).map(|(x, z)| {
                let sx = coord(&a["size"], "x").unwrap_or(1).max(1) - 1;
                let sz = coord(&a["size"], "z").unwrap_or(1).max(1) - 1;
                (x, x + sx, z, z + sz)
            }),
            "mc.fill_area" | "mc.clear_area" => match (coord(a, "x"), coord(a, "x2"), coord(a, "z"), coord(a, "z2")) {
                (Some(x), Some(x2), Some(z), Some(z2)) => Some((x.min(x2), x.max(x2), z.min(z2), z.max(z2))),
                _ => None,
            },
            _ => None,
        };
        if let Some((x0, x1, z0, z1)) = b {
            bounds = Some(bounds.map_or((x0, x1, z0, z1), |(ax0, ax1, az0, az1)| (ax0.min(x0), ax1.max(x1), az0.min(z0), az1.max(z1))));
        }
    }
    bounds
}

fn step_near_xz(op: &str, args: &Value, lx: i64, lz: i64, r: i64) -> bool {
    match op {
        "mc.dig" | "mc.place" => coord(args, "x").zip(coord(args, "z")).is_some_and(|(x, z)| (x - lx).abs() <= r && (z - lz).abs() <= r),
        "mc.blueprint" => coord(args, "x").zip(coord(args, "z")).is_some_and(|(x, z)| {
            let sx = coord(&args["size"], "x").unwrap_or(1).max(1) - 1;
            let sz = coord(&args["size"], "z").unwrap_or(1).max(1) - 1;
            lx >= x - r && lx <= x + sx + r && lz >= z - r && lz <= z + sz + r
        }),
        "mc.fill_area" | "mc.clear_area" | "clear_area" | "level_area" => {
            let (Some(x), Some(x2), Some(z), Some(z2)) = (coord(args, "x"), coord(args, "x2"), coord(args, "z"), coord(args, "z2")) else { return false; };
            lx >= x.min(x2) - r && lx <= x.max(x2) + r && lz >= z.min(z2) - r && lz <= z.max(z2) + r
        }
        _ => false,
    }
}

fn check_gaze_done_touched(job: &Job, decision: &Decision, obs_pos: Option<&Value>) -> Result<(), String> {
    let empty_actions = decision.action.is_none() && decision.actions.as_ref().is_none_or(Vec::is_empty);
    if !empty_actions || !matches!(decision.disposition, Some(Disposition::Done)) || job.receipts.is_empty()
        || !is_deictic_target_request(&job.active_request) { return Ok(()); }
    let Some((lx, ly, lz, block)) = looking_at_xyz(job) else { return Ok(()); };
    let mut pos = job.start_pos.as_ref().and_then(pos_xyz).or_else(|| obs_pos.and_then(pos_xyz));
    let mut touched_or_verified = false;
    for raw in &job.receipts {
        let Ok(r) = serde_json::from_str::<Value>(raw) else { continue; };
        if r["superseded"] == true { continue; }
        let op = r["op"].as_str().unwrap_or("");
        let args = r["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
        if op == "mc.goto" && r["outcome"]["result"]["status"] == "done" {
            pos = pos_xyz(&r["outcome"]["result"]["evidence"]["pos"]).or_else(|| pos_xyz(&args)).or(pos);
        } else if op == "mc.query" && r["outcome"]["result"]["status"] == "done" {
            let what = args["what"].as_str().unwrap_or("");
            if what == "nearest_blocks" && pos.is_some_and(|p| near_gaze(p, (lx, ly, lz))) { touched_or_verified = true; }
            if what == "structure" && pos_xyz(&args["seed"]).or(pos).is_some_and(|s| near_gaze(s, (lx, ly, lz))) { touched_or_verified = true; }
        } else if op == "actor.assign_program" {
            let prog = args["program"].as_str().unwrap_or("");
            if matches!(prog, "clear_area" | "level_area") && step_near_xz(prog, &args["params"], lx, lz, 6) { touched_or_verified = true; }
            else if args["bounds"].as_array().and_then(|b| Some((b.first()?.as_i64()?, b.get(1)?.as_i64()?, b.get(2)?.as_i64()?, b.get(3)?.as_i64()?)))
                .is_some_and(|(x0, x1, z0, z1)| lx >= x0 - 6 && lx <= x1 + 6 && lz >= z0 - 6 && lz <= z1 + 6) { touched_or_verified = true; }
            else if prog == "build_plan" && args["params"]["steps"].as_array().into_iter().flatten().any(|s|
                s["op"].as_str().is_some_and(|sop| step_near_xz(sop, &s["args"], lx, lz, 6))) { touched_or_verified = true; }
        } else if step_near_xz(op, &args, lx, lz, 6) {
            touched_or_verified = true;
        }
    }
    if !touched_or_verified {
        return Err(format!("gaze_target_untouched: no world action or query ran at command_owner_snapshot.looking_at ({lx},{ly},{lz} {block}); go to ({lx},{ly},{lz}) with r:2, query nearest_blocks/structure there, and act on the owner's pointed target before claiming done"));
    }
    Ok(())
}

pub(super) fn decision(job: &Job, raw: &str, learned: &[learned::Recipe], obs_pos: Option<&Value>)
    -> Result<(Decision, Vec<(&'static str, Value)>), String> {
    let decision: Decision = serde_json::from_str(raw).map_err(|e| format!("Decision: {}", clip_chars(&e.to_string(), 300)))?;
    if decision.reply.as_deref().is_some_and(|s| s.len() > 1024 || s.chars().any(|c| c.is_control() && c != '\n')) {
        return Err("Decision.reply: maximum 1024 bytes, no control characters except newline".into());
    }
    if decision.thought.as_deref().is_some_and(|s| s.trim().is_empty() || s.chars().count() > 160 || s.chars().any(char::is_control)) {
        return Err("Decision.thought: nonempty, maximum 160 characters, no control characters".into());
    }
    if decision.goal_title.as_deref().is_some_and(|s| !bounded(s, 240) || s.chars().any(char::is_control)) {
        return Err("Decision.goal_title: nonempty, maximum 240 bytes, no control characters".into());
    }
    if decision.build_brief.as_deref().is_some_and(|s| !bounded(s, 2048) || s.chars().any(char::is_control)) {
        return Err("Decision.build_brief: nonempty, maximum 2048 bytes, no control characters".into());
    }
    let call = calls(job, &decision, learned, obs_pos)?;
    check_gaze_done_touched(job, &decision, obs_pos)?;
    Ok((decision, call))
}

/// Validate a decision's step(s) into `(op, args)` pairs for this job.
fn calls(
    job: &Job,
    decision: &Decision,
    learned: &[learned::Recipe],
    obs_pos: Option<&Value>,
) -> Result<Vec<(&'static str, Value)>, String> {
    let steps: Vec<&Step> = match (&decision.action, &decision.actions) {
        (Some(_), Some(batch)) if !batch.is_empty() => return Err("Decision: use action or actions, not both".into()),
        (Some(step), _) => vec![step],
        (None, Some(batch)) if batch.len() <= MAX_BATCH => batch.iter().collect(),
        (None, Some(_)) => return Err(format!("Decision.actions: at most {MAX_BATCH} steps")),
        (None, None) => vec![],
    };
    let actor_recipe = if steps.len() == 1 { learned.iter().find(|r| r.id == steps[0].skill) } else { None };
    let mut expanded = Vec::new();
    for step in steps {
        if let Some(recipe) = learned.iter().find(|r| r.id == step.skill) {
            if recipe.is_script() {
                recipe.call(&step.args_json)?;
                expanded.push(step);
                continue;
            }
            if step.args_json != "{}" {
                return Err(format!("skill {}: learned recipe args_json must be {{}}", step.skill));
            }
            expanded.extend(recipe.steps.iter());
        } else {
            expanded.push(step);
        }
    }
    if expanded.len() > MAX_BATCH {
        return Err(format!("Decision.actions: expanded recipes exceed {MAX_BATCH} steps"));
    }
    let build_op = |op: &str| matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "mc.dig");
    let mut building = job.build_plan.is_some() || job.receipts.iter().any(|raw|
        serde_json::from_str::<Value>(raw).is_ok_and(|r| r["superseded"] != true && r["op"].as_str().is_some_and(build_op)));
    let mut fresh_queries = Vec::new();
    let mut helper_pos = current_helper_pos(job, obs_pos);
    let gaze_target = looking_at_xyz(job).filter(|_| is_deictic_target_request(&job.active_request));
    // Reads may be separated by other reads/local lookups, but any world action
    // (including uncertain work) invalidates the cache and permits verification.
    for raw in job.receipts.iter().rev() {
        let Ok(receipt) = serde_json::from_str::<Value>(raw) else { break; };
        let op = receipt["op"].as_str().unwrap_or("");
        if op == "mc.query" && receipt["outcome"]["result"]["status"] == "done" {
            if let Some(args) = receipt["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                fresh_queries.push(args);
            }
        } else if op != "mc.query" && !op.starts_with("kb.") { break; }
    }
    let calls: Vec<_> = expanded
        .into_iter()
        .map(|step| {
            if let Some(script) = learned.iter().find(|r| r.id == step.skill && r.is_script()) {
                return Ok(("learned.script", script.call(&step.args_json)?));
            }
            let mut call = skill(step).map_err(|error| {
                let reason = if step.args_json.len() > super::max_args_bytes(&step.skill) { "args_json exceeds byte limit".into() }
                    else if let Err(error) = serde_json::from_str::<Value>(&step.args_json) { format!("args_json is not JSON: {error}") }
                    else { format!("invalid arguments ({error:?}); expected {}", skill_contract(&step.skill)) };
                format!("skill {}: {reason}", clip_chars(&step.skill, 64))
            })?;
            if call.0 == "actor.assign_program" {
                if !actor::supports(job, &call.1) { return Err("Actor program requires unadvertised operations".into()); }
                if call.1["program"] == "clear_area" { check_clear_floor_target(job, &call.1["params"])?; }
                else if call.1["program"] == "build_plan" {
                    for s in call.1["params"]["steps"].as_array().into_iter().flatten() {
                        if s["op"] == "mc.clear_area" { check_clear_floor_target(job, &s["args"])?; }
                    }
                }
            }
            if call.0 == "mc.follow" && building {
                return Err("follow_superseded_by_build: continue the active build; only a new owner follow request may replace it".into());
            }
            building |= build_op(call.0);
            if call.0 == "mc.query" {
                if call.1["what"] == "nearest_blocks"
                    && let Some((lx, ly, lz, block)) = gaze_target
                    && let Some(hp) = helper_pos
                    && !near_gaze(hp, (lx, ly, lz))
                {
                    return Err(format!("gaze_target_beyond_range: command_owner_snapshot.looking_at ({lx},{ly},{lz} {block}) is outside nearest_blocks range from helper's current pos ({},{},{}); emit mc.goto ({lx},{ly},{lz}, r:2) or clear_area centered at ({lx},{ly},{lz}) first instead of querying unrelated blocks near helper", hp.0, hp.1, hp.2));
                }
                if fresh_queries.contains(&call.1) {
                    return Err("duplicate_fresh_query: use the successful query receipt for concrete actions, or explain the missing evidence; no identical query until intervening world work".into());
                }
                fresh_queries.push(call.1.clone());
            } else if call.0.starts_with("mc.") {
                fresh_queries.clear();
                if call.0 == "mc.goto" { helper_pos = pos_xyz(&call.1).or(helper_pos); }
            }
            if call.0 == "mc.follow" { call.1["seconds"] = json!(call.1["seconds"].as_u64().unwrap_or(5).min(5)); }
            if call.0 == "local.plan" {
                // Local planners consume one round and cannot share a physical batch.
                if decision.action.is_none() { return Err(format!("skill {}: local planning requires a single action, not an actions batch", step.skill)); }
                Ok(call)
            } else {
                job.supports(call.0).then_some(call).ok_or_else(|| format!("skill {}: operation not advertised by this body", step.skill))
            }
        })
        .collect::<Result<_, _>>()?;
    // A validated installed recipe is one asynchronous Body program, not a new
    // planner round per primitive. Keep nonphysical/local recipes on their path.
    if let Some(recipe) = actor_recipe {
        if calls.iter().all(|(op, _)| op.starts_with("mc.")) {
            let steps: Vec<_> = calls.into_iter().map(|(op, args)| json!({"op":op,"args":args})).collect();
            return Ok(vec![("actor.assign_program", json!({"program":recipe.id,"params":{"steps":steps}}))]);
        }
    }
    Ok(calls)
}
