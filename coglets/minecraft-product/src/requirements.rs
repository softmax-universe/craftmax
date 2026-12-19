use crate::{Job, receipts::receipt_complete};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BlockRequirement {
    pub name: String,
    pub any_of: Vec<String>,
}

fn registry_id(block: &str) -> bool {
    block.strip_prefix("minecraft:").is_some_and(|name| !name.is_empty()
        && name.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_'))
        && block != "minecraft:air"
}

pub(crate) fn validate(job: &Job, proposed: &Option<Vec<BlockRequirement>>) -> Result<(), String> {
    let Some(requirements) = proposed else { return Ok(()); };
    let mut merged = job.completion_requirements.clone().unwrap_or_default();
    for requirement in requirements {
        if requirement.name.trim().is_empty() || requirement.name.len() > 80
            || requirement.name.chars().any(char::is_control)
            || !(1..=16).contains(&requirement.any_of.len())
            || !requirement.any_of.iter().all(|block| registry_id(block)) {
            return Err("completion_requirements: use a nonempty name (<=80 bytes) and 1..16 exact non-air minecraft registry IDs in any_of".into());
        }
        if requirement.any_of.len() > 1 && requirement.any_of.iter().any(|block| block == "minecraft:water") {
            return Err("completion_requirements: minecraft:water must be its own requirement; any other alternative (stone, ice) could settle a water feature without water".into());
        }
        if let Some(previous) = merged.iter().find(|previous| previous.name == requirement.name) {
            if previous != requirement {
                return Err("completion_requirements: retained requirements cannot be weakened or redefined; report an obstruction instead".into());
            }
        } else {
            merged.push(requirement.clone());
        }
    }
    if requirements.len() > 32 || merged.len() > 32 {
        return Err("completion_requirements: at most 32 retained requirements".into());
    }
    Ok(())
}

pub(crate) fn retain(job: &mut Job, proposed: Option<Vec<BlockRequirement>>) {
    if let Some(requirements) = proposed {
        let retained = job.completion_requirements.get_or_insert_with(Vec::new);
        for requirement in requirements {
            if !retained.contains(&requirement) { retained.push(requirement); }
        }
    }
}

pub(crate) fn confirmed_blocks(row: &Value) -> Vec<String> {
    if row["superseded"] == true || row["verified"] != true || !receipt_complete(row)
        || !matches!(row["op"].as_str(), Some("mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program")) {
        return vec![];
    }
    if let Some(retained) = row["confirmed_blocks"].as_array() {
        return retained.iter().filter_map(Value::as_str).filter(|block| registry_id(block)).map(str::to_owned).collect();
    }
    let mut blocks = Vec::new();
    for cell in row["outcome"]["result"]["evidence"]["changed"].as_array().into_iter().flatten() {
        if !["x", "y", "z"].iter().all(|axis| cell["pos"][axis].as_i64().is_some()) { continue; }
        if let Some(block) = cell["to"].as_str().filter(|block| registry_id(block)) {
            if !blocks.iter().any(|existing| existing == block) { blocks.push(block.to_owned()); }
        }
    }
    blocks
}

pub(crate) fn missing(job: &Job) -> Vec<String> {
    if job.construction_required != Some(true) { return vec![]; }
    let Some(requirements) = &job.completion_requirements else {
        return vec!["completion_requirements declaration for active_request (unknown)".into()];
    };
    let blocks: Vec<String> = job.receipts.iter().filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .flat_map(|row| confirmed_blocks(&row)).collect();
    let mut missing: Vec<String> = requirements.iter()
        .filter(|requirement| !requirement.any_of.iter().any(|block| blocks.contains(block)))
        .map(|requirement| requirement.name.clone()).collect();
    // A fountain without water is not a fountain. The planner may declare `[]` or omit the water
    // requirement (#1226); the host enforces it so stone-only receipts never settle the build.
    if wants_fountain_water(job) && !blocks.iter().any(|block| block == "minecraft:water")
        && !requirements.iter().any(|requirement| requirement.any_of.iter().any(|block| block == "minecraft:water")) {
        missing.push("fountain water (minecraft:water)".into());
    }
    missing
}

/// True for a fountain request that did not explicitly ask for a dry one.
fn wants_fountain_water(job: &Job) -> bool {
    let text = format!("{} {}", job.intent, job.active_request).to_lowercase();
    text.contains("fountain") && !["dry", "no water", "without water", "waterless"].iter().any(|w| text.contains(w))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn placement() -> Value {
        json!({"op":"mc.place","args_json":"{\"block\":\"minecraft:spruce_door\"}","verified":true,
            "outcome":{"source":"adapter","result":{"status":"done","evidence":{
                "changed":[{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:spruce_door"}]}}}})
    }

    #[test]
    fn only_exact_verified_changed_cells_are_feature_evidence() {
        let valid = placement();
        assert_eq!(confirmed_blocks(&valid), vec!["minecraft:spruce_door"]);
        for patch in [json!({"verified":false}), json!({"verified":null}), json!({"superseded":true}),
            json!({"op":"mc.query"}), json!({"outcome":{"source":"model","result":{"status":"done"}}})] {
            let mut row = valid.clone();
            for (key, value) in patch.as_object().unwrap() { row[key] = value.clone(); }
            assert!(confirmed_blocks(&row).is_empty(), "{row}");
        }
        for changed in [json!([]), json!([null]), json!([{"to":"minecraft:spruce_door"}]),
            json!([{"pos":{"x":"1","y":70,"z":0},"to":"minecraft:spruce_door"}]),
            json!([{"pos":{"x":1,"y":70,"z":0},"to":"note: minecraft:spruce_door"}]),
            json!([{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:air"}])] {
            let mut row = valid.clone();
            row["outcome"]["result"]["evidence"]["changed"] = changed;
            assert!(confirmed_blocks(&row).is_empty(), "{row}");
        }
        for code in ["occupied", "protected", "unreachable"] {
            let mut row = valid.clone();
            row["outcome"]["result"]["evidence"]["skipped"] = json!([{"code":code}]);
            assert!(confirmed_blocks(&row).is_empty());
        }
    }

    #[test]
    fn compaction_retains_only_validated_evidence_repeatedly() {
        for verified in [true, false] {
            let mut row = placement();
            row["op"] = json!("actor.assign_program");
            row["outcome"]["source"] = json!("actor");
            row["verified"] = json!(verified);
            row["args_json"] = json!(json!({"program":"build_plan","params":{"steps":vec![json!({"op":"mc.place","args":{"block":"minecraft:stone"}}); 16]}}).to_string());
            let mut rows = vec![row.to_string(); crate::FULL_RECEIPTS + 1];
            for _ in 0..4 {
                crate::receipts::compact_evidence(&mut rows);
                let compacted: Value = serde_json::from_str(&rows[0]).unwrap();
                assert_eq!(confirmed_blocks(&compacted), if verified { vec!["minecraft:spruce_door"] } else { vec![] });
                assert!(compacted["outcome"]["result"]["evidence"]["changed"].is_null());
                assert!(compacted["args_json"].as_str().unwrap().len() < 512);
            }
        }
    }
}
