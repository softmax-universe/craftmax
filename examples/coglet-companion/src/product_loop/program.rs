//! Native actor program runners (`build_plan`, `clear_area`, `level_area`) and bounded Fabric step execution.
use super::approach::{Cell, call_with_approach_with_prior, cell_key};
use super::*;
use std::collections::BTreeSet;

pub(super) fn deadline_s(op: &str) -> u64 {
    match op {
        "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "mc.collect" | "mc.goto"
        | "mc.place" | "mc.dig" | "mc.craft" | "mc.smelt" | "mc.harvest" => 60,
        _ => 10,
    }
}

pub(crate) fn authorized_body(
    telemetry: &Shared,
    paused: &AtomicBool,
    action_id: &Value,
    intent: Option<&Value>,
) -> Option<Value> {
    let t = telemetry.lock().ok()?;
    let active_ok = !paused.load(Ordering::SeqCst)
        && t.action_authorized(action_id)
        && t.product["active"]["flight"]["superseded"] != true
        && intent.is_none_or(|expected| t.product["active"]["intent"] == *expected);
    active_ok.then(|| t.binding["body"].clone())
}

pub(super) fn receipt_status(receipt: &Value) -> Option<&str> {
    receipt
        .pointer("/result/result/status")
        .or_else(|| receipt.pointer("/result/status"))
        .and_then(Value::as_str)
}

pub(super) fn receipt_result(receipt: &Value) -> Value {
    receipt
        .pointer("/result/result")
        .or_else(|| receipt.pointer("/result"))
        .cloned()
        .unwrap_or(Value::Null)
}

pub(super) fn actor_outcome(status: &str, code: Option<&str>, evidence: Value) -> Value {
    let mut result = json!({"status": status, "evidence": evidence});
    if let Some(code) = code {
        result["code"] = json!(code);
    }
    let mut outcome = json!({"source": "actor", "result": result});
    bound_actor_outcome(&mut outcome);
    outcome
}

fn bound_actor_outcome(outcome: &mut Value) {
    // Preserve the existing outcome budget; samples are optional historical evidence.
    while outcome.to_string().len() >= 1024 {
        // A partial parcel list could hide a removal. Evict it atomically.
        if outcome["result"]["evidence"]["removals"].is_array() {
            outcome["result"]["evidence"]["removals"] = Value::Null;
            continue;
        }
        let Some(changed) = outcome["result"]["evidence"]["changed"].as_array_mut() else {
            outcome["result"]["evidence"]
                .as_object_mut()
                .map(|evidence| evidence.remove("last_note"));
            break;
        };
        // Evict redundant samples first: a later entry whose `to` already appeared.
        if let Some(dup) = duplicate_to_index(changed) {
            changed.remove(dup);
            continue;
        }
        // A character-bounded note can still exceed the byte budget (UTF-8
        // or JSON escaping). Drop optional diagnostics before unique materials.
        let note = outcome["result"]["evidence"]
            .as_object_mut()
            .and_then(|evidence| evidence.remove("last_note"));
        if note.is_some() {
            continue;
        }
        if outcome["result"]["evidence"]["changed"]
            .as_array_mut()
            .is_none_or(|c| c.pop().is_none())
        {
            break;
        }
    }
}

/// Index of the last entry whose `to` block id already occurred earlier.
fn duplicate_to_index(changed: &[Value]) -> Option<usize> {
    (1..changed.len())
        .rev()
        .find(|&i| changed[..i].iter().any(|c| c["to"] == changed[i]["to"]))
}

fn incomplete_done_code(
    op: &str,
    receipt: &Value,
    inner: &Value,
    benign_skips: &[&str],
    prior_placed_cells: &BTreeSet<Cell>,
) -> Option<String> {
    if receipt["truncated"] == true || inner["evidence"]["truncated"] == true {
        return Some("truncated".into());
    }
    // A fill/blueprint overlapping cells this program already placed is a
    // self-overlap; `occupied` on any other cell is a real obstruction.
    let self_overlap = |cell: &Value| {
        matches!(op, "mc.fill_area" | "mc.blueprint")
            && cell["code"].as_str() == Some("occupied")
            && cell_key(&cell["pos"]).is_some_and(|k| prior_placed_cells.contains(&k))
    };
    inner["evidence"]["skipped"].as_array().and_then(|skipped| {
        skipped
            .iter()
            .filter(|cell| !self_overlap(cell))
            .filter_map(|cell| cell["code"].as_str())
            .find(|code| !benign_skips.contains(code))
            .map(str::to_owned)
    })
}

/// A `mc.place` onto a cell this program already placed is benign self-overlap.
fn is_self_overlap_place(
    op: &str,
    args: &Value,
    status: Option<&str>,
    inner: &Value,
    prior_placed_cells: &BTreeSet<Cell>,
) -> bool {
    let occupied = match status {
        Some("rejected") => inner["code"].as_str() == Some("occupied"),
        Some("failed") => {
            inner["code"].as_str() == Some("occupied")
                || (inner["code"].as_str() == Some("interrupted")
                    && inner["note"].as_str() == Some("occupied"))
        }
        _ => false,
    };
    occupied && op == "mc.place" && cell_key(args).is_some_and(|k| prior_placed_cells.contains(&k))
}

fn changed_cells(inner: &Value) -> impl Iterator<Item = Cell> + '_ {
    inner["evidence"]["changed"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| cell_key(&c["pos"]))
}

fn step_failure_evidence(
    completed: usize,
    total: usize,
    idx: usize,
    op: &str,
    cells_changed: u64,
    inner: &Value,
) -> Value {
    let mut out = json!({
        "completed_steps": completed,
        "total_steps": total,
        "failed_step": idx,
        "last_op": op,
        "last_status": inner["status"],
        "last_code": inner["code"],
        "completed_cells": cells_changed
    });
    if let Some(note) = inner["note"].as_str().filter(|s| !s.is_empty()) {
        out["last_note"] = json!(note.chars().take(200).collect::<String>());
    }
    if let Some(c) = inner["evidence"]["completed"].as_u64() {
        out["last_completed"] = json!(c);
    }
    out["changed"] = json!(change_sample(inner));
    out
}

// Only receipt-backed block transitions; never infer built geometry from requested args.
fn change_sample(inner: &Value) -> Vec<Value> {
    select_changed(valid_changes(inner))
}

fn valid_changes(inner: &Value) -> Vec<Value> {
    inner["evidence"]["changed"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["pos"].is_object() && c["to"].as_str().is_some_and(|s| s.len() <= 128))
        .map(|c| json!({"pos":c["pos"],"to":c["to"]}))
        .collect()
}

#[cfg(test)]
mod undo_bounds_tests {
    use super::*;
    #[test]
    fn all_restores_bound_eviction_before_sampling() {
        let changes: Vec<Value> = (0..100).map(|x| json!({"pos":{"x":x,"y":2,"z":0},"from":"minecraft:stone","to":"minecraft:air"})).collect();
        let bounds = restored_bounds(&changes);
        let outcome = actor_outcome(
            "done",
            Some("undo_last"),
            json!({"evict_bounds":bounds,"changed":select_changed(changes)}),
        );
        assert_eq!(
            outcome["result"]["evidence"]["evict_bounds"]["max"]["x"],
            99
        );
        assert!(
            outcome["result"]["evidence"]["changed"]
                .as_array()
                .unwrap()
                .len()
                <= 12
        );
        assert!(outcome.to_string().len() < 1024);
    }
}
fn restored_bounds(changes: &[Value]) -> Value {
    let mut lo = [i64::MAX; 3];
    let mut hi = [i64::MIN; 3];
    let mut any = false;
    for change in changes {
        let p = &change["pos"];
        let (Some(x), Some(y), Some(z)) = (p["x"].as_i64(), p["y"].as_i64(), p["z"].as_i64())
        else {
            continue;
        };
        any = true;
        for (i, n) in [x, y, z].into_iter().enumerate() {
            lo[i] = lo[i].min(n);
            hi[i] = hi[i].max(n);
        }
    }
    if !any {
        return Value::Null;
    }
    json!({"min":{"x":lo[0],"y":lo[1],"z":lo[2]},"max":{"x":hi[0],"y":hi[1],"z":hi[2]}})
}
const MAX_CHANGED: usize = 12;

/// Keep one representative per distinct `to` block id first, then fill to 12 in order.
fn select_changed(entries: Vec<Value>) -> Vec<Value> {
    let mut keep = vec![false; entries.len()];
    let mut seen: Vec<&Value> = Vec::new();
    let mut kept = 0;
    for (i, e) in entries.iter().enumerate() {
        if kept < MAX_CHANGED && !seen.contains(&&e["to"]) {
            seen.push(&e["to"]);
            keep[i] = true;
            kept += 1;
        }
    }
    for flag in keep.iter_mut().filter(|f| !**f) {
        if kept >= MAX_CHANGED {
            break;
        }
        *flag = true;
        kept += 1;
    }
    entries
        .into_iter()
        .zip(keep)
        .filter_map(|(e, k)| k.then_some(e))
        .collect()
}

/// Fold a completed step's receipt-backed changes into the program-wide sample.
fn merge_changed(changed: &mut Vec<Value>, inner: &Value) {
    let mut all = std::mem::take(changed);
    all.extend(valid_changes(inner));
    *changed = select_changed(all);
}

pub(super) async fn dispatch_checked_step(
    op: &str,
    args: &Value,
    idx: usize,
    completed: usize,
    total_steps: usize,
    cells_changed: u64,
    benign_skips: &[&str],
    prior_placed_cells: &BTreeSet<Cell>,
    action: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: &Fabric,
) -> std::result::Result<(Value, u64), Value> {
    let mut attempt = 0u8;
    let mut cells_changed = cells_changed;
    let receipt = loop {
        let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
            return Err(actor_outcome(
                "cancelled",
                Some("stopped"),
                json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
            ));
        };
        let (result, confirmed_cells) = call_with_approach_with_prior(
            fabric,
            op,
            &body,
            args,
            &action["id"],
            telemetry,
            paused,
            prior_placed_cells,
        )
        .await;
        cells_changed = cells_changed.saturating_add(confirmed_cells);

        let receipt = match result {
            Ok(v) => v,
            Err(ref err) if super::is_superseded_dispatch(err) => {
                return Err(actor_outcome(
                    "cancelled",
                    Some("superseded"),
                    json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
                ));
            }
            Err(_) => {
                return Err(actor_outcome(
                    "uncertain",
                    None,
                    json!({"completed_steps": completed, "total_steps": total_steps, "failed_step": idx, "last_op": op, "completed_cells": cells_changed}),
                ));
            }
        };
        let inner = receipt_result(&receipt);
        if receipt_status(&receipt) == Some("rejected")
            && inner["code"].as_str() == Some("rate_limited")
            && attempt < 4
        {
            attempt += 1;
            let retry_ms = inner["evidence"]["retry_after_ms"]
                .as_u64()
                .unwrap_or(50)
                .clamp(10, 2000);
            tokio::time::sleep(std::time::Duration::from_millis(retry_ms)).await;
            continue;
        }
        break receipt;
    };
    let inner = receipt_result(&receipt);
    let next_cells = cells_changed;
    if is_self_overlap_place(
        op,
        args,
        receipt_status(&receipt),
        &inner,
        prior_placed_cells,
    ) {
        return Ok((inner, cells_changed));
    }

    match receipt_status(&receipt) {
        Some("done") => {
            // Replacing fills skip cells the adapter refuses to touch; that is expected.
            let replacing = op == "mc.fill_area"
                && matches!(args["mode"].as_str(), Some("replace_natural" | "overwrite"));
            let replacing_skips: Vec<&str> = benign_skips
                .iter()
                .copied()
                .chain(["protected", "occupied"].into_iter().filter(|_| replacing))
                .collect();
            if let Some(skip_code) =
                incomplete_done_code(op, &receipt, &inner, &replacing_skips, prior_placed_cells)
            {
                return Err(actor_outcome(
                    "needs_help",
                    Some(&skip_code),
                    step_failure_evidence(completed, total_steps, idx, op, next_cells, &inner),
                ));
            }
            Ok((inner, next_cells))
        }
        Some(
            s @ ("rejected" | "cancelled" | "failed" | "stuck" | "timed_out" | "error" | "timeout"
            | "needs_help"),
        ) => Err(actor_outcome(
            s,
            inner["code"].as_str(),
            step_failure_evidence(completed, total_steps, idx, op, next_cells, &inner),
        )),
        _ => Err(actor_outcome(
            "uncertain",
            None,
            json!({"completed_steps": completed, "total_steps": total_steps, "failed_step": idx, "last_op": op, "completed_cells": next_cells}),
        )),
    }
}

async fn run_steps(
    steps: Vec<(String, Value)>,
    plan_ends: &[usize],
    done_code: &str,
    action: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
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
    let mut cells_changed = 0u64;
    let mut removals = Some(Vec::new());
    let mut removed_cells = 0u64;
    let mut changed = Vec::new();
    let mut prior_placed_cells = BTreeSet::new();
    for (idx, (op, args)) in steps.into_iter().enumerate() {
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
                    (ev["completed_cells"].as_u64().unwrap_or(cells_changed), ev["last_completed"].as_u64())
                }
            };
            let delta = total_cells.saturating_sub(cells_changed);
            let count = if delta > 0 {
                Some(delta)
            } else if op == "mc.dig" && result.is_ok() {
                // A single successful dig may have no area counters.
                reported.or(Some(1))
            } else if op == "mc.dig" && result.as_ref().is_err_and(|out| {
                out["result"]["status"] == "rejected"
                    && matches!(out["result"]["code"].as_str(), Some("target_changed" | "occupied" | "already_air"))
            }) {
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
                completed += 1;
            }
            Err(mut outcome) => {
                if matches!(op.as_str(), "mc.place" | "mc.fill_area" | "mc.blueprint") {
                    merge_changed(&mut changed, &outcome["result"]);
                }
                outcome["result"]["evidence"]["removals"] = json!(removals);
                outcome["result"]["evidence"]["removed_cells"] = json!(removed_cells);
                outcome["result"]["evidence"]["changed"] = json!(changed);
                bound_actor_outcome(&mut outcome);
                return outcome;
            }
        }
    }
    actor_outcome(
        "done",
        Some(done_code),
        json!({"completed_steps": completed, "total_steps": total, "completed_cells": cells_changed, "removed_cells": removed_cells, "removals": removals, "changed": changed}),
    )
}

const MAX_PARCEL_CELLS: i64 = 96;
const MAX_AREA_PARCELS: usize = 100_000;
const MAX_BUILD_PARCELS: usize = 25_000;

pub(super) fn max_clear_parcel_cells() -> i64 {
    std::env::var("CRAFTMAX_AREA_MAX_CELLS")
        .ok()
        .and_then(|v| v.trim().parse::<i64>().ok())
        .map(|n| n.clamp(1, 2000))
        .unwrap_or(MAX_PARCEL_CELLS)
}

pub(super) fn max_fill_parcel_cells() -> i64 {
    max_clear_parcel_cells().min(MAX_PARCEL_CELLS)
}

fn best_parcel_dims(span_x: i64, span_z: i64, max_cells: i64) -> (i64, i64) {
    let (mut chunk_x, mut chunk_z, mut best_parcels) = (1, 1, i64::MAX);
    for cx in 1..=span_x.min(max_cells) {
        let cz = (max_cells / cx).min(span_z).max(1);
        let parcels_per_layer = ((span_x + cx - 1) / cx) * ((span_z + cz - 1) / cz);
        if parcels_per_layer <= best_parcels {
            best_parcels = parcels_per_layer;
            chunk_x = cx;
            chunk_z = cz;
        }
    }
    (chunk_x, chunk_z)
}

fn push_solid_fill_box(
    parcels: &mut Vec<(String, Value)>,
    min_x: i64,
    max_x: i64,
    min_y: i64,
    max_y: i64,
    min_z: i64,
    max_z: i64,
    block: &str,
    mode: Option<&Value>,
    cap: usize,
) -> std::result::Result<(), &'static str> {
    if min_x > max_x || min_y > max_y || min_z > max_z {
        return Ok(());
    }
    let (chunk_x, chunk_z) = best_parcel_dims(
        max_x - min_x + 1,
        max_z - min_z + 1,
        max_fill_parcel_cells(),
    );
    for y in min_y..=max_y {
        let mut cx = min_x;
        while cx <= max_x {
            let ex = (cx + chunk_x - 1).min(max_x);
            let mut cz = min_z;
            while cz <= max_z {
                let ez = (cz + chunk_z - 1).min(max_z);
                parcels.push((
                    "mc.fill_area".to_string(),
                    json!({"x": cx, "y": y, "z": cz, "x2": ex, "y2": y, "z2": ez, "block": block}),
                ));
                if let Some(mode) = mode {
                    parcels.last_mut().unwrap().1["mode"] = mode.clone();
                }
                if parcels.len() > cap {
                    return Err("too_many_parcels");
                }
                cz = ez + 1;
            }
            cx = ex + 1;
        }
    }
    Ok(())
}

pub(super) fn slice_fill_area_parcels(
    params: &Value,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    let coord = |k: &str| params[k].as_i64().ok_or("missing_coord");
    let (x1, x2) = (coord("x")?, coord("x2")?);
    let (y1, y2) = (coord("y")?, coord("y2")?);
    let (z1, z2) = (coord("z")?, coord("z2")?);
    let min_x = x1.min(x2);
    let max_x = x1.max(x2);
    let min_y = y1.min(y2);
    let max_y = y1.max(y2);
    let min_z = z1.min(z2);
    let max_z = z1.max(z2);
    if min_x < -30_000_000
        || max_x > 30_000_000
        || min_z < -30_000_000
        || max_z > 30_000_000
        || min_y < -2048
        || max_y > 2047
    {
        return Err("invalid_region");
    }
    let Some(block) = params["block"].as_str().filter(|s| !s.is_empty()) else {
        return Err("invalid_block");
    };
    let mode = params.get("mode").filter(|m| !m.is_null());
    let hollow = match params.get("hollow") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err("invalid_hollow"),
    };
    let span_x = max_x - min_x + 1;
    let span_y = max_y - min_y + 1;
    let span_z = max_z - min_z + 1;
    let volume = span_x
        .checked_mul(span_y)
        .and_then(|v| v.checked_mul(span_z))
        .ok_or("invalid_region")?;
    if volume <= 0 || volume > 262_144 {
        return Err("invalid_region");
    }
    if volume <= max_fill_parcel_cells() {
        return Ok(vec![("mc.fill_area".to_string(), params.clone())]);
    }
    let mut parcels = Vec::new();
    if !hollow {
        push_solid_fill_box(
            &mut parcels,
            min_x,
            max_x,
            min_y,
            max_y,
            min_z,
            max_z,
            block,
            mode,
            MAX_BUILD_PARCELS,
        )?;
        return Ok(parcels);
    }
    // Disjoint bottom-up outer shell so survival support holds and no cell repeats as "occupied".
    push_solid_fill_box(
        &mut parcels,
        min_x,
        max_x,
        min_y,
        min_y,
        min_z,
        max_z,
        block,
        mode,
        MAX_BUILD_PARCELS,
    )?;
    if max_y > min_y + 1 {
        for y in (min_y + 1)..=(max_y - 1) {
            push_solid_fill_box(
                &mut parcels,
                min_x,
                min_x,
                y,
                y,
                min_z,
                max_z,
                block,
                mode,
                MAX_BUILD_PARCELS,
            )?;
            if max_x > min_x {
                push_solid_fill_box(
                    &mut parcels,
                    max_x,
                    max_x,
                    y,
                    y,
                    min_z,
                    max_z,
                    block,
                    mode,
                    MAX_BUILD_PARCELS,
                )?;
            }
            if max_x > min_x + 1 {
                let mid_x0 = min_x + 1;
                let mid_x1 = max_x - 1;
                push_solid_fill_box(
                    &mut parcels,
                    mid_x0,
                    mid_x1,
                    y,
                    y,
                    min_z,
                    min_z,
                    block,
                    mode,
                    MAX_BUILD_PARCELS,
                )?;
                if max_z > min_z {
                    push_solid_fill_box(
                        &mut parcels,
                        mid_x0,
                        mid_x1,
                        y,
                        y,
                        max_z,
                        max_z,
                        block,
                        mode,
                        MAX_BUILD_PARCELS,
                    )?;
                }
            }
        }
    }
    if max_y > min_y {
        push_solid_fill_box(
            &mut parcels,
            min_x,
            max_x,
            max_y,
            max_y,
            min_z,
            max_z,
            block,
            mode,
            MAX_BUILD_PARCELS,
        )?;
    }
    Ok(parcels)
}

pub(super) fn slice_clear_area_parcels(
    params: &Value,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    slice_clear_area_parcels_with_cap(params, max_clear_parcel_cells())
}

fn slice_clear_area_parcels_with_cap(
    params: &Value,
    parcel_cap: i64,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    let coord = |k: &str| params[k].as_i64().ok_or("missing_coord");
    let (x1, x2) = (coord("x")?, coord("x2")?);
    let (y1, y2) = (coord("y")?, coord("y2")?);
    let (z1, z2) = (coord("z")?, coord("z2")?);
    let floor_y = coord("floor_y")?;
    let min_x = x1.min(x2);
    let max_x = x1.max(x2);
    let min_y = y1.min(y2).max(floor_y.saturating_add(1));
    let max_y = y1.max(y2);
    let min_z = z1.min(z2);
    let max_z = z1.max(z2);
    if min_x < -30_000_000
        || max_x > 30_000_000
        || min_z < -30_000_000
        || max_z > 30_000_000
        || y1.min(y2) < -2048
        || max_y > 2047
        || floor_y < -2048
        || floor_y > 2047
    {
        return Err("invalid_region");
    }
    let blocks = params.get("blocks").cloned();
    if blocks
        .as_ref()
        .is_some_and(|v| !v.is_null() && !v.is_array())
    {
        return Err("invalid_blocks");
    }
    if min_y > max_y {
        return Ok(vec![]);
    }
    let span_x = max_x - min_x + 1;
    let span_y = max_y - min_y + 1;
    let span_z = max_z - min_z + 1;
    if span_x <= 0
        || span_y <= 0
        || span_z <= 0
        || span_x.saturating_mul(span_y).saturating_mul(span_z) > 262_144
    {
        return Err("invalid_region");
    }
    let mut parcels = Vec::new();
    let push_parcel = |parcels: &mut Vec<(String, Value)>,
                       x1: i64,
                       y1: i64,
                       z1: i64,
                       x2: i64,
                       y2: i64,
                       z2: i64|
     -> std::result::Result<(), &'static str> {
        let mut args =
            json!({"x": x1, "y": y1, "z": z1, "x2": x2, "y2": y2, "z2": z2, "floor_y": floor_y, "include_crafted": true});
        if let Some(filter) = blocks.as_ref().filter(|v| v.is_array()) {
            args["blocks"] = filter.clone();
        }
        parcels.push(("mc.clear_area".to_string(), args));
        if parcels.len() > MAX_AREA_PARCELS {
            return Err("too_many_parcels");
        }
        Ok(())
    };
    if span_y <= 1 || (span_y == 2 && parcel_cap <= MAX_PARCEL_CELLS) {
        let (chunk_x, chunk_z) = best_parcel_dims(span_x, span_z, parcel_cap);
        for y in (min_y..=max_y).rev() {
            let mut cx = min_x;
            while cx <= max_x {
                let ex = (cx + chunk_x - 1).min(max_x);
                let mut cz = min_z;
                while cz <= max_z {
                    let ez = (cz + chunk_z - 1).min(max_z);
                    push_parcel(&mut parcels, cx, y, cz, ex, y, ez)?;
                    cz = ez + 1;
                }
                cx = ex + 1;
            }
        }
    } else {
        // Multi-layer clears traverse localized serpentine column stacks top-to-bottom
        // so trees and hills finish locally instead of level-by-level.
        let tile_max = if parcel_cap > MAX_PARCEL_CELLS { 8 } else { 12 };
        let (tile_x, tile_z) =
            best_parcel_dims(span_x.min(tile_max), span_z.min(tile_max), parcel_cap);
        let mut row = 0usize;
        let mut cx = min_x;
        while cx <= max_x {
            let ex = (cx + tile_x - 1).min(max_x);
            let mut z_tiles = Vec::new();
            let mut cz = min_z;
            while cz <= max_z {
                let ez = (cz + tile_z - 1).min(max_z);
                z_tiles.push((cz, ez));
                cz = ez + 1;
            }
            if row % 2 == 1 {
                z_tiles.reverse();
            }
            row += 1;
            for (cz, ez) in z_tiles {
                let slice_h = (parcel_cap / ((ex - cx + 1) * (ez - cz + 1)))
                    .clamp(1, if parcel_cap > MAX_PARCEL_CELLS { 32 } else { 6 });
                let mut top_y = max_y;
                while top_y >= min_y {
                    let bot_y = top_y.saturating_sub(slice_h - 1).max(min_y);
                    push_parcel(&mut parcels, cx, bot_y, cz, ex, top_y, ez)?;
                    top_y = bot_y - 1;
                }
            }
            cx = ex + 1;
        }
    }
    Ok(parcels)
}

pub(crate) async fn run(
    program_name: &str,
    action: &Value,
    program: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    match program_name {
        "undo_last" => {
            let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
                return actor_outcome("cancelled", Some("stopped"), json!({}));
            };
            let latest = telemetry.lock().ok().and_then(|t| {
                t.undo
                    .latest_restorable(&crate::creative_undo::scope(&t, &body))
            });
            let Some((job, task)) = latest else {
                return actor_outcome("rejected", Some("no_undo_history"), json!({}));
            };
            let Some(fabric) = fabric else {
                return actor_outcome("uncertain", None, json!({}));
            };
            match crate::creative_restore::run(
                fabric,
                telemetry,
                &job,
                &task,
                None,
                crate::creative_restore::Auth::Product {
                    action_id: action["id"].clone(),
                    paused,
                    body,
                    events: None,
                },
            )
            .await
            {
                Ok(restored) => {
                    let changes = restored["changed"].as_array().cloned().unwrap_or_default();
                    let evict_bounds = restored_bounds(&changes);
                    actor_outcome(
                        if restored["complete"] == true {
                            "done"
                        } else {
                            "needs_help"
                        },
                        Some("undo_last"),
                        json!({"restored":changes.len(),"evict_bounds":evict_bounds,
                            "changed":select_changed(changes),"skipped":restored["skipped"]}),
                    )
                }
                Err(_) => actor_outcome("cancelled", Some("stopped"), json!({})),
            }
        }
        name if name == "build_plan" || name.starts_with("learned_") => {
            let Some(raw_steps) = program["params"]["steps"]
                .as_array()
                .filter(|s| !s.is_empty())
            else {
                return actor_outcome(
                    "rejected",
                    Some("invalid_steps"),
                    json!({"completed_steps": 0}),
                );
            };
            let mut steps = Vec::with_capacity(raw_steps.len());
            // steps.len() after each original plan step: parcel slicing expands
            // one plan step into several dispatched steps.
            let mut plan_ends: Vec<usize> = Vec::with_capacity(raw_steps.len());
            for step in raw_steps {
                let (Some(op), Some(args)) = (
                    step["op"].as_str().filter(|op| op.starts_with("mc.")),
                    step.get("args").filter(|a| a.is_object()),
                ) else {
                    return actor_outcome(
                        "rejected",
                        Some("invalid_steps"),
                        json!({"completed_steps": 0}),
                    );
                };
                let start = steps.len();
                match op {
                    "mc.clear_area" | "mc.fill_area" => {
                        let parcels = if op == "mc.clear_area" {
                            slice_clear_area_parcels(args)
                        } else {
                            slice_fill_area_parcels(args)
                        };
                        match parcels {
                            Ok(parcels) => steps.extend(parcels),
                            Err(code) => {
                                return actor_outcome(
                                    "rejected",
                                    Some(code),
                                    json!({"completed_steps": 0}),
                                );
                            }
                        }
                    }
                    _ => steps.push((op.to_string(), args.clone())),
                }
                // Every parcel and approach retry belongs to its original plan step.
                if let Some(part) = step["part_id"].as_str() {
                    for (_, args) in &mut steps[start..] {
                        args["_undo_part"] = json!(part);
                    }
                }
                if steps.len() > MAX_BUILD_PARCELS {
                    return actor_outcome(
                        "rejected",
                        Some("too_many_parcels"),
                        json!({"completed_steps": 0}),
                    );
                }
                plan_ends.push(steps.len());
            }
            if steps.is_empty() {
                return actor_outcome(
                    "done",
                    Some("build_plan_completed"),
                    json!({"completed_steps": 0, "total_steps": 0, "completed_cells": 0}),
                );
            }
            let mut outcome = run_steps(
                steps,
                &plan_ends,
                "build_plan_completed",
                action,
                telemetry,
                paused,
                fabric,
            )
            .await;
            // `completed_steps` counts dispatched parcels; receipt validation
            // indexes the original plan steps, so report that count too.
            if let Some(done) = outcome["result"]["evidence"]["completed_steps"].as_u64() {
                let plan_done = plan_ends.iter().take_while(|end| **end as u64 <= done).count();
                outcome["result"]["evidence"]["completed_plan_steps"] = json!(plan_done);
            }
            bound_actor_outcome(&mut outcome);
            outcome
        }
        "clear_area" => match slice_clear_area_parcels(&program["params"]) {
            Ok(steps) if steps.is_empty() => actor_outcome(
                "done",
                Some("area_cleared"),
                json!({"completed_steps": 0, "total_steps": 0, "completed_cells": 0}),
            ),
            Ok(steps) => run_steps(steps, &[], "area_cleared", action, telemetry, paused, fabric).await,
            Err(code) => actor_outcome("rejected", Some(code), json!({"completed_steps": 0})),
        },
        "level_area" => {
            super::level::run(&program["params"], action, telemetry, paused, fabric).await
        }
        _ => actor_outcome(
            "rejected",
            Some("unsupported_program"),
            json!({"program": program_name}),
        ),
    }
}

#[cfg(test)]
#[path = "program_tests.rs"]
mod tests;
