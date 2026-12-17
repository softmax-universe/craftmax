//! Bounded model context, distinct from the full live inspection projection.
use serde_json::{Value, json};

pub(crate) fn wire(state: &Value) -> String {
    let mut wire = json!({"jsonrpc":"2.0","method":"mc.state","params":state});
    if wire.to_string().len() > 16384 {
        // Scans can cover thousands of blocks. Never label an omitted scan empty.
        if let Some(data) = wire["params"]["data"].as_object_mut() {
            data.remove("scan");
            data.insert("observation_truncated".into(), json!(true));
        }
    }
    while wire.to_string().len() > 16384 {
        // Drop the largest optional field first; preserve helper/owner identity
        // and positions for admission/grounding. Inspection retains all bytes.
        let key = wire["params"]["data"].as_object().and_then(|data| {
            data.iter()
                .filter(|(k, _)| {
                    !matches!(k.as_str(), "pos" | "hp" | "owner" | "observation_truncated")
                })
                .max_by_key(|(_, v)| v.to_string().len())
                .map(|(k, _)| k.clone())
        });
        if let Some(key) = key {
            wire["params"]["data"].as_object_mut().unwrap().remove(&key);
        } else {
            // Oversized owner metadata is not required for world context. The
            // full owner remains in the daemon's independent dispatch binding.
            wire["params"]["data"] = json!({"pos":state["data"]["pos"],"hp":state["data"]["hp"],"observation_truncated":true});
            if wire.to_string().len() > 16384 {
                wire["params"] = json!({"data":{"observation_truncated":true}});
            }
        }
    }
    wire.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn large_scan_is_bounded_without_altering_live_state() {
        let state = json!({"body":"h_pip","data":{"pos":{"x":1,"y":70,"z":2},"hp":20,
            "scan":(0..400).map(|x| json!({"pos":{"x":x,"y":70,"z":2},"block":"minecraft:stone"})).collect::<Vec<_>>()}});
        let raw = wire(&state);
        assert!(raw.len() <= 16384);
        let v: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["params"]["data"]["pos"], state["data"]["pos"]);
        assert_eq!(v["params"]["data"]["observation_truncated"], true);
        assert!(v["params"]["data"].get("scan").is_none());
        assert_eq!(state["data"]["scan"].as_array().unwrap().len(), 400);
    }
}
