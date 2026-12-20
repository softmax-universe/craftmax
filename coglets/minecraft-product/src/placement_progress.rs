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
            && changed.map_or(!placement, |cells| !cells.is_empty())
            && !["completed_cells", "completed", "completed_steps", "removed_cells"].iter().any(|key| result["evidence"][key].as_u64() == Some(0)) {
            // Missing placement evidence is unknown, never evidence of progress.
            *self = Self::default();
        }
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_clear_cannot_erase_budget_and_checkpoint_retains_repeats() {
        let mut p = Progress { rounds: 7, ..Progress::default() };
        let noop = json!({"result":{"status":"done","evidence":{"changed":[]}}});
        assert!(p.receipt("mc.place", "{}", &noop, true, false).is_none());
        p.receipt("actor.assign_program", "{}", &json!({"result":{"status":"done","evidence":{"changed":[],"completed":0}}}), true, false);
        assert_eq!(p.rounds, 7);
        let mut restored: Progress = serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
        assert!(restored.receipt("mc.place", "{}", &noop, true, false).is_some());
        restored.receipt("actor.assign_program", "{}", &json!({"result":{"status":"done","evidence":{"completed_cells":1}}}), true, false);
        assert_eq!(restored.rounds, 0);
    }
}
