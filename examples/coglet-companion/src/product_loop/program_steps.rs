//! Dispatch and removal evidence for expanded Actor plan steps.
use super::*;
use std::collections::BTreeSet;

/// Optional, non-retained presentation only. No guest event or execution authority.
pub(crate) struct ProgressSink<'a> {
    pub events: &'a tokio::sync::broadcast::Sender<Value>,
    pub rcon: Option<&'a crate::rcon::RconHud>,
}
impl ProgressSink<'_> {
    fn publish(
        &self,
        telemetry: &Shared,
        paused: &AtomicBool,
        action: &Value,
        done: usize,
        total: usize,
        cells: u64,
    ) {
        // Hold the authority snapshot through the synchronous, nonblocking sinks:
        // Stop, rebinding and replacement cannot interleave stale HUD publication.
        let Ok(t) = telemetry.lock() else {
            return;
        };
        let Some(body) = authorized_body_locked(&t, paused, &action["id"], None) else {
            return;
        };
        let mission = t.product["active"]["correlation"].clone();
        let _ = self.events.send(json!({"type":"build-plan","data":{
            "source":"actor", "body":body, "action_id":action["id"],
            "args":{"mission":mission,"progress":{"phase":"building","done":done,
                "total":total,"unit":"parcels","completed_cells":cells}}
        }}));
        if let (Some(rcon), Some(body), Some(mission)) =
            (self.rcon, body.as_str(), mission.as_str())
        {
            rcon.plan_progress(body, mission, done, total);
        }
    }
}

pub(super) async fn run_steps(
    steps: Vec<(String, Value)>,
    plan_ends: &[usize],
    done_code: &str,
    action: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
    progress: Option<&ProgressSink<'_>>,
) -> Value {
    let total = steps.len();
    let Some(fabric) = fabric else {
        return actor_outcome(
            "uncertain",
            None,
            json!({"completed_steps": 0, "total_steps": total}),
        );
    };
    let mut completed = 0usize;
    let mut prefix = 0usize;
    let mut cells_changed = 0u64;
    let mut removals = Some(Vec::new());
    let mut removed_cells = 0u64;
    let mut changed = Vec::new();
    let mut prior_placed_cells = BTreeSet::new();
    let mut fill_skipped = false;
    let mut skipped = SkippedWork::default();
    for (idx, (op, args)) in steps.into_iter().enumerate() {
        if let Some(sink) = progress {
            sink.publish(telemetry, paused, action, completed, total, cells_changed);
        }
        let result = dispatch_checked_step(
            &op,
            &args,
            idx,
            completed,
            total,
            cells_changed,
            &["already_air", "already_placed", "filtered"],
            &prior_placed_cells,
            action,
            telemetry,
            paused,
            fabric,
        )
        .await;
        if matches!(op.as_str(), "mc.clear_area" | "mc.dig") {
            let (total_cells, reported) = match &result {
                Ok((inner, n)) => (*n, inner["evidence"]["completed"].as_u64()),
                Err(out) => {
                    let ev = &out["result"]["evidence"];
                    (
                        ev["completed_cells"].as_u64().unwrap_or(cells_changed),
                        ev["last_completed"].as_u64(),
                    )
                }
            };
            let delta = total_cells.saturating_sub(cells_changed);
            let count = if delta > 0 {
                Some(delta)
            } else if result
                .as_ref()
                .is_ok_and(|(inner, _)| inner["evidence"]["skipped_step"].is_string())
            {
                reported.or(Some(0))
            } else if op == "mc.dig" && result.is_ok() {
                // A single successful dig may have no area counters.
                reported.or(Some(1))
            } else if op == "mc.dig"
                && result.as_ref().is_err_and(|out| {
                    out["result"]["status"] == "rejected"
                        && matches!(
                            out["result"]["code"].as_str(),
                            Some("target_changed" | "occupied" | "already_air")
                        )
                })
            {
                Some(0)
            } else {
                reported
            };
            removed_cells = removed_cells.saturating_add(count.unwrap_or(0));
            if let Some(entries) = &mut removals {
                let step = plan_ends.partition_point(|end| *end <= idx);
                entries.push(json!({"step":step,"op":op,"args":args,"removed_cells":count}));
                // Bound accumulation even for plans with thousands of parcels.
                if entries.len() > 12 {
                    removals = None;
                }
            }
        }
        match result {
            Ok((inner, next_cells)) => {
                if op == "mc.fill_area" {
                    fill_skipped |= inner["evidence"]["skipped"].as_array().is_some_and(|rows| {
                        rows.iter().any(|row| {
                            matches!(row["code"].as_str(), Some("protected" | "occupied"))
                        })
                    });
                }
                match op.as_str() {
                    "mc.place" | "mc.fill_area" | "mc.blueprint" => {
                        prior_placed_cells.extend(changed_cells(&inner));
                    }
                    "mc.clear_area" | "mc.dig" => {
                        for cell in changed_cells(&inner) {
                            prior_placed_cells.remove(&cell);
                        }
                    }
                    _ => {}
                }
                if matches!(op.as_str(), "mc.place" | "mc.fill_area" | "mc.blueprint") {
                    merge_changed(&mut changed, &inner);
                }
                cells_changed = next_cells;
                if !skipped.observe(&inner, &op, &args) {
                    completed += 1;
                    if prefix == idx {
                        prefix += 1;
                    }
                }
            }
            Err(mut outcome) => {
                if matches!(op.as_str(), "mc.place" | "mc.fill_area" | "mc.blueprint") {
                    merge_changed(&mut changed, &outcome["result"]);
                }
                outcome["result"]["evidence"]["removals"] = json!(removals);
                outcome["result"]["evidence"]["removed_cells"] = json!(removed_cells);
                outcome["result"]["evidence"]["changed"] = json!(changed);
                outcome["result"]["evidence"]["fill_skipped"] = json!(fill_skipped);
                if !plan_ends.is_empty() {
                    outcome["result"]["evidence"]["completed_plan_steps"] =
                        json!(plan_ends.partition_point(|end| *end <= prefix));
                }
                bound_actor_outcome(&mut outcome);
                return skipped.finish(outcome);
            }
        }
    }
    if let Some(sink) = progress {
        sink.publish(telemetry, paused, action, completed, total, cells_changed);
    }
    skipped.finish(actor_outcome(
        "done",
        Some(done_code),
        json!({"completed_steps": completed, "total_steps": total, "completed_cells": cells_changed, "removed_cells": removed_cells, "removals": removals, "changed": changed, "fill_skipped": fill_skipped, "completed_plan_steps": plan_ends.partition_point(|end| *end <= prefix)}),
    ))
}
