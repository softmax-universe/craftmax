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
    pub(crate) fn receipt(
        &mut self,
        op: &str,
        args: &str,
        receipt: &Value,
        verified: bool,
        superseded: bool,
    ) -> Option<Value> {
        if superseded {
            return None;
        }
        let result = &receipt["result"];
        let placement = matches!(op, "mc.place" | "mc.fill_area");
        let changed = result["evidence"]["changed"].as_array();
        if placement && changed.is_some_and(Vec::is_empty) {
            let canonical: Value = serde_json::from_str(args).unwrap_or(Value::Null);
            let key = format!("{op}:{canonical}");
            // A turn has at most 32 actions per round; keep checkpoint size bounded.
            if !self.noops.contains_key(&key) && self.noops.len() >= 8 {
                self.noops.clear();
            }
            let repeats = self.noops.entry(key).or_default();
            *repeats += 1;
            if *repeats >= 2 {
                return Some(
                    json!({"source":"local.validation","code":"noop_placement","reason":NOOP,"op":op}),
                );
            }
        } else if verified
            && result["status"] == "done"
            && !crate::is_readonly_lookup(op)
            && has_positive_progress(placement, &result["evidence"])
        {
            // Missing placement evidence is unknown, never evidence of progress.
            *self = Self::default();
        }
        None
    }
}

fn has_positive_progress(placement: bool, evidence: &Value) -> bool {
    let changed = evidence["changed"].as_array();
    if placement {
        return changed.is_some_and(|cells| !cells.is_empty());
    }
    if changed.is_some_and(|cells| !cells.is_empty()) {
        return true;
    }
    let cell_counts: Vec<u64> = ["completed_cells", "completed", "removed_cells"]
        .into_iter()
        .filter_map(|key| evidence[key].as_u64())
        .collect();
    if !cell_counts.is_empty() {
        return cell_counts.into_iter().any(|n| n > 0);
    }
    if changed.is_some_and(Vec::is_empty) {
        return false;
    }
    if let Some(steps) = evidence["completed_steps"].as_u64() {
        return steps > 0;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_clear_cannot_erase_budget_and_checkpoint_retains_repeats() {
        let mut p = Progress {
            rounds: 7,
            ..Progress::default()
        };
        let noop = json!({"result":{"status":"done","evidence":{"changed":[]}}});
        assert!(p.receipt("mc.place", "{}", &noop, true, false).is_none());
        p.receipt(
            "actor.assign_program",
            "{}",
            &json!({"result":{"status":"done","evidence":{"changed":[],"completed":0}}}),
            true,
            false,
        );
        assert_eq!(p.rounds, 7);
        let mut restored: Progress =
            serde_json::from_str(&serde_json::to_string(&p).unwrap()).unwrap();
        assert!(
            restored
                .receipt("mc.place", "{}", &noop, true, false)
                .is_some()
        );
        restored.receipt(
            "actor.assign_program",
            "{}",
            &json!({"result":{"status":"done","evidence":{"completed_cells":1}}}),
            true,
            false,
        );
        assert_eq!(restored.rounds, 0);
    }

    #[test]
    fn placement_only_build_plan_with_zero_removed_cells_resets_budget() {
        let mut p = Progress {
            rounds: 7,
            ..Progress::default()
        };
        let build_plan_done = json!({
            "result": {
                "status": "done",
                "code": "build_plan_completed",
                "evidence": {
                    "changed": [{"pos": {"x": -51, "y": 91, "z": -4}, "to": "minecraft:glass"}],
                    "completed_cells": 72,
                    "completed_steps": 12,
                    "removed_cells": 0
                }
            }
        });
        assert!(
            p.receipt("actor.assign_program", "{}", &build_plan_done, true, false)
                .is_none()
        );
        assert_eq!(p.rounds, 0);

        let mut p2 = Progress {
            rounds: 7,
            ..Progress::default()
        };
        let empty_build_plan = json!({
            "result": {
                "status": "done",
                "code": "build_plan_completed",
                "evidence": {
                    "changed": [],
                    "completed_cells": 0,
                    "completed_steps": 1,
                    "removed_cells": 0
                }
            }
        });
        assert!(
            p2.receipt("actor.assign_program", "{}", &empty_build_plan, true, false)
                .is_none()
        );
        assert_eq!(p2.rounds, 7);

        let mut p3 = Progress {
            rounds: 7,
            ..Progress::default()
        };
        let clear_only_build_plan = json!({
            "result": {
                "status": "done",
                "code": "build_plan_completed",
                "evidence": {
                    "changed": [],
                    "completed_cells": 50,
                    "completed_steps": 2,
                    "removed_cells": 50
                }
            }
        });
        assert!(
            p3.receipt(
                "actor.assign_program",
                "{}",
                &clear_only_build_plan,
                true,
                false
            )
            .is_none()
        );
        assert_eq!(p3.rounds, 0);
    }
}
