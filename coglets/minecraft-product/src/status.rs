//! Mission status vocabulary and planner-claim completion judgement.
use crate::{Disposition, Job};
use crate::receipts::{receipt_complete, receipt_done};
use serde_json::Value;

/// Reconciled single-mission progress: `mission` is the owner request's correlation id, and
/// terminal statuses (`done`, `failed`) are never followed by another report. Progress counts
/// exact adapter receipts (`done`) against rounds requested; not proof of physical completion.
pub fn intent_status(status: &str) -> (&'static str, &'static str) {
    match status {
        "planning" => ("working", "planning"),
        "steering" => ("working", "steering"),
        "working" => ("working", "acting"),
        "uncertain" => ("needs_help", "unconfirmed"),
        "answered" => ("done", "answered"),
        "needs_help" => ("needs_help", "needs help"),
        _ => ("failed", "stopped"),
    }
}
/// Max times a completion claim missing requested building features is bounced back (#1017).
const MAX_FEATURE_NUDGES: u64 = 2;

/// A `done` claim for a furnished building whose requested features were never placed continues
/// the run (bounded) instead of settling as answered (#1017).
pub(crate) fn needs_feature_nudge(job: &Job, disposition: Option<&Disposition>) -> bool {
    matches!(disposition, Some(Disposition::Done))
        && job.feature_nudges < MAX_FEATURE_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && !crate::requirements::missing(job).is_empty()
}


/// Max times a no-construction completion claim is bounced back to the planner (#1010).
const MAX_UNBUILT_NUDGES: u64 = 2;

/// True when the planner claims completion of a construction request after only inspection
/// (query, Stop, move receipts) and never attempted a placement. The run continues instead of
/// settling unbuilt (#1010); attempted-but-unchanged placements keep settling as `needs_help`.
pub(crate) fn needs_construction_nudge(job: &Job, disposition: Option<&Disposition>) -> bool {
    let rows: Vec<Value> = job.receipts.iter().filter_map(|raw| serde_json::from_str(raw).ok()).collect();
    job.construction_required == Some(true)
        && !matches!(disposition, Some(Disposition::NeedsHelp))
        && job.unbuilt_nudges < MAX_UNBUILT_NUDGES
        && job.rounds < crate::MAX_ROUNDS
        && !rows.is_empty()
        && !rows.iter().any(|row| matches!(row["op"].as_str(),
            Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program")))
}
pub(crate) fn completion_status(job: &Job, reply: &str, disposition: Option<Disposition>) -> &'static str {
    let receipts = || {
        job.receipts
            .iter()
            .map(|raw| serde_json::from_str::<Value>(raw).unwrap_or(Value::Null))
    };
    let done = match disposition {
        Some(Disposition::NeedsHelp) => false,
        // Done is always spoken (a silent reply is never a completion). A retried action
        // (same op and args) is judged by its latest receipt; an unretried failure blocks.
        Some(Disposition::Done) => !reply.trim().is_empty() && {
            let mut latest: Vec<(String, bool)> = Vec::new();
            for row in receipts() {
                if row["superseded"] == true {
                    continue;
                }
                let args_key = row["args_hash"]
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| crate::receipts::fnv1a_hex(row["args_json"].as_str().unwrap_or("")));
                let parsed = row["args_json"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok());
                let args_key = if row["op"] == "actor.assign_program" && parsed.as_ref().is_some_and(|p| p["program"] == "build_plan") {
                    "build_plan".to_owned()
                } else { args_key };
                let key = format!("{}\u{0}{args_key}", row["op"]);
                let ok = receipt_complete(&row);
                match latest.iter_mut().find(|(k, _)| *k == key) {
                    Some(slot) => slot.1 = ok,
                    None => latest.push((key, ok)),
                }
            }
            latest.iter().all(|(_, ok)| *ok) && job.construction_required.is_some()
                && crate::requirements::missing(job).is_empty()
                && (job.construction_required == Some(false) || receipts().any(|row| constructed(&row)))
        },
        // Completion is a structured planner claim, never inferred from receipts.
        None => false,
    };
    if done { "answered" } else { "needs_help" }
}

/// A construction-required job is only complete with a verified placement receipt that changed the
/// world. Queries, stops, moves and zero-change placements are not fresh construction (#956).
pub(crate) fn constructed(row: &Value) -> bool {
    row["superseded"] != true
        && matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program"))
        && row["verified"] == true
        && receipt_complete(row)
        && (row["construction_changed"] == true || row["outcome"]["result"]["evidence"]["changed"]
            .as_array().is_some_and(|cells| !cells.is_empty() && cells.iter().all(|cell|
                ["x", "y", "z"].iter().all(|axis| cell["pos"][axis].as_i64().is_some()))))
}

/// Minecraft-specific receipt geometry, not an independent observation of current world state.
/// Unknown/summarized geometry supplies no evidence. Bound temporary expansion across all receipts.
const MAX_TREE_CELLS: usize = 4096;
type Cells = std::collections::BTreeSet<[i64; 3]>;

/// Preserve only bounded primitive tree descriptors before actor arguments are summarized.
/// No generic memory/compaction policy lives here; this is the Minecraft completion projection.
pub(crate) fn tree_projection(row: &Value) -> Value {
    if let Some(saved) = row.get("tree_geometry") { return saved.clone(); }
    let args: Value = row["args_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
    // Standalone clear_area programs put geometry directly in params, unlike build_plan.
    let standalone = vec![serde_json::json!({"op":"mc.clear_area","args":args["params"]})];
    let steps = if args["program"] == "clear_area" { Some(&standalone) }
        else { args["params"]["steps"].as_array() };
    if steps.is_some_and(|s| s.len() > crate::MAX_BATCH) { return Value::Null; }
    let mut projected = Vec::new();
    for step in steps.into_iter().flatten() {
        let op = step["op"].as_str().unwrap_or("");
        let a = &step["args"];
        if !matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig") { continue; }
        if !matches!(op, "mc.clear_area" | "mc.dig") && a["block"].as_str().is_none() { continue; }
        let mut geometry = serde_json::Map::new();
        for key in ["x", "y", "z", "x2", "y2", "z2"] {
            if let Some(n) = a[key].as_i64() { geometry.insert(key.into(), n.into()); }
        }
        geometry.insert("block".into(), a["block"].clone());
        if op == "mc.clear_area" {
            geometry.insert("blocks".into(), a["blocks"].clone());
            geometry.insert("floor_y".into(), a["floor_y"].clone());
        }
        geometry.insert("hollow".into(), Value::Bool(a["hollow"] == true));
        projected.push(serde_json::json!({"op":op,"args":geometry}));
    }
    Value::Array(projected)
}
fn tree_block(args: &Value) -> bool {
    matches!(args["block"].as_str(), Some("spruce_log" | "minecraft:spruce_log" | "spruce_leaves" | "minecraft:spruce_leaves"))
}

/// Partial mutations cannot add construction evidence, but committed cells must retire
/// old tree evidence. Preserve only coordinates, not the full adapter payload, on compaction.
pub(crate) fn tree_invalidated(row: &Value) -> Value {
    // Adapter-reported changed cells are real even when the fast-policy `verified` flag is false
    // (every non-`done` status is unverified in production), so `verified` must not gate invalidation.
    if row["superseded"] == true
        || !matches!(row["outcome"]["source"].as_str(), Some("adapter" | "coordinator" | "actor"))
        || !matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig" | "actor.assign_program")) {
        return Value::Array(Vec::new());
    }
    if let Some(saved) = row.get("tree_invalidated") { return saved.clone(); }
    if receipt_complete(row) { return Value::Array(Vec::new()); }
    // Companion compaction keeps only a prefix of `changed`; a truncated non-done mutation may have
    // committed omitted tree cells, so fail closed instead of trusting the retained prefix.
    if row["outcome"]["truncated"] == true && !receipt_done(row) { return Value::Bool(false); }
    let cells: Vec<Value> = row["outcome"]["result"]["evidence"]["changed"].as_array()
        .into_iter().flatten().filter_map(|cell| {
            Some(serde_json::json!([cell["pos"]["x"].as_i64()?, cell["pos"]["y"].as_i64()?, cell["pos"]["z"].as_i64()?]))
        }).take(MAX_TREE_CELLS + 1).collect();
    if cells.len() > MAX_TREE_CELLS { return Value::Bool(false); }
    Value::Array(cells)
}

pub(crate) fn tree_foliage_gap(job: &Job, construction: Option<bool>) -> Option<String> {
    let intent = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if construction == Some(false) || !(intent.contains("christmas tree") || intent.contains("xmas tree")) { return None; }
    let (mut logs, mut leaves) = (Cells::new(), Cells::new());
    for row in job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok()) {
        let invalidated = tree_invalidated(&row);
        let Some(cells) = invalidated.as_array() else { return Some("tree invalidation exceeds bounded evidence budget".into()); };
        for cell in cells {
            if let (Some(x), Some(y), Some(z)) = (cell[0].as_i64(), cell[1].as_i64(), cell[2].as_i64()) {
                logs.remove(&[x,y,z]); leaves.remove(&[x,y,z]);
            }
        }
        // A confirmed dig or standalone clear is not construction, but it removes trunk/foliage blocks the
        // verifier would no longer see (#1089); it can only invalidate earlier evidence, never satisfy it.
        let dug = row["op"] == "mc.dig" && row["superseded"] != true
            && row["verified"] == true && receipt_complete(&row);
        let cleared = row["op"] == "mc.clear_area" && row["superseded"] != true
            && row["verified"] == true && receipt_complete(&row);
        if !constructed(&row) && !dug && !cleared { continue; }
        let args: Value = row["args_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
        if dug {
            collect_tree_cells("mc.dig", &args, &mut logs, &mut leaves);
        } else if row["op"] == "actor.assign_program" {
            let geometry = tree_projection(&row);
            for step in geometry.as_array().into_iter().flatten() {
                if !collect_tree_cells(step["op"].as_str().unwrap_or(""), &step["args"], &mut logs, &mut leaves) {
                    return Some("tree geometry exceeds bounded evidence budget".into());
                }
            }
        } else if !collect_tree_cells(row["op"].as_str().unwrap_or(""), &args, &mut logs, &mut leaves) {
            return Some("tree geometry exceeds bounded evidence budget".into());
        }
    }
    let Some(base) = logs.iter().min_by_key(|c| c[1]).copied() else { return Some("no confirmed spruce_log trunk".into()); };
    let (x, z) = (base[0], base[2]);
    let trunk: Vec<i64> = logs.iter().filter(|c| c[0] == x && c[2] == z).map(|c| c[1]).collect();
    let (bottom, top) = (*trunk.iter().min()?, *trunk.iter().max()?);
    if top.checked_sub(bottom).is_none_or(|n| n > MAX_TREE_CELLS as i64 || n + 1 != trunk.len() as i64) {
        return Some("trunk is not contiguous".into());
    }
    // The independent verifier refuses trunks with fewer than four spruce_log cells.
    // Three foliage tiers alone can fit inside a three-log span (#1051, #1066).
    if trunk.len() < 4 {
        return Some("trunk needs at least four contiguous logs".into());
    }
    // The independent verifier requires every foliage tier (>=4 leaves at one height) to sit within
    // the trunk's height span; a crown above the trunk top (where the star goes) or skirt below its base fails.
    let mut outside: std::collections::BTreeMap<i64, usize> = Default::default();
    for c in leaves.iter().filter(|c| c[1] < bottom || c[1] > top) { *outside.entry(c[1]).or_default() += 1; }
    if let Some((y, _)) = outside.iter().find(|(_, n)| **n >= 4) {
        return Some(format!("foliage tier at y={y} is outside trunk height {bottom}..={top}; keep every leaf tier face-connected to the trunk"));
    }
    let mut radii = Vec::new();
    for y in bottom..=top {
        let layer: std::collections::BTreeSet<(i64, i64)> = leaves.iter().filter(|c| c[1] == y)
            .filter_map(|c| Some((c[0].checked_sub(x)?, c[2].checked_sub(z)?)))
            .filter(|p| *p != (0, 0)).collect();
        if layer.is_empty() { continue; }
        let radius = layer.iter().map(|(dx,dz)| dx.unsigned_abs().max(dz.unsigned_abs())).max().unwrap();
        // Require a filled central ring (crosses fail), centered contiguous rows,
        // and row widths which never widen toward an edge. Squares and diamonds work.
        if radius > 32 || !(-1..=1).all(|dx| (-1..=1).all(|dz| (dx == 0 && dz == 0) || layer.contains(&(dx,dz)))) {
            return Some(format!("sparse or disconnected foliage at y={y}"));
        }
        let r = radius as i64;
        let mut previous = r;
        for dz in 0..=r {
            let width = (0..=r).rev().find(|dx| layer.contains(&(*dx,dz))).unwrap_or(-1);
            if width < 0 || width > previous || (dz == 0 && width != r) {
                return Some(format!("incomplete foliage row at y={y}"));
            }
            for sign in [-1, 1] {
                for dx in -r..=r {
                    if dx == 0 && dz == 0 { continue; }
                    let present = layer.contains(&(dx,sign*dz));
                    if present != (dx.abs() <= width) {
                        // Name the exact cell so the repair is one targeted action, not another blind refill.
                        let (cx, cz) = (x + dx, z + sign*dz);
                        let fix = if present { "remove (mc.clear_area) the extra leaf" } else { "place the missing spruce_leaves" };
                        return Some(format!("foliage holes or lopsided rows at y={y}; {fix} at x={cx} y={y} z={cz} so the tier is symmetric around the trunk"));
                    }
                }
            }
            previous = width;
        }
        radii.push(r);
    }
    if radii.len() < 3 || radii.windows(2).any(|w| w[1] > w[0]) || radii.last() >= radii.first() {
        return Some(format!("need three full connected foliage tiers with a narrowing upper silhouette; tier radii bottom-to-top are {radii:?}: the independent verifier requires the top tier radius to be smaller than the lowest tier's, so shrink the top tier by clearing its outer ring (mc.clear_area, never the trunk column) instead of refilling"));
    }
    None
}

fn bench_block(args: &Value) -> bool {
    args["block"].as_str().is_some_and(|b| {
        let b = b.strip_prefix("minecraft:").unwrap_or(b);
        b.ends_with("_log") || b.ends_with("_planks")
    })
}

/// Independent-verifier bench contract (#1069): four log supports at the corners of one rectangular
/// footprint, a plank seat over the WHOLE footprint one layer up (including the row beneath the back),
/// and a plank back along one full edge another layer up. Judged from confirmed changed-cell geometry,
/// never receipt counts or material presence. Unknown geometry (blueprints, oversized plans) grants no
/// verdict either way, so it never blocks.
pub(crate) fn bench_gap(job: &Job, construction: Option<bool>) -> Option<String> {
    let intent = format!("{} {}", job.intent, job.active_request).to_lowercase();
    if construction == Some(false) || !intent.split(|c: char| !c.is_alphanumeric()).any(|w| w == "bench") { return None; }
    let mut cells = std::collections::BTreeMap::<[i64; 3], String>::new();
    let mut seen = false;
    for row in job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok()) {
        if !constructed(&row) && !(matches!(row["op"].as_str(), Some("mc.clear_area" | "mc.dig")) && row["verified"] == true && receipt_complete(&row)) { continue; }
        let args: Value = row["args_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
        let steps: Vec<(String, Value)> = match row["op"].as_str() {
            Some("actor.assign_program") => {
                let projection = tree_projection(&row);
                let Some(list) = projection.as_array() else { return None; };
                list.iter().map(|s| (s["op"].as_str().unwrap_or("").to_owned(), s["args"].clone())).collect()
            }
            Some("mc.blueprint") => return None,
            Some(op) => vec![(op.to_owned(), args)],
            None => continue,
        };
        for (op, args) in steps {
            if !collect_bench_cells(&op, &args, &mut cells) { return None; }
            seen |= !cells.is_empty();
        }
    }
    if !seen { return None; }
    let logs: Cells = cells.iter().filter(|(_, b)| b.ends_with("_log")).map(|(c, _)| *c).collect();
    let planks: Cells = cells.iter().filter(|(_, b)| b.ends_with("_planks")).map(|(c, _)| *c).collect();
    let show = |cells: &[[i64; 3]]| cells.iter().take(4).map(|c| format!("({},{},{})", c[0], c[1], c[2])).collect::<Vec<_>>().join(" ");
    let mut best: Option<(usize, String)> = None;
    let mut work = 0usize;
    for a in &logs {
        for b in &logs {
            work += 1;
            if work > 65536 { return None; }
            if b[1] != a[1] || b[0] <= a[0] || b[2] <= a[2] { continue; }
            if !logs.contains(&[a[0], a[1], b[2]]) || !logs.contains(&[b[0], a[1], a[2]]) { continue; }
            let (y, x0, x1, z0, z1) = (a[1], a[0], b[0], a[2], b[2]);
            let (Some(dx), Some(dz), Some(_)) = (x1.checked_sub(x0), z1.checked_sub(z0), y.checked_add(2)) else { return None; };
            if dx > 32 || dz > 32 { return None; }
            work += ((dx + 1) * (dz + 1) + 2 * (dx + dz + 2)) as usize;
            if work > 65536 { return None; }
            let seat: Vec<[i64; 3]> = (x0..=x1).flat_map(|x| (z0..=z1).map(move |z| [x, y + 1, z]))
                .filter(|c| !planks.contains(c)).collect();
            let edges: [Vec<[i64; 3]>; 4] = [
                (x0..=x1).map(|x| [x, y + 2, z0]).collect(), (x0..=x1).map(|x| [x, y + 2, z1]).collect(),
                (z0..=z1).map(|z| [x0, y + 2, z]).collect(), (z0..=z1).map(|z| [x1, y + 2, z]).collect()];
            let back = edges.into_iter().map(|e| e.into_iter().filter(|c| !planks.contains(c)).collect::<Vec<_>>())
                .min_by_key(Vec::len).unwrap_or_default();
            if seat.is_empty() && back.is_empty() { return None; }
            let mut parts = Vec::new();
            if !seat.is_empty() { parts.push(format!("seat planks missing at {}", show(&seat))); }
            if !back.is_empty() { parts.push(format!("back planks missing at {}", show(&back))); }
            let missing = seat.len() + back.len();
            if best.as_ref().is_none_or(|(n, _)| missing < *n) { best = Some((missing, parts.join("; "))); }
        }
    }
    Some(best.map(|(_, gap)| gap).unwrap_or_else(|| "need four log supports at the corners of one rectangular footprint, a full plank seat one layer above them and a plank back along one full edge above the seat".into()))
}

fn collect_bench_cells(op: &str, args: &Value, cells: &mut std::collections::BTreeMap<[i64; 3], String>) -> bool {
    collect_cells(op, args, cells, bench_block)
}

fn stairs_block(args: &Value) -> bool {
    args["block"].as_str().is_some_and(|b| b.ends_with("_stairs"))
}

fn collect_cells(op: &str, args: &Value, cells: &mut std::collections::BTreeMap<[i64; 3], String>, keep: fn(&Value) -> bool) -> bool {
    if !matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig") { return true; }
    let int = |k: &str| args[k].as_i64();
    let (Some(x), Some(y), Some(z)) = (int("x"), int("y"), int("z")) else { return true; };
    if op == "mc.dig" { cells.remove(&[x, y, z]); return true; }
    let (x2, y2, z2) = if op != "mc.place" { (int("x2").unwrap_or(x), int("y2").unwrap_or(y), int("z2").unwrap_or(z)) } else { (x, y, z) };
    let (lo, hi) = ([x.min(x2), y.min(y2), z.min(z2)], [x.max(x2), y.max(y2), z.max(z2)]);
    if (0..3).any(|i| hi[i].checked_sub(lo[i]).is_none_or(|d| d > 32)) { return false; }
    let covered = |c: &[i64; 3]| (0..3).all(|i| c[i] >= lo[i] && c[i] <= hi[i])
        && (args["hollow"] != true || (0..3).any(|i| c[i] == lo[i] || c[i] == hi[i]));
    if op == "mc.clear_area" {
        let floor = args["floor_y"].as_i64().unwrap_or(i64::MIN);
        cells.retain(|c, block| !(covered(c) && c[1] > floor && args["blocks"].as_array().is_none_or(|list|
            list.iter().any(|b| b.as_str().is_some_and(|b| b.trim_start_matches("minecraft:") == block)))));
        return true;
    }
    // Apply replacements chronologically, including non-bench blocks. Keep the material so
    // selective clears do not erase a surviving support of another wood species.
    cells.retain(|c, _| !covered(c));
    if !keep(args) { return true; }
    let block = args["block"].as_str().unwrap_or("").trim_start_matches("minecraft:");
    for cx in lo[0]..=hi[0] { for cy in lo[1]..=hi[1] { for cz in lo[2]..=hi[2] {
        let cell = [cx, cy, cz];
        if covered(&cell) {
            cells.insert(cell, block.to_owned());
            if cells.len() > MAX_TREE_CELLS { return false; }
        }
    } } }
    true
}

fn collect_tree_cells(op: &str, args: &Value, logs: &mut Cells, leaves: &mut Cells) -> bool {
    if !matches!(op, "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.dig") { return true; }
    let int = |k: &str| args[k].as_i64();
    let (Some(x), Some(y), Some(z)) = (int("x"), int("y"), int("z")) else { return true; };
    if op == "mc.dig" { logs.remove(&[x, y, z]); leaves.remove(&[x, y, z]); return true; }
    let (x2,y2,z2) = if op == "mc.place" { (x,y,z) } else { (int("x2").unwrap_or(x),int("y2").unwrap_or(y),int("z2").unwrap_or(z)) };
    let (lo,hi) = ([x.min(x2),y.min(y2),z.min(z2)],[x.max(x2),y.max(y2),z.max(z2)]);
    if (0..3).any(|i| hi[i].checked_sub(lo[i]).is_none_or(|d| d > 32)) { return false; }
    let inside = |c: &[i64; 3]| (0..3).all(|i| c[i] >= lo[i] && c[i] <= hi[i]);
    // clear_area protects every cell at or below floor_y.
    let floor = if op == "mc.clear_area" { args["floor_y"].as_i64().unwrap_or(i64::MIN) } else { i64::MIN };
    let covered = |c: &[i64; 3]| inside(c) && c[1] > floor
        && (args["hollow"] != true || (0..3).any(|i| c[i] == lo[i] || c[i] == hi[i]));
    // Later receipts overwrite earlier cells: a non-tree block (ornament wool, air, a star) or a
    // clear_area removes leaves/logs it covers, so the done gate sees the surviving silhouette (#1043).
    let tree = tree_block(args);
    let block = args["block"].as_str().unwrap_or("");
    let allowed = |name: &str| args["blocks"].as_array().is_none_or(|list| list.iter()
        .any(|b| b.as_str().is_some_and(|b| b.trim_start_matches("minecraft:") == name)));
    if op == "mc.clear_area" {
        logs.retain(|c| !(covered(c) && allowed("spruce_log")));
        leaves.retain(|c| !(covered(c) && allowed("spruce_leaves")));
        return true;
    }
    if !tree {
        logs.retain(|c| !covered(c));
        leaves.retain(|c| !covered(c));
        return true;
    }
    for cx in lo[0]..=hi[0] { for cy in lo[1]..=hi[1] { for cz in lo[2]..=hi[2] {
        let cell = [cx,cy,cz];
        if !covered(&cell) { continue; }
        logs.remove(&cell); leaves.remove(&cell);
        if block.ends_with("spruce_log") { logs.insert(cell); } else { leaves.insert(cell); }
        if logs.len() + leaves.len() > MAX_TREE_CELLS { return false; }
    } } }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn bench_clear_respects_material_and_floor() {
        let mut cells = std::collections::BTreeMap::new();
        for (y, block) in [(77, "oak_log"), (78, "oak_planks"), (79, "spruce_planks")] {
            assert!(collect_bench_cells("mc.place", &json!({"x":0,"y":y,"z":0,"block":block}), &mut cells));
        }
        let mut clear = json!({"x":0,"y":77,"z":0,"x2":0,"y2":79,"z2":0,
            "floor_y":77,"blocks":["minecraft:oak_planks"]});
        assert!(collect_bench_cells("mc.clear_area", &clear, &mut cells));
        assert_eq!(cells.len(), 2);
        assert!(cells.contains_key(&[0,77,0]) && cells.contains_key(&[0,79,0]));
        clear["blocks"] = Value::Null;
        assert!(collect_bench_cells("mc.clear_area", &clear, &mut cells));
        assert_eq!(cells.len(), 1);
        clear["floor_y"] = json!(76);
        assert!(collect_bench_cells("mc.clear_area", &clear, &mut cells));
        assert!(cells.is_empty());
        assert!(collect_bench_cells("mc.place", &json!({"x":0,"y":77,"z":0,"block":"oak_log"}), &mut cells));
        assert!(collect_bench_cells("mc.dig", &json!({"x":0,"y":77,"z":0}), &mut cells));
        assert!(cells.is_empty());
    }

    #[test]
    fn tree_geometry_budget_deduplicates_and_refuses_overflow() {
        let (mut logs, mut leaves) = (Cells::new(), Cells::new());
        let ring = json!({"block":"minecraft:spruce_leaves","x":0,"y":0,"z":0,"x2":15,"y2":15,"z2":15});
        assert!(collect_tree_cells("mc.fill_area", &ring, &mut logs, &mut leaves));
        assert_eq!(leaves.len(), MAX_TREE_CELLS);
        for _ in 0..3 { assert!(collect_tree_cells("mc.fill_area", &ring, &mut logs, &mut leaves)); }
        assert!(!collect_tree_cells("mc.place", &json!({"block":"spruce_log","x":20,"y":0,"z":0}), &mut logs, &mut leaves));
        assert_eq!(logs.len() + leaves.len(), MAX_TREE_CELLS + 1);
        assert!(!collect_tree_cells("mc.fill_area", &json!({"block":"spruce_log","x":i64::MIN,"x2":i64::MAX,"y":0,"z":0}), &mut Cells::new(), &mut Cells::new()));
    }

    #[test]
    fn partial_tree_mutations_survive_compaction_without_authorizing_construction() {
        for status in ["done", "failed", "timed_out", "cancelled"] {
            let row = json!({"op":"mc.clear_area","verified":status == "done","args_json":"{}",
                "outcome":{"source":"adapter","result":{"status":status,"evidence":{
                    "changed":[{"pos":{"x":344,"y":79,"z":8}}, {"pos":{"x":345}}],
                    "skipped":[{"code":"not_in_claim"}]}}}});
            let expected = json!([[344,79,8]]);
            assert_eq!(tree_invalidated(&row), expected);
            let mut receipts = vec![row.to_string(); crate::FULL_RECEIPTS + 1];
            for _ in 0..3 {
                crate::receipts::compact_evidence(&mut receipts);
                let compact: Value = serde_json::from_str(&receipts[0]).unwrap();
                assert_eq!(tree_invalidated(&compact), expected);
                assert!(!constructed(&compact));
                let mut retired = compact.clone();
                retired["superseded"] = json!(true);
                assert_eq!(tree_invalidated(&retired), json!([]));
            }
        }
        let overflow = json!({"op":"mc.clear_area","verified":true,
            "outcome":{"source":"adapter","result":{"status":"failed","evidence":{
                "changed":vec![json!({"pos":{"x":0,"y":0,"z":0}}); MAX_TREE_CELLS + 1]}}}});
        assert_eq!(tree_invalidated(&overflow), json!(false));
    }

    #[test]
    fn actor_tree_projection_is_bounded_and_idempotent() {
        let mut args = json!({"params":{"steps":vec![json!({"op":"mc.fill_area","args":{
            "block":"minecraft:spruce_leaves","x":0,"y":78,"z":0,"x2":4,"y2":78,"z2":4,
            "irrelevant":"discard me"}}); crate::MAX_BATCH + 1]}});
        assert!(tree_projection(&json!({"args_json":args.to_string()})).is_null());
        args["params"]["steps"].as_array_mut().unwrap().pop();
        let mut row = json!({"args_json":args.to_string()});
        let projection = tree_projection(&row);
        assert_eq!(projection.as_array().unwrap().len(), crate::MAX_BATCH);
        assert!(projection[0]["args"]["irrelevant"].is_null());
        row["tree_geometry"] = projection.clone();
        row["args_json"] = json!("{\"summarized\":true}");
        assert_eq!(tree_projection(&row), projection);
    }

    #[test]
    fn standalone_clear_preserves_filters_through_compaction() {
        let params = json!({"x":0,"y":77,"z":0,"x2":1,"y2":79,"z2":0,
            "floor_y":78,"blocks":["minecraft:spruce_leaves"]});
        let row = json!({"op":"actor.assign_program","verified":true,
            "args_json":json!({"program":"clear_area","params":params}).to_string(),
            "outcome":{"source":"actor","result":{"status":"done",
                "evidence":{"changed":[{"pos":{"x":0,"y":79,"z":0}}]}}}});
        let mut receipts = vec![row.to_string(); crate::FULL_RECEIPTS + 1];
        for _ in 0..3 {
            crate::receipts::compact_evidence(&mut receipts);
            let compact: Value = serde_json::from_str(&receipts[0]).unwrap();
            let geometry = tree_projection(&compact);
            assert_eq!(geometry[0]["args"]["floor_y"], 78);
            assert_eq!(geometry[0]["args"]["blocks"], params["blocks"]);
            let mut logs = Cells::from([[0,79,0]]);
            let mut leaves = Cells::from([[1,78,0],[1,79,0]]);
            assert!(collect_tree_cells("mc.clear_area", &geometry[0]["args"], &mut logs, &mut leaves));
            assert_eq!(logs, Cells::from([[0,79,0]]), "block filter protects logs");
            assert_eq!(leaves, Cells::from([[1,78,0]]), "floor protects lower leaves");
        }
    }

    #[test]
    fn only_verified_current_positive_changes_survive_repeated_compaction() {
        for changes in [Value::Null, json!([]), json!("placed"), json!([null]),
            json!([{"pos":{"x":1,"y":70,"z":0}}])] {
            let positive = changes.is_array() && changes[0].is_object();
            let row = json!({"op":"mc.place","args_json":"{}","verified":true,
                "outcome":{"source":"adapter","result":{"status":"done","evidence":{"changed":changes}}}});
            let mut receipts = vec![row.to_string(); crate::FULL_RECEIPTS + 1];
            for _ in 0..3 {
                crate::receipts::compact_evidence(&mut receipts);
                let compact: Value = serde_json::from_str(&receipts[0]).unwrap();
                assert_eq!(constructed(&compact), positive);
                assert!(compact["outcome"]["result"]["evidence"]["changed"].is_null());
            }
            for invalid in [json!({"superseded":true}), json!({"verified":false}),
                json!({"op":"mc.goto"}), json!({"outcome":{"source":"adapter","result":{"status":"done"}}})] {
                let mut invalid_row = row.clone();
                for (key, value) in invalid.as_object().unwrap() { invalid_row[key] = value.clone(); }
                assert!(!constructed(&invalid_row));
            }
        }
    }
}

/// Independent-verifier multi-story contract (#1224): "two fresh upper stories and traversable stairs"
/// needs continuous stair flights (consecutive treads one block up and one block along, not isolated
/// stairs at one height) reaching each of two upper floors. Judged from confirmed changed-cell
/// geometry, never `placed` receipt counts. Unknown geometry grants no verdict, so it never blocks.
pub(crate) fn stories_request(job: &Job, construction: Option<bool>) -> bool {
    let intent = format!("{} {}", job.intent, job.active_request).to_lowercase();
    let words: Vec<&str> = intent.split(|c: char| !c.is_alphanumeric()).collect();
    let story = words.iter().any(|w| matches!(*w, "stories" | "storeys"));
    !(construction == Some(false) || !story || !words.iter().any(|w| matches!(*w, "upper" | "fresh" | "stairs" | "stair")))
}

/// Confirmed stair-tread cells from changed-cell geometry; `None` when geometry is unknown.
pub(crate) fn confirmed_treads(job: &Job) -> Option<std::collections::BTreeSet<[i64; 3]>> {
    let mut cells = std::collections::BTreeMap::<[i64; 3], String>::new();
    for row in job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok()) {
        if !constructed(&row) && !(matches!(row["op"].as_str(), Some("mc.clear_area" | "mc.dig")) && row["verified"] == true && receipt_complete(&row)) { continue; }
        let args: Value = row["args_json"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or(Value::Null);
        let steps: Vec<(String, Value)> = match row["op"].as_str() {
            Some("actor.assign_program") => {
                let projection = tree_projection(&row);
                let list = projection.as_array()?;
                list.iter().map(|s| (s["op"].as_str().unwrap_or("").to_owned(), s["args"].clone())).collect()
            }
            Some("mc.blueprint") => return None,
            Some(op) => vec![(op.to_owned(), args)],
            None => continue,
        };
        for (op, args) in steps { if !collect_cells(&op, &args, &mut cells, stairs_block) { return None; } }
    }
    Some(cells.keys().copied().collect())
}

pub(crate) fn stories_gap(job: &Job, construction: Option<bool>) -> Option<String> {
    if !stories_request(job, construction) { return None; }
    let treads = confirmed_treads(job)?;
    // A flight is a maximal chain of treads, each one block up and one block along the same horizontal axis.
    let mut flights: Vec<(i64, i64)> = Vec::new();
    for t in &treads {
        for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
            let before = [t[0] - dx, t[1] - 1, t[2] - dz];
            if treads.contains(&before) { continue; }
            let mut top = *t;
            let mut len = 1;
            while let Some(next) = treads.get(&[top[0] + dx, top[1] + 1, top[2] + dz]) { top = *next; len += 1; }
            if len >= 2 { flights.push((t[1], top[1])); }
        }
    }
    // Two stories need two flights, the second one starting at or above where the first ends.
    flights.sort();
    let first_top = flights.first().map(|f| f.1);
    let two = first_top.is_some_and(|top| flights.iter().any(|f| f.0 >= top));
    if two { return None; }
    let isolated = treads.len().saturating_sub(flights.iter().map(|f| (f.1 - f.0 + 1) as usize).sum::<usize>());
    Some(format!("{} confirmed continuous stair flight(s) of 2+ treads, need one per upper story ({} stair block(s) are isolated)", flights.len(), isolated))
}
