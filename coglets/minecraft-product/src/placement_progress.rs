//! Minecraft placement receipts must show changes, not merely attempted writes.
use super::*;

pub(crate) const MAX_NON_PROGRESS_ROUNDS: u64 = 8;
const NOOP: &str = "noop_placement: target already matches or did not change (changed: []); inspect why or accept existing block / report obstruction — do not repeat identical placement.";

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Progress {
    pub(crate) rounds: u64,
    // Canonical op/args keys survive intervening queries and checkpoint reloads.
    noops: BTreeMap<String, u64>,
}

impl Progress {
    pub(crate) fn receipt(&mut self, op: &str, args: &str, receipt: &Value, verified: bool, superseded: bool) -> Option<Value> {
        if superseded { return None; }
        let result = &receipt["result"];
        let placement = matches!(op, "mc.place" | "mc.fill_area");
        let changed = result["evidence"]["changed"].as_array();
        if placement && changed.is_some_and(Vec::is_empty) {
            let canonical: Value = serde_json::from_str(args).unwrap_or(Value::Null);
            let key = format!("{op}:{canonical}");
            // A turn has at most 32 actions per round; keep checkpoint size bounded.
            if !self.noops.contains_key(&key) && self.noops.len() >= 8 { self.noops.clear(); }
            let repeats = self.noops.entry(key).or_default();
            *repeats += 1;
            if *repeats >= 2 {
                return Some(json!({"source":"local.validation","code":"noop_placement","reason":NOOP,"op":op}));
            }
        } else if verified && result["status"] == "done" && op != "mc.query" && !op.starts_with("kb.")
            && (!placement || changed.is_some_and(|cells| !cells.is_empty())) {
            // Missing placement evidence is unknown, never evidence of progress.
            *self = Self::default();
        }
        None
    }
}
