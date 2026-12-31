//! Receipt-backed Minecraft construction geometry, independent of receipt prose.
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

pub const MAX_PARTS: usize = 24;
/// Budget for the entire compact JSON manifest, including field names.
pub const MAX_PARTS_BYTES: usize = 1536;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuiltPart {
    pub part_id: String,
    /// Separate identity namespace for unnamed source steps, even if an explicit
    /// part_id is literally "step-N". Absent on explicit and legacy entries.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unnamed_step: Option<u64>,
    pub skill: String,
    pub bounds: [i64; 6],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block: Option<String>,
}

fn trim(parts: &mut Vec<BuiltPart>) {
    while parts.len() > MAX_PARTS || serde_json::to_vec(parts).map_or(true, |v| v.len() > MAX_PARTS_BYTES) {
        if parts.is_empty() { break; }
        parts.remove(0);
    }
}

pub(super) fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<BuiltPart>, D::Error> {
    let mut parts = Vec::new();
    for part in Vec::<BuiltPart>::deserialize(d)? { upsert(&mut parts, part); }
    Ok(parts)
}

fn upsert(parts: &mut Vec<BuiltPart>, part: BuiltPart) {
    // Preserve identities and registry IDs exactly, never clip them into aliases.
    if part.part_id.is_empty() || part.part_id.len() > 64 || part.skill.len() > 64
        || part.block.as_ref().is_some_and(|b| b.len() > 256)
        || (0..3).any(|i| part.bounds[i] > part.bounds[i+3]) { return; }
    parts.retain(|p| p.part_id != part.part_id || p.unnamed_step != part.unnamed_step);
    parts.push(part);
    trim(parts);
}

fn box_for(op: &str, args: &Value) -> Option<[i64; 6]> {
    let a = [args["x"].as_i64()?, args["y"].as_i64()?, args["z"].as_i64()?];
    let mut b = a;
    for (i, axis) in ["x", "y", "z"].iter().enumerate() {
        b[i] = if op == "mc.blueprint" {
            let extent = args["size"][*axis].as_i64()?;
            if extent < 1 { return None; }
            a[i].checked_add(extent - 1)?
        } else {
            args[["x2", "y2", "z2"][i]].as_i64().unwrap_or(a[i])
        };
    }
    Some([a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2]),
        a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])])
}

/// Only called for complete, non-superseded plans, before receipt compression.
/// Geometry is a historical envelope, not live occupancy or permission to edit.
/// Same-ID children within a plan form one part; a later plan replaces that part.
pub(super) fn record(parts: &mut Vec<BuiltPart>, steps: &Value) {
    let mut batch: Vec<BuiltPart> = Vec::new();
    for (index, step) in steps.as_array().into_iter().flatten().enumerate() {
        let op = step["op"].as_str().unwrap_or("");
        if !matches!(op, "mc.fill_area" | "mc.place" | "mc.clear_area" | "mc.dig" | "mc.blueprint") { continue; }
        let skill = step["skill"].as_str().unwrap_or_else(|| op.strip_prefix("mc.").unwrap_or(op));
        // A macro's preparation/headroom is not the built shell/roof footprint.
        if op == "mc.clear_area" && skill != "clear_area" && skill != "cut_opening" { continue; }
        let Some(bounds) = box_for(op, &step["args"]) else { continue; };
        let explicit_id = step["part_id"].as_str();
        let unnamed_step = explicit_id.is_none().then(||
            step["part_index"].as_u64().unwrap_or(index as u64 + 1));
        let id = explicit_id.map(str::to_owned).unwrap_or_else(||
            format!("step-{}", unnamed_step.unwrap()));
        let block = step["args"]["block"].as_str().map(str::to_owned);
        if let Some(part) = batch.iter_mut().find(|p| p.part_id == id && p.unnamed_step == unnamed_step) {
            for i in 0..3 {
                part.bounds[i] = part.bounds[i].min(bounds[i]);
                part.bounds[i+3] = part.bounds[i+3].max(bounds[i+3]);
            }
            if part.block.is_none() { part.block = block; }
        } else {
            batch.push(BuiltPart { part_id: id, unnamed_step, skill: skill.into(), bounds, block });
        }
    }
    for part in batch { upsert(parts, part); }
}
