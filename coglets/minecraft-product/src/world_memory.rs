//! Historical construction memory, never live geometry or completion proof.
use serde_json::{Value, json};
type Box3 = ([i64; 3], [i64; 3]);
fn air(b: &str) -> bool {
    matches!(
        b,
        "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
    )
}
pub(crate) fn bounds(v: &Value) -> Option<Box3> {
    let b = if v["bounds"].is_object() {
        &v["bounds"]
    } else {
        &v["sample_bounds"]
    };
    Some((
        [
            b["min"]["x"].as_i64()?,
            b["min"]["y"].as_i64()?,
            b["min"]["z"].as_i64()?,
        ],
        [
            b["max"]["x"].as_i64()?,
            b["max"]["y"].as_i64()?,
            b["max"]["z"].as_i64()?,
        ],
    ))
}
fn box_value((lo, hi): Box3) -> Value {
    json!({"min":{"x":lo[0],"y":lo[1],"z":lo[2]},"max":{"x":hi[0],"y":hi[1],"z":hi[2]}})
}
fn union(a: Box3, b: Box3) -> Box3 {
    (
        std::array::from_fn(|i| a.0[i].min(b.0[i])),
        std::array::from_fn(|i| a.1[i].max(b.1[i])),
    )
}
fn overlaps(a: Box3, b: Box3) -> bool {
    (0..3).all(|i| a.0[i] <= b.1[i] && b.0[i] <= a.1[i])
}
fn tomb_box(v: &Value) -> Option<Box3> {
    Some((
        [v[0].as_i64()?, v[2].as_i64()?, v[4].as_i64()?],
        [v[1].as_i64()?, v[3].as_i64()?, v[5].as_i64()?],
    ))
}
fn tomb(b: Box3) -> Value {
    json!([b.0[0], b.1[0], b.0[1], b.1[1], b.0[2], b.1[2]])
}
fn matches_key(a: &Value, b: &Value) -> bool {
    (!a["correlation"].is_null() && a["correlation"] == b["correlation"])
        || (!a["bounds"].is_null() && a["bounds"] == b["bounds"])
}
fn upsert(builds: &mut Vec<Value>, mut entry: Value) {
    // A name identifies one build: reassigning it moves it, never duplicates it.
    if let Some(n) = entry["name"].as_str().map(str::to_owned) {
        for b in builds
            .iter_mut()
            .filter(|b| b["name"].as_str() == Some(n.as_str()) && !matches_key(b, &entry))
        {
            b.as_object_mut().map(|o| o.remove("name"));
        }
    }
    if let Some(old) = builds.iter_mut().find(|b| matches_key(b, &entry)) {
        if let (Some(a), Some(b)) = (bounds(old), bounds(&entry)) {
            entry["bounds"] = box_value(union(a, b));
        }
        let mut mats = Vec::new();
        for v in [&old["materials"], &entry["materials"]] {
            for m in v.as_array().into_iter().flatten() {
                push_material(&mut mats, m.as_str());
            }
        }
        entry["materials"] = json!(mats);
        if entry["name"].is_null() && !old["name"].is_null() {
            entry["name"] = old["name"].clone();
        }
        if let Some(b) = bounds(&entry) {
            entry["floor_y"] = json!(b.0[1] - 1);
        }
        *old = entry;
    } else {
        if builds.len() >= 12 {
            builds.remove(0);
        }
        builds.push(entry);
    }
}
pub(crate) fn migrate(builds: &mut Vec<Value>, recent: &mut Vec<Value>) {
    for b in recent.drain(..) {
        upsert(builds, b);
    }
}
fn push_material(mats: &mut Vec<String>, block: Option<&str>) {
    if let Some(b) = block.filter(|s| !s.is_empty() && *s != "minecraft:air") {
        if mats.len() < 32 && !mats.iter().any(|m| m == b) {
            mats.push(b.to_owned());
        }
    }
}

fn collect_build_step(
    op: &str,
    args: &Value,
    bounds: &mut Option<([i64; 3], [i64; 3])>,
    mats: &mut Vec<String>,
) {
    let mut merge = |lo: [i64; 3], hi: [i64; 3]| {
        *bounds = Some(match *bounds {
            Some((a, b)) => (
                [a[0].min(lo[0]), a[1].min(lo[1]), a[2].min(lo[2])],
                [b[0].max(hi[0]), b[1].max(hi[1]), b[2].max(hi[2])],
            ),
            None => (lo, hi),
        });
    };
    let (Some(x), Some(y), Some(z)) = (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    else {
        return;
    };
    match op {
        "mc.place" if !args["block"].as_str().is_some_and(air) => {
            merge([x, y, z], [x, y, z]);
            push_material(mats, args["block"].as_str());
        }
        "mc.fill_area" => {
            if args["block"].as_str() == Some("minecraft:air") {
                return;
            }
            let (Some(x2), Some(y2), Some(z2)) = (
                args["x2"].as_i64(),
                args["y2"].as_i64(),
                args["z2"].as_i64(),
            ) else {
                return;
            };
            merge(
                [x.min(x2), y.min(y2), z.min(z2)],
                [x.max(x2), y.max(y2), z.max(z2)],
            );
            push_material(mats, args["block"].as_str());
        }
        "mc.blueprint" => {
            let (Some(sx), Some(sy), Some(sz)) = (
                args["size"]["x"].as_i64(),
                args["size"]["y"].as_i64(),
                args["size"]["z"].as_i64(),
            ) else {
                return;
            };
            merge([x, y, z], [x + sx - 1, y + sy - 1, z + sz - 1]);
            push_material(mats, args["block"].as_str());
        }
        _ => {}
    }
}

fn record(
    builds: &mut Vec<Value>,
    evicted: &mut Vec<Value>,
    correlation: &str,
    goal: &str,
    b: Box3,
    mats: Vec<String>,
    sampled: bool,
    name: Option<&str>,
) {
    evicted.retain(|e| tomb_box(e).is_none_or(|e| !overlaps(e, b)));
    let mut entry = json!({"correlation":correlation,"goal":goal.chars().take(120).collect::<String>(),
        "historical":true,"source":"confirmed_block_changes","sampled":sampled,
        "bounds":box_value(b),"floor_y":b.0[1]-1,"materials":mats});
    if let Some(n) = name {
        entry["name"] = json!(n);
    }
    upsert(builds, entry);
}
/// Only confirmed work is admitted; failed partial receipts use changed cells, not requested geometry.
pub(crate) fn remember(
    builds: &mut Vec<Value>,
    evicted: &mut Vec<Value>,
    correlation: &str,
    goal: &str,
    op: &str,
    args_json: &str,
    receipt: &Value,
) {
    remember_named(
        builds,
        evicted,
        correlation,
        goal,
        op,
        args_json,
        receipt,
        None,
    );
}
fn remember_named(
    builds: &mut Vec<Value>,
    evicted: &mut Vec<Value>,
    correlation: &str,
    goal: &str,
    op: &str,
    args_json: &str,
    receipt: &Value,
    name: Option<&str>,
) {
    let Ok(args) = serde_json::from_str::<Value>(args_json) else {
        return;
    };
    let evidence = &receipt["result"]["evidence"];
    let skipped = evidence["skipped"].as_array().is_some_and(|rows| {
        rows.iter()
            .any(|row| matches!(row["code"].as_str(), Some("protected" | "occupied")))
    });
    let mut sampled = receipt["result"]["status"] != "done" || (op == "mc.fill_area" && skipped);
    if op == "actor.assign_program" {
        let program = args["program"].as_str().unwrap_or("");
        let name = if program == "build_plan" {
            args["params"]["name"]
                .as_str()
                .filter(|n| crate::spatial::valid_name(n))
        } else {
            name
        };
        if program == "build_plan" {
            // Older actor receipts collapse per-step skips into a bounded change sample.
            let steps = args["params"]["steps"].as_array().into_iter().flatten();
            let replacing = steps.clone().any(|step| {
                step["op"] == "mc.fill_area"
                    && matches!(
                        step["args"]["mode"].as_str(),
                        Some("replace_natural" | "overwrite")
                    )
            });
            sampled |= skipped || evidence["fill_skipped"].as_bool().unwrap_or(replacing);
            if !sampled {
                for step in steps {
                    remember_named(
                        builds,
                        evicted,
                        correlation,
                        goal,
                        step["op"].as_str().unwrap_or(""),
                        &step["args"].to_string(),
                        receipt,
                        name,
                    );
                }
                return;
            }
        } else if program == "undo_last" {
            if receipt["result"]["status"] == "done"
                || receipt["result"]["evidence"]["evict_bounds"].is_object()
            {
                evict_undo(builds, evicted, receipt);
            }
            return;
        } else if matches!(program, "clear_area" | "level_area") {
            evict_cleared(builds, evicted, "mc.clear_area", &args["params"], receipt);
            return;
        } else {
            return;
        }
    } else if matches!(op, "mc.clear_area" | "mc.dig") {
        evict_cleared(builds, evicted, op, &args, receipt);
        return;
    }
    if !matches!(
        op,
        "mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run"
    ) {
        return;
    }
    let (mut b, mut mats) = (None, Vec::new());
    if !sampled && op != "actor.assign_program" {
        collect_build_step(op, &args, &mut b, &mut mats);
    }
    if b.is_none() {
        for cell in receipt["result"]["evidence"]["changed"]
            .as_array()
            .into_iter()
            .flatten()
        {
            let material = cell["to"].as_str().unwrap_or("");
            if !material.starts_with("minecraft:") || air(material) {
                continue;
            }
            let p = &cell["pos"];
            if let (Some(x), Some(y), Some(z)) = (p["x"].as_i64(), p["y"].as_i64(), p["z"].as_i64())
            {
                let point = ([x, y, z], [x, y, z]);
                b = Some(b.map_or(point, |b| union(b, point)));
                push_material(&mut mats, Some(material));
            }
        }
    }
    if let Some(b) = b {
        record(builds, evicted, correlation, goal, b, mats, sampled, name);
    }
}
fn natural(b: &str) -> bool {
    ["_log", "_wood", "_stem", "_hyphae", "_leaves", "_sapling"]
        .iter()
        .any(|s| b.ends_with(s))
        || matches!(
            b,
            "minecraft:mangrove_roots"
                | "minecraft:muddy_mangrove_roots"
                | "minecraft:bamboo"
                | "minecraft:cactus"
                | "minecraft:azalea"
                | "minecraft:flowering_azalea"
                | "minecraft:grass_block"
                | "minecraft:dirt"
                | "minecraft:stone"
                | "minecraft:sand"
                | "minecraft:gravel"
                | "minecraft:short_grass"
                | "minecraft:tall_grass"
        )
}
/// Persist clipped XZ rectangles per build so split demolitions can reach the 50% threshold.
pub(crate) fn evict_cleared(
    builds: &mut Vec<Value>,
    evicted: &mut Vec<Value>,
    op: &str,
    args: &Value,
    receipt: &Value,
) {
    let evidence = &receipt["result"]["evidence"];
    let changed = evidence["changed"].as_array();
    let completed = evidence["completed_cells"]
        .as_u64()
        .or(evidence["completed"].as_u64())
        .or(receipt["result"]["completed"].as_u64())
        .or(receipt["completed"].as_u64())
        .unwrap_or(0);
    if completed == 0 && changed.is_none_or(|c| c.is_empty()) {
        return;
    }
    let mut lo = [0; 3];
    let mut hi = [0; 3];
    for (i, axis) in ["x", "y", "z"].iter().enumerate() {
        let Some(a) = args[axis].as_i64() else {
            return;
        };
        let end = if op == "mc.dig" {
            a
        } else {
            args[format!("{axis}2")].as_i64().unwrap_or(a)
        };
        lo[i] = a.min(end);
        hi[i] = a.max(end);
    }
    if op != "mc.dig" {
        lo[1] = lo[1].max(args["floor_y"].as_i64().unwrap_or(lo[1] - 1) + 1);
    }
    let clear = (lo, hi);
    builds.retain_mut(|build| {
        let Some(b) = bounds(build) else {
            return true;
        };
        if !overlaps(clear, b) || lo[1] > b.0[1] + 1 {
            return true;
        }
        let mats: Vec<_> = build["materials"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        if mats.is_empty() {
            return true;
        }
        let filtered = args["blocks"].as_array().is_some_and(|f| {
            f.iter()
                .any(|v| v.as_str().is_some_and(|v| mats.contains(&v)))
        });
        let observed = changed.is_some_and(|c| {
            c.iter().any(|c| {
                let p = &c["pos"];
                (0..3).all(|i| {
                    p[["x", "y", "z"][i]]
                        .as_i64()
                        .is_some_and(|v| v >= b.0[i] && v <= b.1[i])
                }) && c["from"].as_str().is_some_and(|m| mats.contains(&m))
                    && c["to"].as_str().is_some_and(air)
            })
        });
        let natural_only = !args.get("blocks").is_some()
            && args["include_crafted"] != true
            && args["naturalOnly"] != false
            && mats.iter().all(|m| natural(m));
        if !filtered && !observed && !natural_only {
            return true;
        }
        let rect = [
            lo[0].max(b.0[0]),
            hi[0].min(b.1[0]),
            lo[2].max(b.0[2]),
            hi[2].min(b.1[2]),
        ];
        let mut rects = build["cleared_xz"].as_array().cloned().unwrap_or_default();
        let r = json!(rect);
        if !rects.contains(&r) {
            rects.push(r);
        }
        // Exact union area using x slabs; independent of build size and duplicate/overlapping clears.
        let rs: Vec<[i64; 4]> = rects
            .iter()
            .filter_map(|r| {
                Some([
                    r[0].as_i64()?,
                    r[1].as_i64()?,
                    r[2].as_i64()?,
                    r[3].as_i64()?,
                ])
            })
            .collect();
        let mut xs: Vec<_> = rs.iter().flat_map(|r| [r[0], r[1] + 1]).collect();
        xs.sort_unstable();
        xs.dedup();
        let mut area = 0;
        for x in xs.windows(2) {
            let mut zs: Vec<_> = rs
                .iter()
                .filter(|r| r[0] <= x[0] && r[1] >= x[0])
                .map(|r| (r[2], r[3] + 1))
                .collect();
            zs.sort_unstable();
            let (mut end, mut covered) = (i64::MIN, 0);
            for (a, b) in zs {
                covered += (b - a.max(end)).max(0);
                end = end.max(b);
            }
            area += (x[1] - x[0]) * covered;
        }
        if area * 2 >= (b.1[0] - b.0[0] + 1) * (b.1[2] - b.0[2] + 1) {
            if evicted.len() >= 12 {
                evicted.remove(0);
            }
            evicted.push(tomb(b));
            false
        } else {
            build["cleared_xz"] = json!(rects.into_iter().rev().take(128).collect::<Vec<_>>());
            true
        }
    });
}
/// Undo restored these cells: drop overlapping builds and tombstone them so `merge` never resurrects them.
pub(crate) fn evict_undo(builds: &mut Vec<Value>, evicted: &mut Vec<Value>, receipt: &Value) {
    let eb = &receipt["result"]["evidence"]["evict_bounds"];
    let (Some(lo), Some(hi)) = (pos3(&eb["min"]), pos3(&eb["max"])) else {
        return;
    };
    let undone = (lo, hi);
    // The imported world may contain builds absent from the local list.
    let mut removed = vec![];
    builds.retain(|build| {
        let Some(b) = bounds(build) else {
            return true;
        };
        if !overlaps(undone, b) {
            return true;
        }
        removed.push(b);
        false
    });
    for b in removed.into_iter().chain([undone]) {
        let entry = tomb(b);
        evicted.retain(|old| old != &entry);
        if evicted.len() >= 12 {
            evicted.remove(0);
        }
        evicted.push(entry);
    }
}
fn pos3(v: &Value) -> Option<[i64; 3]> {
    Some([v["x"].as_i64()?, v["y"].as_i64()?, v["z"].as_i64()?])
}
#[cfg(test)]
mod undo_tests {
    use super::*;
    #[test]
    fn partial_undo_filters_imported_only_builds_on_repeated_merge() {
        let near = json!({"bounds":box_value(([0,1,0],[3,4,3]))});
        let far = json!({"bounds":box_value(([10,1,0],[13,4,3]))});
        let (mut builds, mut evicted) = (vec![], vec![]);
        let receipt = json!({"result":{"status":"needs_help","evidence":{
            "evict_bounds":box_value(([1,2,1],[1,2,1]))}}});
        remember(
            &mut builds,
            &mut evicted,
            "c",
            "undo",
            "actor.assign_program",
            r#"{"program":"undo_last"}"#,
            &receipt,
        );
        for _ in 0..2 {
            let mut memory = Some(json!({"world":{"builds":[near,far]}}));
            merge(&mut memory, &builds, &evicted);
            assert_eq!(memory.unwrap()["world"]["builds"], json!([far]));
        }
    }

    #[test]
    fn build_plan_name_persists_and_moves_between_builds() {
        let cell = |x: i64| json!({"pos":{"x":x,"y":1,"z":0},"to":"minecraft:stone"});
        let plan = |name: Value, x: i64| {
            json!({"program":"build_plan","params":{"name":name,
            "steps":[{"op":"mc.fill_area","args":{"x":x,"y":1,"z":0,"x2":x,"y2":1,"z2":0,"block":"minecraft:stone"}}]}})
        };
        let receipt = |x: i64| json!({"result":{"status":"done","evidence":{"changed":[cell(x)]}}});
        let (mut builds, mut evicted) = (vec![], vec![]);
        remember(
            &mut builds,
            &mut evicted,
            "c",
            "g",
            "actor.assign_program",
            &plan(json!("hall"), 1).to_string(),
            &receipt(1),
        );
        assert_eq!(builds[0]["name"], "hall");
        // Same footprint without a name keeps the name; invalid names are ignored.
        remember(
            &mut builds,
            &mut evicted,
            "c",
            "g",
            "actor.assign_program",
            &plan(json!(null), 1).to_string(),
            &receipt(1),
        );
        assert_eq!(
            (builds.len(), builds[0]["name"].clone()),
            (1, json!("hall"))
        );
        remember(
            &mut builds,
            &mut evicted,
            "d",
            "g",
            "actor.assign_program",
            &plan(json!("Bad Name"), 9).to_string(),
            &receipt(9),
        );
        assert!(builds.iter().all(|b| b["name"] != "Bad Name"));
        // Reusing a name on another build moves it rather than duplicating it.
        remember(
            &mut builds,
            &mut evicted,
            "e",
            "g",
            "actor.assign_program",
            &plan(json!("hall"), 20).to_string(),
            &receipt(20),
        );
        assert_eq!(builds.iter().filter(|b| b["name"] == "hall").count(), 1);
        assert_eq!(
            bounds(builds.iter().find(|b| b["name"] == "hall").unwrap()),
            Some(([20, 1, 0], [20, 1, 0]))
        );
    }

    #[test]
    fn skipped_fills_only_record_confirmed_cells() {
        for (mode, code) in [("overwrite", "protected"), ("replace_natural", "occupied")] {
            let fill = json!({"x":0,"y":1,"z":0,"x2":2,"y2":1,"z2":0,
                "block":"minecraft:stone","mode":mode});
            let plan = json!({"program":"build_plan","params":{"steps":[{"op":"mc.fill_area","args":fill}]}});
            for (op, args, evidence) in [
                ("mc.fill_area", &fill, json!({"skipped":[{"code":code}]})),
                ("actor.assign_program", &plan, json!({"fill_skipped":true})),
                ("actor.assign_program", &plan, json!({"completed_cells":0})),
            ] {
                let (mut builds, mut evicted) = (vec![], vec![]);
                let mut receipt = json!({"result":{"status":"done","evidence":evidence}});
                receipt["result"]["evidence"]["changed"] = json!([]);
                remember(
                    &mut builds,
                    &mut evicted,
                    "c",
                    "fill",
                    op,
                    &args.to_string(),
                    &receipt,
                );
                assert!(builds.is_empty());
                receipt["result"]["evidence"]["changed"] = json!([
                    {"pos":{"x":1,"y":1,"z":0},"to":"minecraft:stone"}]);
                remember(
                    &mut builds,
                    &mut evicted,
                    "c",
                    "fill",
                    op,
                    &args.to_string(),
                    &receipt,
                );
                assert_eq!(bounds(&builds[0]), Some(([1, 1, 0], [1, 1, 0])));
                assert_eq!(builds[0]["sampled"], true);
            }
        }
    }

    #[test]
    fn undo_tombstones_prevent_memory_resurrection() {
        let a = json!({"bounds":{"min":{"x":0,"y":1,"z":0},"max":{"x":3,"y":4,"z":3}}});
        let b = json!({"bounds":{"min":{"x":20,"y":1,"z":0},"max":{"x":21,"y":2,"z":1}}});
        let mut builds = vec![a.clone(), b.clone()];
        let mut evicted = vec![];
        let mut memory = Some(json!({"world":{"builds":builds}}));
        let r = json!({"result":{"evidence":{"evict_bounds":{"min":{"x":1,"y":2,"z":1},"max":{"x":1,"y":2,"z":1}}}}});
        evict_undo(&mut builds, &mut evicted, &r);
        assert_eq!(builds, vec![b.clone()]);
        merge(&mut memory, &builds, &evicted);
        assert_eq!(memory.unwrap()["world"]["builds"], json!([b]));
        assert!(evicted.contains(&tomb(bounds(&a).unwrap())));
        for i in 0..20 {
            let x = 100 + i * 10;
            builds.push(json!({"bounds":{"min":{"x":x,"y":1,"z":0},"max":{"x":x,"y":1,"z":0}}}));
            let r = json!({"result":{"evidence":{"evict_bounds":{"min":{"x":x,"y":1,"z":0},"max":{"x":x,"y":1,"z":0}}}}});
            evict_undo(&mut builds, &mut evicted, &r);
        }
        assert_eq!(evicted.len(), 12);
    }
}
pub(crate) fn merge(memory: &mut Option<Value>, builds: &[Value], evicted: &[Value]) {
    if builds.is_empty() && memory.is_none() {
        return;
    }
    let memory = memory.get_or_insert_with(|| json!({}));
    if !memory.is_object() {
        *memory = json!({});
    }
    if !memory["world"].is_object() {
        memory["world"] = json!({});
    }
    let mut combined = memory["world"]["builds"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    combined.retain(|b| {
        bounds(b).is_none_or(|b| !evicted.iter().filter_map(tomb_box).any(|e| overlaps(e, b)))
    });
    for build in builds {
        if let Some(old) = combined.iter_mut().find(|b| matches_key(b, build)) {
            *old = build.clone();
        } else if !combined.contains(build) {
            combined.push(build.clone());
        }
    }
    if combined.len() > 24 {
        combined.drain(..combined.len() - 24);
    }
    memory["world"]["builds"] = json!(combined);
}
