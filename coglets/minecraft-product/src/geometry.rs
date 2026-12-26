//! Bounded Minecraft geometry and resource argument validation.
use super::{HostError, Map, Step, Value, actor, architecture, bad, factory, geometry};

/// Finite installed code, not arbitrary model-selected capability names. The
/// Connector and Paper still enforce capability, owner, claim, stock and reach.
pub fn skill(step: &Step) -> Result<(&'static str, Value), HostError> {
    skill_with_memory(step, &[])
}

/// Keep planner diagnostics separate from the guest host's fixed error vocabulary.
#[derive(Debug)]
pub(crate) enum ValidationError {
    Host(HostError),
    Field(String),
}
impl From<HostError> for ValidationError {
    fn from(error: HostError) -> Self {
        Self::Host(error)
    }
}
impl std::fmt::Display for ValidationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Host(error) => write!(f, "invalid arguments ({error:?})"),
            Self::Field(reason) => f.write_str(reason),
        }
    }
}
pub(super) fn field_error(reason: String) -> ValidationError {
    ValidationError::Field(reason)
}
fn shown(value: Option<&Value>) -> String {
    value.map_or_else(
        || "<missing>".into(),
        |v| super::clip_chars(&v.to_string(), 80),
    )
}
pub(super) fn checked_integer(
    args: &Map<String, Value>,
    key: &str,
    low: i64,
    high: i64,
) -> Result<i64, ValidationError> {
    let value = args.get(key);
    let n = value.and_then(Value::as_i64).ok_or_else(|| {
        field_error(format!(
            "{key}={} must be an integer in {low}..={high}",
            shown(value)
        ))
    })?;
    if !(low..=high).contains(&n) {
        return Err(field_error(format!(
            "{key}={n} out of range {low}..={high}"
        )));
    }
    Ok(n)
}

/// Like `skill`, resolving named build anchors against remembered `builds`.
pub fn skill_with_memory(
    step: &Step,
    builds: &[Value],
) -> Result<(&'static str, Value), HostError> {
    validate_skill_with_memory(step, builds).map_err(|error| match error {
        ValidationError::Host(error) => error,
        ValidationError::Field(_) => bad(),
    })
}

pub(crate) fn validate_skill_with_memory(
    step: &Step,
    builds: &[Value],
) -> Result<(&'static str, Value), ValidationError> {
    if step.args_json.len() > super::max_args_bytes(&step.skill) {
        return Err(bad().into());
    }
    let args: Value = serde_json::from_str(&step.args_json).map_err(|_| bad())?;
    let m = args.as_object().ok_or_else(bad)?;
    if let Some(program) = actor::skill(step, &args, builds)? {
        return Ok(("actor.assign_program", program));
    }
    if architecture::is_planning(&step.skill) {
        return Ok(("local.plan", architecture::normalize(&step.skill, &args)?));
    }
    let (op, allowed): (&str, &[&str]) = match step.skill.as_str() {
        "request_capability" | "factory_ticket" => ("factory.request", factory::FIELDS),
        "come" => ("mc.goto", &[]),
        "goto" => ("mc.goto", &["x", "y", "z", "r", "entity", "player"]),
        "query" => (
            "mc.query",
            &[
                "what",
                "seed",
                "floor_y",
                "center",
                "radius",
                "pad_width",
                "pad_depth",
                "prefer",
                "avoid_crafted",
                "from",
                "to",
                "mode",
                "max_steps",
                "min",
                "max",
            ],
        ),
        "dig" => ("mc.dig", &["x", "y", "z", "expectedBlock"]),
        "place" => (
            "mc.place",
            &["x", "y", "z", "block", "face", "state", "orient"],
        ),
        "fill_area" => (
            "mc.fill_area",
            &["x", "y", "z", "x2", "y2", "z2", "block", "hollow", "mode"],
        ),
        "blueprint" => ("mc.blueprint", &["x", "y", "z", "shape", "block", "size"]),
        "follow" => ("mc.follow", &["dist", "seconds", "entity", "player"]),
        "spawn_entity" => ("mc.spawn_entity", &["entity", "count", "x", "y", "z"]),
        "take" => ("mc.take", &["x", "y", "z", "item", "count"]),
        "store" => ("mc.store", &["x", "y", "z", "item", "count"]),
        "view_container" => ("mc.view_container", &["x", "y", "z"]),
        "pickup" => ("mc.pickup", &[]),
        "stop" => ("mc.stop", &[]),
        "kb_search" => ("kb.search", &["q", "category", "k"]),
        "kb_read" => ("kb.read", &["id"]),
        "skill_search" => ("skill.search", &["query", "prefix", "limit"]),
        "skill_read" => ("skill.read", &["id"]),
        "skill_run" => ("skill.run", &["id", "params"]),
        _ => return Err(bad().into()),
    };
    if op == "factory.request" {
        factory::validate(m)?;
    }
    if m.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(bad().into());
    }
    if matches!(
        step.skill.as_str(),
        "dig" | "place" | "take" | "store" | "view_container"
    ) || (step.skill == "goto" && m.contains_key("x"))
    {
        for (key, low, high) in AXES {
            integer(m, key, low, high)?;
        }
    }
    if matches!(step.skill.as_str(), "goto" | "follow") {
        let selectors = ["entity", "player"]
            .iter()
            .filter(|k| m.contains_key(**k))
            .count();
        let coordinates = ["x", "y", "z"]
            .iter()
            .filter(|k| m.contains_key(**k))
            .count();
        if selectors > 1
            || (selectors > 0 && coordinates > 0)
            || (coordinates > 0 && coordinates != 3)
            || (step.skill == "goto" && selectors == 0 && coordinates == 0)
        {
            return Err(bad().into());
        }
        for key in ["entity", "player"] {
            if let Some(v) = m.get(key) {
                let id = v.as_str().ok_or_else(bad)?;
                let prefix_ok = if key == "player" {
                    id.starts_with("p_")
                } else {
                    id.starts_with("e_") || id.starts_with("h_")
                };
                if !prefix_ok
                    || id.len() < 3
                    || id.len() > 72
                    || !id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
                {
                    return Err(bad().into());
                }
            }
        }
    }
    match step.skill.as_str() {
        "spawn_entity" => geometry::spawn_entity(m)?,
        "fill_area" | "clear_area" | "blueprint" => area(&step.skill, m)?,
        "query" | "take" | "store" | "place" => geometry::extras(&step.skill, m)?,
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
    if step.skill == "skill_search"
        && (!short("query", 128)
            || !short("prefix", 48)
            || m.get("limit")
                .is_some_and(|v| !v.as_u64().is_some_and(|n| (1..=8).contains(&n))))
    {
        return Err(bad().into());
    }
    if matches!(step.skill.as_str(), "skill_read" | "skill_run") {
        if !m
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(valid_path_id)
            || m.get("params")
                .is_some_and(|v| !v.is_object() || v.to_string().len() > 4096)
        {
            return Err(bad().into());
        }
    }
    if (step.skill == "kb_search"
        && (!short("q", 200)
            || !short("category", 24)
            || (!m.contains_key("q") && !m.contains_key("category"))
            || m.get("k")
                .is_some_and(|v| !v.as_u64().is_some_and(|n| (1..=10).contains(&n)))))
        || (step.skill == "kb_read"
            && (!m.get("id").is_some_and(|v| v.is_string()) || !short("id", 120)))
    {
        return Err(bad().into());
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
                "structure",
                "heightmap",
                "can_reach",
                "voxel_projection",
            ]
            .contains(&m.get("what").and_then(Value::as_str).unwrap_or("")))
        || (matches!(step.skill.as_str(), "take" | "store")
            && !m
                .get("count")
                .and_then(Value::as_u64)
                .is_some_and(|n| (1..=64).contains(&n)))
        || (step.skill == "place" && !placeable(m.get("block")))
        || (m.contains_key("expectedBlock") && !resource(m.get("expectedBlock")))
        || m.get("face").is_some_and(|v| {
            !["top", "bottom", "north", "south", "east", "west", "side"]
                .contains(&v.as_str().unwrap_or(""))
        })
    {
        return Err(bad().into());
    }
    Ok((op, args))
}
/// Installed skill IDs have two or three bounded lowercase path components.
pub(crate) fn valid_path_id(id: &str) -> bool {
    let parts: Vec<_> = id.split('/').collect();
    (2..=3).contains(&parts.len())
        && parts.iter().enumerate().all(|(i, part)| {
            let max = if i == 0 { 32 } else { 64 };
            !part.is_empty()
                && part.len() <= max
                && part.as_bytes()[0].is_ascii_lowercase()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
        })
}
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
pub struct Pos {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}
impl Pos {
    pub fn below(self) -> Self {
        Self {
            y: self.y - 1,
            ..self
        }
    }
    pub fn neighbors(self) -> [Self; 6] {
        [
            Self {
                x: self.x + 1,
                ..self
            },
            Self {
                x: self.x - 1,
                ..self
            },
            Self {
                y: self.y + 1,
                ..self
            },
            self.below(),
            Self {
                z: self.z + 1,
                ..self
            },
            Self {
                z: self.z - 1,
                ..self
            },
        ]
    }
    pub fn distance(self, q: Self) -> i64 {
        (i64::from(self.x) - i64::from(q.x)).abs()
            + (i64::from(self.y) - i64::from(q.y)).abs()
            + (i64::from(self.z) - i64::from(q.z)).abs()
    }
}
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Facing {
    #[default]
    North,
    East,
    South,
    West,
}
impl Facing {
    pub fn translate(self, anchor: Pos, relative: Pos) -> Result<Pos, String> {
        if [relative.x, relative.y, relative.z]
            .iter()
            .any(|n| !(-4096..=4096).contains(n))
        {
            return Err("relative coordinate out of bounds".into());
        }
        let (x, z) = match self {
            Self::North => (relative.x, relative.z),
            Self::East => (-relative.z, relative.x),
            Self::South => (-relative.x, -relative.z),
            Self::West => (relative.z, -relative.x),
        };
        let p = Pos {
            x: anchor.x.checked_add(x).ok_or("coordinate overflow")?,
            y: anchor
                .y
                .checked_add(relative.y)
                .ok_or("coordinate overflow")?,
            z: anchor.z.checked_add(z).ok_or("coordinate overflow")?,
        };
        if !(-30_000_000..=30_000_000).contains(&p.x)
            || !(-30_000_000..=30_000_000).contains(&p.z)
            || !(-2048..=2047).contains(&p.y)
        {
            return Err("world coordinate out of bounds".into());
        }
        Ok(p)
    }
}

#[cfg(test)]
mod fill_mode_tests {
    use super::*;
    #[test]
    fn modes_validate_for_standalone_and_plan() {
        for mode in [
            serde_json::json!("replace_air"),
            serde_json::json!("replace_natural"),
            serde_json::json!("overwrite"),
            Value::Null,
            serde_json::json!("force"),
        ] {
            let a = serde_json::json!({"x":0,"y":1,"z":0,"x2":1,"y2":1,"z2":0,"block":"minecraft:stone","mode":mode});
            let step = Step {
                skill: "fill_area".into(),
                args_json: a.to_string(),
            };
            assert_eq!(skill(&step).is_ok(), mode.is_string() && mode != "force");
            let plan = Step {
                skill: "build_plan".into(),
                args_json: serde_json::json!({"steps":[{"skill":"fill_area","args_json":a}]})
                    .to_string(),
            };
            assert_eq!(skill(&plan).is_ok(), mode.is_string() && mode != "force");
        }
        let step = Step {
            skill: "undo_last".into(),
            args_json: "{}".into(),
        };
        let (op, args) = skill(&step).unwrap();
        assert_eq!(op, "actor.assign_program");
        assert_eq!(args["program"], "undo_last");
        assert_eq!(args["params"], serde_json::json!({}));
        assert!(
            skill(&Step {
                skill: "undo_last".into(),
                args_json: "{\"force\":true}".into()
            })
            .is_err()
        );
    }
}
pub(super) fn fill_mode(v: Option<&Value>) -> bool {
    v.is_none_or(|v| {
        matches!(
            v.as_str(),
            Some("replace_air" | "replace_natural" | "overwrite")
        )
    })
}

pub(super) const AIR_FILL_HINT: &str = "mc.fill_area cannot place air; use clear_area to remove blocks (add `blocks` to clear only specific crafted blocks)";

pub(super) fn is_air(v: Option<&Value>) -> bool {
    matches!(
        v.and_then(Value::as_str),
        Some("minecraft:air" | "minecraft:cave_air" | "minecraft:void_air")
    )
}

// Placement never means deletion. Keep air available to observation/dig filters.
pub(super) fn placeable(v: Option<&Value>) -> bool {
    resource(v) && !is_air(v)
}

pub(super) fn resource(v: Option<&Value>) -> bool {
    v.and_then(Value::as_str).is_some_and(|s| {
        let mut parts = s.split(':');
        let (Some(ns), Some(path), None) = (parts.next(), parts.next(), parts.next()) else {
            return false;
        };
        !ns.is_empty()
            && !path.is_empty()
            && s.len() <= 128
            && ns
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.-".contains(&b))
            && path
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_./-".contains(&b))
    })
}
/// Extra wire arguments remain data; the adapter validates native properties and authority.
pub(super) fn extras(skill: &str, m: &Map<String, Value>) -> Result<(), ValidationError> {
    match skill {
        "take" | "store" if !resource(m.get("item")) => return Err(bad().into()),
        "place" => {
            if let Some(value) = m.get("orient") {
                let orient = value.as_object().filter(|o| o.len() == 1).ok_or_else(bad)?;
                if m.get("state")
                    .and_then(Value::as_str)
                    .is_some_and(|s| s.contains("facing="))
                {
                    return Err(bad().into());
                }
                if let Some(dir) = orient.get("ascend") {
                    if !["north", "south", "east", "west"].contains(&dir.as_str().unwrap_or(""))
                        || !m
                            .get("block")
                            .and_then(Value::as_str)
                            .is_some_and(|s| s.ends_with("_stairs"))
                    {
                        return Err(bad().into());
                    }
                } else {
                    let pos = orient
                        .get("face_toward")
                        .or_else(|| orient.get("face_away_from"))
                        .and_then(Value::as_object)
                        .filter(|p| p.len() == 3)
                        .ok_or_else(bad)?;
                    for (key, low, high) in AXES {
                        integer(pos, key, low, high)?;
                    }
                    if pos.get("x") == m.get("x") && pos.get("z") == m.get("z") {
                        return Err(bad().into());
                    }
                }
            }
            if m.get("state").is_some_and(|v| {
                !v.as_str().is_some_and(|s| {
                    !s.is_empty() && s.len() <= 512 && !s.chars().any(char::is_control)
                })
            }) {
                return Err(bad().into());
            }
        }
        "query" => query_args(m).map_err(|e| {
            field_error(format!(
                "{}.{}",
                m.get("what").and_then(Value::as_str).unwrap_or("query"),
                e
            ))
        })?,
        _ => {}
    }
    Ok(())
}
pub(super) fn spawn_entity(args: &Map<String, Value>) -> Result<(), HostError> {
    const ANIMALS: &[&str] = &[
        "sheep", "cow", "pig", "chicken", "rabbit", "horse", "donkey", "turtle", "fox", "cat",
        "wolf", "parrot", "bee", "axolotl", "goat", "camel", "llama", "dolphin", "frog",
    ];
    if !args
        .get("entity")
        .and_then(Value::as_str)
        .is_some_and(|s| ANIMALS.contains(&s))
    {
        return Err(bad());
    }
    integer(args, "count", 1, 8)?;
    for (key, low, high) in AXES {
        integer(args, key, low, high)?;
    }
    Ok(())
}

pub(super) const AXES: [(&str, i64, i64); 3] = [
    ("x", -30_000_000, 30_000_000),
    ("y", -2048, 2047),
    ("z", -30_000_000, 30_000_000),
];

pub(super) fn integer(
    args: &Map<String, Value>,
    key: &str,
    low: i64,
    high: i64,
) -> Result<i64, HostError> {
    args.get(key)
        .and_then(Value::as_i64)
        .filter(|n| (low..=high).contains(n))
        .ok_or_else(bad)
}

pub(super) fn area(skill: &str, args: &Map<String, Value>) -> Result<(), HostError> {
    // The wire receipt can represent at most 96 cells. The adapter may
    // advertise a smaller limit and still checks the geometry and every effect.
    const MAX_CELLS: i64 = 96;
    let mut volume = 1;
    let mut extents = [0; 3];
    for (i, (key, low, high)) in AXES.into_iter().enumerate() {
        let start = integer(args, key, low, high)?;
        let extent = if skill == "blueprint" {
            let size = args
                .get("size")
                .and_then(Value::as_object)
                .ok_or_else(bad)?;
            if size.len() != 3 {
                return Err(bad());
            }
            let extent = integer(size, key, 1, MAX_CELLS)?;
            if start + extent - 1 > high {
                return Err(bad());
            }
            extent
        } else {
            let end = integer(args, ["x2", "y2", "z2"][i], low, high)?;
            (end - start).abs() + 1
        };
        extents[i] = extent;
        volume *= extent;
        if volume > MAX_CELLS {
            return Err(bad());
        }
    }
    let valid = match skill {
        "fill_area" => {
            placeable(args.get("block"))
                && args.get("hollow").is_none_or(Value::is_boolean)
                && fill_mode(args.get("mode"))
        }
        "clear_area" => {
            integer(args, "floor_y", -2048, 2047)?;
            args.get("blocks").is_none_or(|blocks| {
                blocks.as_array().is_some_and(|blocks| {
                    (1..=16).contains(&blocks.len())
                        && blocks
                            .iter()
                            .enumerate()
                            .all(|(i, block)| resource(Some(block)) && !blocks[..i].contains(block))
                })
            })
        }
        "blueprint" => {
            placeable(args.get("block"))
                && match args.get("shape").and_then(Value::as_str) {
                    Some("floor") => extents[1] == 1,
                    Some("wall") => extents[0] == 1 || extents[2] == 1,
                    Some("pillar") => extents[0] == 1 && extents[2] == 1,
                    Some("hut") => true,
                    _ => false,
                }
        }
        _ => false,
    };
    valid.then_some(()).ok_or_else(bad)
}
#[cfg(test)]
mod placement_tests {
    use super::*;
    use serde_json::json;

    fn expand(name: &str, args: &Value) -> Result<(&'static str, Value), HostError> {
        skill(&Step {
            skill: name.into(),
            args_json: args.to_string(),
        })
    }

    #[test]
    fn semantic_orient_is_forwarded_and_strictly_validated() {
        for orient in [
            json!({"ascend":"north"}),
            json!({"face_toward":{"x":2,"y":64,"z":0}}),
            json!({"face_away_from":{"x":-2,"y":64,"z":0}}),
        ] {
            let args = json!({"x":1,"y":64,"z":0,"block":"minecraft:oak_stairs","orient":orient});
            let (_, forwarded) = expand("place", &args).unwrap();
            assert_eq!(forwarded.get("orient"), args.get("orient"));
        }
        for orient in [
            json!({}),
            json!(null),
            json!({"ascend":"up"}),
            json!({"ascend":"east","extra":true}),
            json!({"face_toward":{"x":1,"y":100,"z":0}}),
            json!({"face_toward":{"x":1.5,"y":64,"z":0}}),
            json!({"face_toward":{"x":2,"z":0}}),
            json!({"face_away_from":{"x":30000001,"y":64,"z":0}}),
        ] {
            assert!(
                expand(
                    "place",
                    &json!({"x":1,"y":64,"z":0,"block":"minecraft:oak_stairs","orient":orient})
                )
                .is_err()
            );
        }
        assert!(
            expand(
                "place",
                &json!({"x":1,"y":64,"z":0,"block":"minecraft:stone","orient":{"ascend":"east"}})
            )
            .is_err()
        );
        assert!(expand("place", &json!({"x":1,"y":64,"z":0,"block":"minecraft:oak_stairs","orient":{"ascend":"east"},"state":"[facing=north]"})).is_err());
    }
}

/// Per-`what` strict field sets for `mc.query`; fields from other queries are rejected.
fn query_args(m: &Map<String, Value>) -> Result<(), ValidationError> {
    let what = m.get("what").and_then(Value::as_str).unwrap_or("");
    let allowed: &[&str] = match what {
        "structure" => &["what", "seed", "floor_y"],
        "heightmap" => &[
            "what",
            "center",
            "radius",
            "pad_width",
            "pad_depth",
            "prefer",
            "avoid_crafted",
        ],
        "can_reach" => &["what", "from", "to", "mode", "max_steps"],
        "voxel_projection" => &["what", "min", "max"],
        _ => &["what"],
    };
    if let Some(key) = m.keys().find(|k| !allowed.contains(&k.as_str())) {
        return Err(field_error(format!("{key}: field not allowed")));
    }
    let point = |key: &str, v: &Value, y: bool| -> Result<(), ValidationError> {
        let o = v
            .as_object()
            .filter(|o| o.len() == if y { 3 } else { 2 })
            .ok_or_else(|| {
                field_error(format!(
                    "{key}={} must be an object with exactly {}",
                    shown(Some(v)),
                    if y { "x,y,z" } else { "x,z" }
                ))
            })?;
        for (axis, low, high) in AXES {
            if y || axis != "y" {
                checked_integer(o, axis, low, high)
                    .map_err(|e| field_error(format!("{key}.{e}")))?;
            }
        }
        Ok(())
    };
    match what {
        "structure" => {
            if m.contains_key("floor_y") {
                checked_integer(m, "floor_y", -2048, 2048)?;
            }
            if let Some(seed) = m.get("seed") {
                point("seed", seed, true)?;
            }
        }
        "heightmap" => {
            if let Some(c) = m.get("center") {
                point("center", c, false)?;
            }
            if m.contains_key("radius") {
                checked_integer(m, "radius", 1, 12)?;
            }
            for k in ["pad_width", "pad_depth"] {
                if m.contains_key(k) {
                    checked_integer(m, k, 1, 16)?;
                }
            }
            if m.get("prefer")
                .is_some_and(|v| !matches!(v.as_str(), Some("dry" | "near_water")))
            {
                return Err(field_error(format!(
                    "prefer={} must be dry or near_water",
                    shown(m.get("prefer"))
                )));
            }
            if m.get("avoid_crafted").is_some_and(|v| !v.is_boolean()) {
                return Err(field_error(format!(
                    "avoid_crafted={} must be a boolean",
                    shown(m.get("avoid_crafted"))
                )));
            }
        }
        "can_reach" => {
            point(
                "to",
                m.get("to")
                    .ok_or_else(|| field_error("to: required x,y,z point".into()))?,
                true,
            )?;
            if let Some(f) = m.get("from") {
                point("from", f, true)?;
            }
            if m.get("mode")
                .is_some_and(|v| !matches!(v.as_str(), Some("body" | "walk")))
            {
                return Err(field_error(format!(
                    "mode={} must be body or walk",
                    shown(m.get("mode"))
                )));
            }
            if m.contains_key("max_steps") {
                checked_integer(m, "max_steps", 16, 512)?;
            }
        }
        "voxel_projection" => {
            let (lo, hi) = (
                m.get("min")
                    .ok_or_else(|| field_error("min: required x,y,z point".into()))?,
                m.get("max")
                    .ok_or_else(|| field_error("max: required x,y,z point".into()))?,
            );
            point("min", lo, true)?;
            point("max", hi, true)?;
            let mut volume = 1i64;
            for k in ["x", "y", "z"] {
                let span = hi[k].as_i64().unwrap_or(0) - lo[k].as_i64().unwrap_or(0) + 1;
                if !(1..=24).contains(&span) {
                    return Err(field_error(format!(
                        "{k} span={span} out of range 1..=24 (max.{k}-min.{k}+1)"
                    )));
                }
                volume = volume.saturating_mul(span);
            }
            if volume > 8192 {
                return Err(field_error(format!(
                    "volume={volume} out of range 1..=8192"
                )));
            }
        }
        _ => {}
    }
    Ok(())
}
