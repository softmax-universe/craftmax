//! Minecraft-specific historical build projection, never live geometry or completion proof.
use serde_json::{Value, json};

pub(crate) fn remember(builds: &mut Vec<Value>, op: &str, receipt: &Value) {
    if !matches!(
        op,
        "mc.place" | "mc.fill_area" | "mc.blueprint" | "actor.assign_program"
    ) {
        return;
    }
    let Some(changed) = receipt["result"]["evidence"]["changed"].as_array() else {
        return;
    };
    let cells: Vec<_> = changed
        .iter()
        .filter(|cell| {
            let material = cell["to"].as_str().unwrap_or("");
            material.starts_with("minecraft:")
                && material.len() <= 128
                && !matches!(
                    material,
                    "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
                )
                && ["x", "y", "z"]
                    .iter()
                    .all(|axis| cell["pos"][axis].as_i64().is_some())
        })
        .take(12)
        .collect();
    if cells.is_empty() {
        return;
    }
    let mut materials: Vec<_> = cells.iter().filter_map(|c| c["to"].as_str()).collect();
    materials.sort_unstable();
    materials.dedup();
    let mut min = json!({});
    let mut max = json!({});
    for axis in ["x", "y", "z"] {
        min[axis] = json!(cells.iter().filter_map(|c| c["pos"][axis].as_i64()).min());
        max[axis] = json!(cells.iter().filter_map(|c| c["pos"][axis].as_i64()).max());
    }
    if builds.len() >= 12 {
        builds.remove(0);
    }
    builds.push(
        json!({"source":"confirmed_block_changes","historical":true,"sampled":true,
        "materials":materials,"sample_bounds":{"min":min,"max":max}}),
    );
}

pub(crate) fn merge(memory: &mut Option<Value>, builds: &[Value]) {
    if builds.is_empty() {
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
    for build in builds {
        if !combined.contains(build) {
            combined.push(build.clone());
        }
    }
    memory["world"]["builds"] = json!(
        combined
            .into_iter()
            .rev()
            .take(24)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
    );
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_observed_non_air_changes_enter_bounded_historical_memory() {
        let mut builds = Vec::new();
        remember(
            &mut builds,
            "mc.fill_area",
            &json!({"result":{"status":"failed","evidence":{"requested":64}}}),
        );
        assert!(builds.is_empty());
        let receipt = json!({"result":{"status":"failed","evidence":{"changed":[
            {"pos":{"x":1,"y":70,"z":0},"to":"minecraft:cobblestone"},
            {"pos":{"x":2,"y":70,"z":0},"to":"minecraft:air"}
        ]}}});
        for _ in 0..20 {
            remember(&mut builds, "actor.assign_program", &receipt);
        }
        assert_eq!(builds.len(), 12);
        assert_eq!(builds[0]["materials"], json!(["minecraft:cobblestone"]));
        assert_eq!(builds[0]["sample_bounds"]["max"]["x"], 1);
        assert_eq!(builds[0]["historical"], true);
        let mut memory =
            Some(json!({"world":{"builds":[{"name":"existing"}]},"other":"preserved"}));
        merge(&mut memory, &builds);
        let memory = memory.unwrap();
        assert_eq!(memory["other"], "preserved");
        assert_eq!(memory["world"]["builds"][0]["name"], "existing");
        assert_eq!(memory["world"]["builds"].as_array().unwrap().len(), 2);
    }
}
