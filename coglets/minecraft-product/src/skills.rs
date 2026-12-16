//! Finite installed skill catalog validation; no dispatch authority.
use super::*;

/// Finite installed code, not arbitrary model-selected capability names. The
/// Connector and Paper still enforce capability, owner, claim, stock and reach.
pub fn skill(step: &Step) -> Result<(&'static str, Value), HostError> {
    if step.args_json.len() > MAX_ARGS_BYTES {
        return Err(bad());
    }
    let args: Value = serde_json::from_str(&step.args_json).map_err(|_| bad())?;
    let m = args.as_object().ok_or_else(bad)?;
    if let Some(program) = actor::skill(step, &args)? { return Ok(("actor.assign_program", program)); }
    if architecture::is_planning(&step.skill) {
        return Ok(("local.plan", architecture::normalize(&step.skill, &args)?));
    }
    let (op, allowed): (&str, &[&str]) = match step.skill.as_str() {
        "request_capability" | "factory_ticket" => ("factory.request", factory::FIELDS),
        "come" => ("mc.goto", &[]),
        "goto" => ("mc.goto", &["x", "y", "z", "r", "entity", "player"]),
        "query" => ("mc.query", &["what"]),
        "dig" => ("mc.dig", &["x", "y", "z", "expectedBlock"]),
        "place" => ("mc.place", &["x", "y", "z", "block", "face"]),
        "fill_area" => (
            "mc.fill_area",
            &["x", "y", "z", "x2", "y2", "z2", "block", "hollow"],
        ),
        "blueprint" => ("mc.blueprint", &["x", "y", "z", "shape", "block", "size"]),
        "follow" => ("mc.follow", &["dist", "seconds", "entity", "player"]),
        "give" => ("mc.give", &["count"]),
        "stop" => ("mc.stop", &[]),
        "kb_search" => ("kb.search", &["q", "category", "k"]),
        "kb_read" => ("kb.read", &["id"]),
        _ => return Err(bad()),
    };
    if op == "factory.request" {
        factory::validate(m)?;
    }
    if m.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(bad());
    }
    if matches!(step.skill.as_str(), "dig" | "place") || (step.skill == "goto" && m.contains_key("x")) {
        for (key, low, high) in AXES {
            integer(m, key, low, high)?;
        }
    }
    if matches!(step.skill.as_str(), "goto" | "follow") {
        let selectors = ["entity", "player"].iter().filter(|k| m.contains_key(**k)).count();
        let coordinates = ["x", "y", "z"].iter().filter(|k| m.contains_key(**k)).count();
        if selectors > 1 || (selectors > 0 && coordinates > 0) || (coordinates > 0 && coordinates != 3) {
            return Err(bad());
        }
        for key in ["entity", "player"] {
            if let Some(v) = m.get(key) {
                let id = v.as_str().ok_or_else(bad)?;
                let prefix_ok = if key == "player" { id.starts_with("p_") }
                    else { id.starts_with("e_") || id.starts_with("h_") };
                if !prefix_ok || id.len() < 3 || id.len() > 72
                    || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') {
                    return Err(bad());
                }
            }
        }
    }
    match step.skill.as_str() {
        "fill_area" | "clear_area" | "blueprint" => area(&step.skill, m)?,
        "follow" => {
            integer(m, "dist", 2, 8)?;
            integer(m, "seconds", 1, 60)?;
        }
        _ => {}
    }
    let short = |key: &str, max: usize| {
        m.get(key).is_none_or(|v| {
            v.as_str()
                .is_some_and(|t| t.len() <= max && !t.chars().any(char::is_control))
        })
    };
    if (step.skill == "kb_search"
        && (!short("q", 200)
            || !short("category", 24)
            || (!m.contains_key("q") && !m.contains_key("category"))
            || m.get("k")
                .is_some_and(|v| !v.as_u64().is_some_and(|n| (1..=10).contains(&n)))))
        || (step.skill == "kb_read"
            && (!m.get("id").is_some_and(|v| v.is_string()) || !short("id", 120)))
    {
        return Err(bad());
    }
    if m.get("r")
        .is_some_and(|v| !v.as_u64().is_some_and(|n| (1..=8).contains(&n)))
        || (step.skill == "query"
            && ![
                "inventory",
                "nearest_blocks",
                "entities",
                "clear_path",
                "ground",
                "owner",
            ]
            .contains(&m.get("what").and_then(Value::as_str).unwrap_or("")))
        || (step.skill == "give"
            && !m
                .get("count")
                .and_then(Value::as_u64)
                .is_some_and(|n| (1..=64).contains(&n)))
        || (step.skill == "place" && !resource(m.get("block")))
        || (m.contains_key("expectedBlock") && !resource(m.get("expectedBlock")))
        || m.get("face").is_some_and(|v| {
            !["top", "bottom", "north", "south", "east", "west", "side"]
                .contains(&v.as_str().unwrap_or(""))
        })
    {
        return Err(bad());
    }
    Ok((op, args))
}
