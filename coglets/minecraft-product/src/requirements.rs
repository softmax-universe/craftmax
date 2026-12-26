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
    block.strip_prefix("minecraft:").is_some_and(|name| {
        !name.is_empty()
            && name
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
    }) && block != "minecraft:air"
}

fn dedup_registry_ids(ids: &[String]) -> Vec<String> {
    let mut unique = Vec::with_capacity(ids.len());
    for id in ids {
        if !unique.contains(id) {
            unique.push(id.clone());
        }
    }
    unique
}

fn normalized_set(ids: &[String]) -> std::collections::BTreeSet<&str> {
    ids.iter().map(String::as_str).collect()
}

pub(crate) fn validate(job: &Job, proposed: &Option<Vec<BlockRequirement>>) -> Result<(), String> {
    let Some(requirements) = proposed else {
        return Ok(());
    };
    let mut merged = job.completion_requirements.clone().unwrap_or_default();
    for requirement in requirements {
        let canonical = dedup_registry_ids(&requirement.any_of);
        if requirement.name.trim().is_empty()
            || requirement.name.len() > 80
            || requirement.name.chars().any(char::is_control)
            || !(1..=16).contains(&requirement.any_of.len())
            || !canonical.iter().all(|block| registry_id(block))
        {
            return Err("completion_requirements: use a nonempty name (<=80 bytes) and 1..16 exact non-air minecraft registry IDs in any_of".into());
        }
        if canonical.len() > 1 && canonical.iter().any(|block| block == "minecraft:water") {
            return Err("completion_requirements: minecraft:water must be its own requirement; any other alternative (stone, ice) could settle a water feature without water".into());
        }
        if let Some(previous) = merged
            .iter()
            .find(|previous| previous.name == requirement.name)
        {
            if normalized_set(&previous.any_of) != normalized_set(&canonical) {
                return Err(format!(
                    "completion_requirements: retained requirement '{}' cannot be weakened or redefined; leave completion_requirements null to keep retained requirements unchanged, or report an obstruction instead",
                    requirement.name
                ));
            }
        } else {
            merged.push(BlockRequirement {
                name: requirement.name.clone(),
                any_of: canonical,
            });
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
            if retained
                .iter()
                .any(|existing| existing.name == requirement.name)
            {
                continue;
            }
            retained.push(BlockRequirement {
                name: requirement.name,
                any_of: dedup_registry_ids(&requirement.any_of),
            });
        }
    }
}

pub(crate) fn confirmed_blocks(row: &Value) -> Vec<String> {
    if row["superseded"] == true
        || row["verified"] != true
        || !receipt_complete(row)
        || !matches!(
            row["op"].as_str(),
            Some(
                "mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program" | "skill.run"
            )
        )
    {
        return vec![];
    }
    if let Some(retained) = row["confirmed_blocks"].as_array() {
        return retained
            .iter()
            .filter_map(Value::as_str)
            .filter(|block| registry_id(block))
            .map(str::to_owned)
            .collect();
    }
    let mut blocks = Vec::new();
    for cell in row["outcome"]["result"]["evidence"]["changed"]
        .as_array()
        .into_iter()
        .flatten()
    {
        if !["x", "y", "z"]
            .iter()
            .all(|axis| cell["pos"][axis].as_i64().is_some())
        {
            continue;
        }
        if let Some(block) = cell["to"].as_str().filter(|block| registry_id(block)) {
            if !blocks.iter().any(|existing| existing == block) {
                blocks.push(block.to_owned());
            }
        }
    }
    blocks
}

pub(crate) fn missing(job: &Job) -> Vec<String> {
    if job.construction_required != Some(true) {
        return vec![];
    }
    let Some(requirements) = &job.completion_requirements else {
        return vec!["completion_requirements declaration for active_request (unknown)".into()];
    };
    let blocks: Vec<String> = job
        .receipts
        .iter()
        .filter_map(|raw| serde_json::from_str::<Value>(raw).ok())
        .flat_map(|row| confirmed_blocks(&row))
        .collect();
    let missing: Vec<String> = requirements
        .iter()
        .filter(|requirement| {
            !requirement
                .any_of
                .iter()
                .any(|block| blocks.contains(block))
        })
        .map(|requirement| requirement.name.clone())
        .collect();
    missing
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
        for patch in [
            json!({"verified":false}),
            json!({"verified":null}),
            json!({"superseded":true}),
            json!({"op":"mc.query"}),
            json!({"outcome":{"source":"model","result":{"status":"done"}}}),
        ] {
            let mut row = valid.clone();
            for (key, value) in patch.as_object().unwrap() {
                row[key] = value.clone();
            }
            assert!(confirmed_blocks(&row).is_empty(), "{row}");
        }
        for changed in [
            json!([]),
            json!([null]),
            json!([{"to":"minecraft:spruce_door"}]),
            json!([{"pos":{"x":"1","y":70,"z":0},"to":"minecraft:spruce_door"}]),
            json!([{"pos":{"x":1,"y":70,"z":0},"to":"note: minecraft:spruce_door"}]),
            json!([{"pos":{"x":1,"y":70,"z":0},"to":"minecraft:air"}]),
        ] {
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
                assert_eq!(
                    confirmed_blocks(&compacted),
                    if verified {
                        vec!["minecraft:spruce_door"]
                    } else {
                        vec![]
                    }
                );
                assert!(compacted["outcome"]["result"]["evidence"]["changed"].is_null());
                assert!(compacted["args_json"].as_str().unwrap().len() < 512);
            }
        }
    }

    #[test]
    fn retained_requirement_set_equivalence_and_null_guidance() {
        let mut job: crate::Job = serde_json::from_value(serde_json::json!({
            "correlation": "a".repeat(32),
            "intent": "Build a house.",
            "command_owner_snapshot": null,
            "play_profile": "creative-sandbox",
            "advertised_ops": [],
            "rounds": 0,
            "receipts": []
        }))
        .unwrap();
        let initial = vec![
            BlockRequirement {
                name: "walls".into(),
                any_of: vec![
                    "minecraft:oak_planks".into(),
                    "minecraft:stone_bricks".into(),
                ],
            },
            BlockRequirement {
                name: "water".into(),
                any_of: vec!["minecraft:water".into(), "minecraft:water".into()],
            },
        ];
        validate(&job, &Some(initial.clone())).unwrap();
        retain(&mut job, Some(initial));
        assert_eq!(
            job.completion_requirements.as_ref().unwrap()[1].any_of,
            vec!["minecraft:water"]
        );

        // Reordered/duplicate set with same name is accepted and does not duplicate retained entries.
        let reordered = vec![BlockRequirement {
            name: "walls".into(),
            any_of: vec![
                "minecraft:stone_bricks".into(),
                "minecraft:oak_planks".into(),
                "minecraft:stone_bricks".into(),
            ],
        }];
        validate(&job, &Some(reordered.clone())).unwrap();
        retain(&mut job, Some(reordered));
        assert_eq!(job.completion_requirements.as_ref().unwrap().len(), 2);

        // Actual change is rejected with both "cannot be weakened" and null preservation guidance.
        let changed = vec![BlockRequirement {
            name: "walls".into(),
            any_of: vec!["minecraft:cobblestone".into()],
        }];
        let err = validate(&job, &Some(changed)).unwrap_err();
        assert!(err.contains("cannot be weakened"), "{err}");
        assert!(err.contains("leave completion_requirements null"), "{err}");
        validate(&job, &None).unwrap();
    }
}
