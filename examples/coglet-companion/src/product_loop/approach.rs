//! Bounded creative-sandbox approach retry for out-of-reach and self-overlap rejections.
use super::program::{authorized_body, deadline_s, receipt_result, receipt_status};
use super::*;
use std::collections::BTreeSet;
mod progress;
use progress::Progress as ConfirmedProgress;

/// A reach refusal that is safe to recover from by approaching and re-issuing `op`.
/// Zero-change refusals are always safe. `mc.fill_area` / `mc.clear_area` are idempotent
/// over their own bounds (finished cells are skipped as `already_air` or, for fills,
/// self-placed `occupied`), so a receipt-backed `failed/interrupted:out_of_reach` that
/// made partial progress may be re-issued too. Truncated or non-reach failures never are.
pub(super) fn is_recoverable_reach_refusal(op: &str, receipt: &Value) -> bool {
    is_zero_change_reach_refusal_for(op, receipt) || is_partial_area_reach_interruption(op, receipt)
}

fn reach_code(s: Option<&str>) -> bool {
    matches!(s, Some("out_of_reach" | "too_far"))
}

fn is_partial_area_reach_interruption(op: &str, receipt: &Value) -> bool {
    if !matches!(op, "mc.fill_area" | "mc.clear_area") || receipt["truncated"] == true {
        return false;
    }
    let inner = receipt_result(receipt);
    let evidence = &inner["evidence"];
    inner["status"].as_str() == Some("failed")
        && inner["code"].as_str() == Some("interrupted")
        && reach_code(inner["note"].as_str())
        && evidence["truncated"] != true
        && evidence["completed"].as_u64().is_some_and(|c| c > 0)
        && (op != "mc.clear_area"
            || (evidence["changed"].is_array() && evidence["completed"].is_u64()))
        && evidence.get("skipped").is_none_or(|skipped| {
            skipped.as_array().is_some_and(|a| {
                a.iter().all(|cell| {
                    matches!(
                        cell["code"].as_str(),
                        Some("already_air" | "already_placed" | "filtered")
                    )
                })
            })
        })
}

fn is_zero_change_reach_refusal(receipt: &Value) -> bool {
    is_zero_change_reach_refusal_for("", receipt)
}

fn is_zero_change_reach_refusal_for(op: &str, receipt: &Value) -> bool {
    if receipt["truncated"] == true {
        return false;
    }
    let inner = receipt_result(receipt);
    let status = inner["status"].as_str();
    let code = inner["code"].as_str();
    let note = inner["note"].as_str();
    let evidence = &inner["evidence"];
    if evidence["truncated"] == true {
        return false;
    }
    let no_changes = evidence
        .get("changed")
        .is_none_or(|c| c.as_array().is_some_and(|a| a.is_empty()));
    let no_completed = evidence
        .get("completed")
        .is_none_or(|c| c.as_u64() == Some(0));
    let no_skips = evidence.get("skipped").is_none_or(|s| {
        s.as_array().is_some_and(|a| {
            a.iter().all(|cell| {
                matches!(
                    cell["code"].as_str(),
                    Some("already_air" | "already_placed" | "filtered")
                )
            })
        })
    });
    if status == Some("rejected") && reach_code(code) {
        return no_changes && no_completed && no_skips;
    }
    let zero_failed = if matches!(op, "mc.place" | "mc.dig") {
        no_changes && no_completed
    } else {
        evidence["changed"].as_array().is_some_and(|a| a.is_empty())
            && evidence["completed"].as_u64() == Some(0)
    };
    status == Some("failed")
        && (reach_code(code) || (code == Some("interrupted") && reach_code(note)))
        && zero_failed
        && no_skips
}

fn approach_target(op: &str, args: &Value) -> Option<Value> {
    if !matches!(
        op,
        "mc.place" | "mc.dig" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint"
    ) {
        return None;
    }
    let (x, y, z) = (
        args["x"].as_i64()?,
        args["y"].as_i64()?,
        args["z"].as_i64()?,
    );
    let clamp_xz = |v: i64| v.clamp(-30_000_000, 30_000_000);
    let clamp_y = |v: i64| v.clamp(-64, 319);
    let side_x = if x > -29_999_998 {
        clamp_xz(x - 2)
    } else {
        clamp_xz(x + 2)
    };
    if matches!(op, "mc.place" | "mc.dig") {
        return Some(if y >= 318 {
            json!({"x": side_x, "y": clamp_y(y), "z": clamp_xz(z), "r": 1})
        } else {
            json!({"x": clamp_xz(x), "y": clamp_y(y + 2), "z": clamp_xz(z), "r": 1})
        });
    }
    if op == "mc.blueprint" {
        let (sx, sy, sz) = (
            args.pointer("/size/x").and_then(Value::as_i64).unwrap_or(1),
            args.pointer("/size/y").and_then(Value::as_i64).unwrap_or(1),
            args.pointer("/size/z").and_then(Value::as_i64).unwrap_or(1),
        );
        let top_y = y.saturating_add(sy).saturating_add(1);
        return Some(if top_y > 319 {
            json!({"x": side_x, "y": clamp_y(y), "z": clamp_xz(z), "r": 1})
        } else {
            json!({
                "x": clamp_xz(x + (sx - 1) / 2),
                "y": clamp_y(top_y),
                "z": clamp_xz(z + (sz - 1) / 2),
                "r": 1
            })
        });
    }
    let mid = |a: i64, b: Option<i64>| b.map_or(a, |v| (a + v).div_euclid(2));
    let x2 = args["x2"].as_i64().unwrap_or(x);
    let top_y = y.max(args["y2"].as_i64().unwrap_or(y)).saturating_add(2);
    let min_x = x.min(x2);
    let max_x = x.max(x2);
    let area_side_x = if min_x > -29_999_998 {
        clamp_xz(min_x - 2)
    } else {
        clamp_xz(max_x.saturating_add(2))
    };
    let mid_x = clamp_xz(mid(x, args["x2"].as_i64()));
    let mid_z = clamp_xz(mid(z, args["z2"].as_i64()));
    Some(if top_y > 319 {
        json!({"x": area_side_x, "y": clamp_y(y.max(args["y2"].as_i64().unwrap_or(y))), "z": mid_z, "r": 1})
    } else {
        json!({"x": mid_x, "y": clamp_y(top_y), "z": mid_z, "r": 1})
    })
}

/// The bound body's `body.appeared` capability: the adapter owns single-block approach.
fn body_auto_approaches_block(telemetry: &Shared) -> bool {
    let Ok(t) = telemetry.lock() else {
        return false;
    };
    let Some(body_id) = t.binding["body"].as_str() else {
        return false;
    };
    t.bodies
        .as_array()
        .and_then(|bodies| bodies.iter().find(|b| b["body"].as_str() == Some(body_id)))
        .and_then(|body| body.pointer("/data/capabilities/auto_approach_block"))
        .and_then(Value::as_bool)
        == Some(true)
}

fn is_creative_sandbox(telemetry: &Shared) -> bool {
    let Ok(t) = telemetry.lock() else {
        return false;
    };
    if t.product["active"]["play_profile"].as_str() == Some("creative-sandbox") {
        return true;
    }
    let Some(body_id) = t.binding["body"].as_str() else {
        return false;
    };
    t.bodies
        .as_array()
        .and_then(|bodies| bodies.iter().find(|b| b["body"].as_str() == Some(body_id)))
        .and_then(|body| body.pointer("/data/capabilities/creative"))
        .and_then(Value::as_bool)
        == Some(true)
}

fn extract_pos(pos: &Value) -> Option<(f64, f64, f64)> {
    Some((pos["x"].as_f64()?, pos["y"].as_f64()?, pos["z"].as_f64()?))
}

pub(super) fn current_self_pos(telemetry: &Shared) -> Option<(f64, f64, f64)> {
    telemetry
        .lock()
        .ok()
        .and_then(|t| extract_pos(&t.state["data"]["pos"]))
}

fn overlaps_cell((px, py, pz): (f64, f64, f64), args: &Value) -> bool {
    let (Some(x), Some(y), Some(z)) = (args["x"].as_f64(), args["y"].as_f64(), args["z"].as_f64())
    else {
        return false;
    };
    (x - 1.0..=x + 1.5).contains(&px)
        && (y - 2.0..y + 1.0).contains(&py)
        && (z - 1.0..=z + 1.5).contains(&pz)
}

fn is_self_overlap_occupied(
    op: &str,
    args: &Value,
    receipt: &Value,
    pos: Option<(f64, f64, f64)>,
) -> bool {
    let inner = receipt_result(receipt);
    op == "mc.place"
        && inner["status"] == "rejected"
        && inner["code"] == "occupied"
        && pos.is_some_and(|p| overlaps_cell(p, args))
}

pub(crate) async fn call_with_approach(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
) -> (Result<Value>, u64) {
    call_with_approach_with_prior(
        fabric,
        op,
        body,
        args,
        action_id,
        telemetry,
        paused,
        &BTreeSet::new(),
    )
    .await
}

pub(super) async fn call_with_approach_with_prior(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    prior_placed_cells: &BTreeSet<Cell>,
) -> (Result<Value>, u64) {
    let mut confirmed = ConfirmedProgress::default();
    let result = call_with_approach_budget(
        fabric,
        op,
        body,
        args,
        action_id,
        telemetry,
        paused,
        std::time::Duration::from_secs(15),
        prior_placed_cells,
        &mut confirmed,
    )
    .await;
    (result, confirmed.completed)
}

pub(super) type Cell = (i64, i64, i64);

pub(super) fn cell_key(pos: &Value) -> Option<Cell> {
    Some((pos["x"].as_i64()?, pos["y"].as_i64()?, pos["z"].as_i64()?))
}

fn inner_mut(receipt: &mut Value) -> &mut Value {
    if receipt.pointer("/result/result").is_some() {
        &mut receipt["result"]["result"]
    } else {
        &mut receipt["result"]
    }
}

/// Drop `occupied` skips on cells this program already placed itself: they are
/// self-overlap, not an external obstruction.
fn strip_self_occupied(receipt: &mut Value, placed: &BTreeSet<Cell>, prior: &BTreeSet<Cell>) {
    if placed.is_empty() && prior.is_empty() {
        return;
    }
    let Some(skipped) = inner_mut(receipt)
        .get_mut("evidence")
        .and_then(|e| e.get_mut("skipped"))
        .and_then(Value::as_array_mut)
    else {
        return;
    };
    skipped.retain(|cell| {
        !(cell["code"].as_str() == Some("occupied")
            && cell_key(&cell["pos"]).is_some_and(|k| placed.contains(&k) || prior.contains(&k)))
    });
}

#[derive(Default)]
struct Progress {
    placed: BTreeSet<Cell>,
    completed: u64,
    changed: Vec<Value>,
}

impl Progress {
    fn absorb(&mut self, op: &str, receipt: &Value) {
        if op != "mc.fill_area" {
            return;
        }
        let evidence = &receipt_result(receipt)["evidence"];
        self.completed = self
            .completed
            .saturating_add(evidence["completed"].as_u64().unwrap_or(0));
        for change in evidence["changed"].as_array().into_iter().flatten() {
            if let Some(key) = cell_key(&change["pos"]) {
                self.placed.insert(key);
            }
            self.changed.push(change.clone());
        }
    }

    fn write_back(&self, receipt: &mut Value) {
        if self.completed == 0 {
            return;
        }
        let evidence = &mut inner_mut(receipt)["evidence"];
        if !evidence.is_object() {
            *evidence = json!({});
        }
        evidence["completed"] = json!(self.completed);
        evidence["changed"] = json!(self.changed);
    }
}

/// Cardinal neighbours of a placement/dig cell, one block below it, so the
/// helper's eye is level with (or just below) the cell. Walls of a low enclosed room are only
/// reachable from these stances.
fn wall_adjacent_targets(op: &str, args: &Value) -> Vec<Value> {
    // Only wall openings (windows, doors) need this: other blocks keep the
    // established overhead/side recovery order.
    let opening = args["block"].as_str().is_some_and(|block| {
        let name = block.strip_prefix("minecraft:").unwrap_or(block);
        name.contains("glass") || name.ends_with("_door") || name.ends_with("trapdoor")
    });
    if op != "mc.place" || !opening {
        return Vec::new();
    }
    let (Some(x), Some(y), Some(z)) = (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    else {
        return Vec::new();
    };
    if y >= 318 {
        return Vec::new();
    }
    // Feet one block below (hover) and two below (standing on the floor).
    [y.saturating_sub(2), y.saturating_sub(1)]
        .into_iter()
        .flat_map(|stance_y| {
            [(0i64, -1i64), (0, 1), (-1, 0), (1, 0)]
                .into_iter()
                .map(move |(dx, dz)| {
                    json!({
                        "x": x.saturating_add(dx).clamp(-30_000_000, 30_000_000),
                        "y": stance_y.clamp(-64, 319),
                        "z": z.saturating_add(dz).clamp(-30_000_000, 30_000_000), "r": 1
                    })
                })
        })
        .collect()
}

/// Interior stances beneath the centre of a single-layer `mc.fill_area` /
/// `mc.clear_area` (a roof or ceiling), three then two cells below the layer.
fn thin_area_interior_targets(op: &str, args: &Value, feet_y: Option<f64>) -> Vec<Value> {
    if !matches!(op, "mc.fill_area" | "mc.clear_area") {
        return Vec::new();
    }
    let (Some(x), Some(y), Some(z)) = (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    else {
        return Vec::new();
    };
    if args["y2"].as_i64().is_some_and(|y2| y2 != y) || y >= 318 {
        return Vec::new();
    }
    // #911: a floor layer the helper already stands on has no room beneath it.
    if stands_on_layer(y, feet_y) {
        return Vec::new();
    }
    let mid = |a: i64, b: Option<i64>| b.map_or(a, |v| (a + v).div_euclid(2));
    let clamp_xz = |v: i64| v.clamp(-30_000_000, 30_000_000);
    let (mid_x, mid_z) = (
        clamp_xz(mid(x, args["x2"].as_i64())),
        clamp_xz(mid(z, args["z2"].as_i64())),
    );
    [y.saturating_sub(3), y.saturating_sub(2)]
        .into_iter()
        .map(|sy| json!({"x": mid_x, "y": sy.clamp(-64, 319), "z": mid_z, "r": 1}))
        .collect()
}

/// True when the helper's feet are at or above the cell directly over a
/// single-layer area at `layer_y`, i.e. the layer is the floor it stands on
/// (a cottage floor on solid ground). Stances at or below the layer are then
/// inside terrain, so every flight there runs to its deadline (#911).
fn stands_on_layer(layer_y: i64, feet_y: Option<f64>) -> bool {
    feet_y.is_some_and(|feet| feet >= layer_y.saturating_add(1) as f64)
}

/// Cardinal stances around an area's bounds at its (normalized) top and middle height,
/// ordered nearest-side-first when the helper's current position is known.
fn area_side_targets(op: &str, args: &Value, self_pos: Option<(f64, f64, f64)>) -> Vec<Value> {
    if !matches!(op, "mc.fill_area" | "mc.clear_area") {
        return Vec::new();
    }
    let (Some(x), Some(y), Some(z)) = (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    else {
        return Vec::new();
    };
    let (x2, y2, z2) = (
        args["x2"].as_i64().unwrap_or(x),
        args["y2"].as_i64().unwrap_or(y),
        args["z2"].as_i64().unwrap_or(z),
    );
    let (min_x, max_x, min_z, max_z) = (x.min(x2), x.max(x2), z.min(z2), z.max(z2));
    let (min_y, max_y) = (y.min(y2), y.max(y2));
    let (mid_x, mid_z) = ((min_x + max_x).div_euclid(2), (min_z + max_z).div_euclid(2));
    let clamp_xz = |v: i64| v.clamp(-30_000_000, 30_000_000);
    let feet_y = self_pos.map(|p| p.1);
    let mut out = Vec::new();
    // #911: for a floor layer under the helper, stand on top of the layer.
    let stances = if min_y == max_y && stands_on_layer(max_y, feet_y) {
        vec![max_y.saturating_add(1)]
    } else if op == "mc.clear_area" && feet_y.is_some_and(|fy| fy <= max_y as f64 + 0.5) {
        // Inside an underground hole/tunnel: prefer tunnel floor/mid height first.
        vec![(min_y + max_y).div_euclid(2), min_y, max_y]
    } else {
        vec![max_y, (min_y + max_y).div_euclid(2)]
    };
    let mut sides = [
        (min_x.saturating_sub(2), mid_z),
        (max_x.saturating_add(2), mid_z),
        (mid_x, min_z.saturating_sub(2)),
        (mid_x, max_z.saturating_add(2)),
    ];
    if let Some((px, _, pz)) = self_pos {
        sides.sort_by(|&(ax, az), &(bx, bz)| {
            let da = (ax as f64 - px).powi(2) + (az as f64 - pz).powi(2);
            let db = (bx as f64 - px).powi(2) + (bz as f64 - pz).powi(2);
            da.total_cmp(&db)
        });
    }
    for stance_y in stances {
        for (sx, sz) in sides {
            let target = json!({"x": clamp_xz(sx), "y": stance_y.clamp(-64, 319), "z": clamp_xz(sz), "r": 1});
            if !out.contains(&target) {
                out.push(target);
            }
        }
    }
    out
}

// Poll existing authority rather than waiting for a blocked adapter's 65s deadline.
// Dropping the wait does not assert that dispatched work was rolled back: the
// stop/control path remains responsible for stopping it at the adapter.
pub(super) async fn while_authorized<T>(
    future: impl std::future::Future<Output = Result<T>>,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
) -> Result<T> {
    tokio::pin!(future);
    // `interval` ticks immediately; that first tick would race a receipt that is
    // already in flight and discard confirmed progress. The authority was just
    // checked below, so start polling one period from now.
    let period = std::time::Duration::from_millis(50);
    let mut check = tokio::time::interval_at(tokio::time::Instant::now() + period, period);
    if authorized_body(telemetry, paused, action_id, None).is_none() {
        return Err("product dispatch superseded".into());
    }
    loop {
        tokio::select! {
            biased;
            // Consume an already-ready receipt before cancellation so confirmed
            // changes are retained. Inner dispatch gates still fence every retry.
            result = &mut future => return result,
            _ = check.tick() => {
                if authorized_body(telemetry, paused, action_id, None).is_none() {
                    return Err("product dispatch superseded".into());
                }
            },
        }
    }
}

async fn call_with_approach_budget(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    budget: std::time::Duration,
    prior_placed_cells: &BTreeSet<Cell>,
    confirmed: &mut ConfirmedProgress,
) -> Result<Value> {
    while_authorized(
        call_with_approach_budget_inner(
            fabric,
            op,
            body,
            args,
            action_id,
            telemetry,
            paused,
            budget,
            prior_placed_cells,
            confirmed,
        ),
        action_id,
        telemetry,
        paused,
    )
    .await
}

async fn call_with_approach_budget_inner(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    budget: std::time::Duration,
    prior_placed_cells: &BTreeSet<Cell>,
    confirmed: &mut ConfirmedProgress,
) -> Result<Value> {
    let first = fabric
        .call(
            op.to_string(),
            json!({"body": body, "args": args, "deadline_s": deadline_s(op), "_product_action": action_id}),
        )
        .await;
    let Ok(mut first_receipt) = first else {
        return first;
    };
    confirmed.observe(op, args, &first_receipt);
    let mut progress = Progress::default();
    strip_self_occupied(&mut first_receipt, &progress.placed, prior_placed_cells);
    if !is_creative_sandbox(telemetry) {
        return Ok(first_receipt);
    }
    if matches!(
        op,
        "mc.place" | "mc.dig" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint"
    ) && body_auto_approaches_block(telemetry)
    {
        // The adapter's BlockApproach already searched stances/frontiers; a Rust retry would only repeat it.
        return Ok(first_receipt);
    }
    let mut self_pos = current_self_pos(telemetry);
    let reach = is_recoverable_reach_refusal(op, &first_receipt);
    let self_overlap = is_self_overlap_occupied(op, args, &first_receipt, self_pos);
    if !reach && !self_overlap {
        return Ok(first_receipt);
    }
    if is_partial_area_reach_interruption(op, &first_receipt) {
        progress.absorb(op, &first_receipt);
        if op == "mc.fill_area" {
            confirmed.completed = progress.completed;
        }
    }
    let first = Ok(first_receipt);
    let mut candidates = Vec::new();
    if reach
        && matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
        && y < 318
    {
        // A blocked overhead or wall flight can spend the entire budget.
        // Try the room's center and adjacent cells first, one block above
        // the placement so the helper's feet stay clear of the target.
        for (dx, dz) in [(0i64, 0i64), (1, 0), (-1, 0), (0, 1), (0, -1)] {
            let target = json!({
                "x": x.saturating_add(dx).clamp(-30_000_000, 30_000_000),
                "y": (y + 1).clamp(-64, 319),
                "z": z.saturating_add(dz).clamp(-30_000_000, 30_000_000), "r": 1
            });
            if !candidates.contains(&target) {
                candidates.push(target);
            }
        }
    }
    if reach
        && matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
        && y < 318
    {
        // #1052: an upper story's cell sits above a finished room. Overhead and
        // outside stances are occluded by the new shell, but the room below has
        // a clear ray up to the cell. Try this as a bounded interior probe
        // before any long overhead/side flight can exhaust the allowance.
        let target = json!({
            "x": x.clamp(-30_000_000, 30_000_000),
            "y": y.saturating_sub(2).clamp(-64, 319),
            "z": z.clamp(-30_000_000, 30_000_000), "r": 1
        });
        if !candidates.contains(&target) {
            candidates.push(target);
        }
    }
    // #1137: a window/door/wall cell of a low enclosed cottage. The overhead
    // stances put the helper's eyes inside the ceiling or roof, and the
    // two-block side stances fall inside the opposite wall, so every probe is
    // refused `out_of_reach`. The cells orthogonally adjacent to the target,
    // one block below it, put the eye level at the target with a clear ray.
    // They are bounded one-second probes and run before the long flights.
    let wall_adjacent_probes = if reach {
        wall_adjacent_targets(op, args)
    } else {
        Vec::new()
    };
    let mut wall_adjacent_probe_count = 0;
    for target in wall_adjacent_probes {
        if !candidates.contains(&target) {
            candidates.push(target);
            wall_adjacent_probe_count += 1;
        }
    }
    // #1125: a flat area layer (the roof of a small enclosed cottage) has no
    // open overhead or side stance, and a blocked overhead flight spends the
    // whole recovery allowance before the interior is tried. Probe the
    // interior column beneath the layer's centre first, with the same bounded
    // one-second probes used for placements.
    let thin_area_probes = if reach {
        thin_area_interior_targets(op, args, self_pos.map(|p| p.1))
    } else {
        Vec::new()
    };
    let thin_area_probe_count = thin_area_probes.len();
    candidates.extend(thin_area_probes);
    let underground_clear = reach
        && op == "mc.clear_area"
        && args["y"].as_i64().is_some_and(|y| {
            let max_y = y.max(args["y2"].as_i64().unwrap_or(y));
            self_pos.is_some_and(|(_, py, _)| py <= max_y as f64 + 0.5)
        });
    if reach {
        let Some(target) = approach_target(op, args) else {
            return first;
        };
        let side_targets = area_side_targets(op, args, self_pos);
        if underground_clear {
            for side in side_targets {
                if !candidates.contains(&side) {
                    candidates.push(side);
                }
            }
            if !candidates.contains(&target) {
                candidates.push(target);
            }
        } else {
            if !candidates.contains(&target) {
                candidates.push(target);
            }
            for side in side_targets {
                if !candidates.contains(&side) {
                    candidates.push(side);
                }
            }
        }
    }
    if matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
    {
        // A canopy can occlude elevated placement rays. Reach refusals fall
        // back to target-height sides; self-overlap retains an elevated escape.
        // Preserve the lower-side fallback for completed upper tiers.
        for stance_y in [
            if reach { y } else { y.saturating_add(2) },
            y.saturating_sub(1),
        ] {
            for (dx, dz) in [(2i64, 0i64), (-2, 0), (0, 2), (0, -2)] {
                let target = json!({
                    "x": x.saturating_add(dx).clamp(-30_000_000, 30_000_000),
                    "y": stance_y.clamp(-64, 319),
                    "z": z.saturating_add(dz).clamp(-30_000_000, 30_000_000), "r": 1
                });
                if !candidates.contains(&target) {
                    candidates.push(target);
                }
            }
        }
    }
    if reach
        && matches!(op, "mc.place" | "mc.dig")
        && let (Some(x), Some(y), Some(z)) =
            (args["x"].as_i64(), args["y"].as_i64(), args["z"].as_i64())
        && y < 318
    {
        // A small enclosed cottage leaves no open cell at the two-block side
        // stances (they fall inside the opposite wall) and the cells above a
        // roof are not an interior view. The last resort is the helper's own
        // interior column directly beneath the target: roof, lintel and
        // ceiling cells are all reachable from the floor/standing cell below.
        for stance_y in [y.saturating_sub(3), y.saturating_sub(2)] {
            let target = json!({
                "x": x.clamp(-30_000_000, 30_000_000),
                "y": stance_y.clamp(-64, 319),
                "z": z.clamp(-30_000_000, 30_000_000), "r": 1
            });
            if !candidates.contains(&target) {
                candidates.push(target);
            }
        }
    }
    // Interior probes must not starve the established overhead/lower-side
    // recovery (e.g. a fountain's solid bowl). A confirmed one-second navigation
    // timeout is safe to move past; missing receipts still propagate uncertainty.
    let interior_probes = if reach
        && matches!(op, "mc.place" | "mc.dig")
        && args["y"].as_i64().is_some_and(|y| y < 318)
    {
        candidates.len().min(6 + wall_adjacent_probe_count)
    } else {
        thin_area_probe_count
    };
    // #1122: the area's overhead center can be occluded by existing foliage.
    // Bound that first flight too, so a confirmed timeout leaves the cardinal
    // tier-height stances reachable under the same recovery allowance.
    // Ceiling areas already start from a lateral stance; keep their full flight.
    let overhead_area = !underground_clear
        && matches!(op, "mc.fill_area" | "mc.clear_area")
        && approach_target(op, args).is_some_and(|t| {
            let top = [args["y"].as_i64(), args["y2"].as_i64()]
                .into_iter()
                .flatten()
                .max();
            t["y"].as_i64() > top
        });
    let short_probes = if reach && overhead_area {
        interior_probes + 1
    } else {
        interior_probes
    };
    // #1143: for a single-block placement the overhead stance is the last
    // full-length flight. Lateral and lower fallbacks after it are bounded
    // too, so one blocked side flight cannot spend the shared allowance and
    // starve the opposite side or the room below (upper-story air cut).
    // #1134: the same holds for area ops. After the (probed) overhead stance,
    // the cardinal side stances can sit inside a neighbouring cottage wall
    // (the L2 hallway clear_area box abuts the first cottage), so one blocked
    // side must not spend the allowance and starve the open sides.
    let bounded_tail_from = if reach
        && matches!(op, "mc.place" | "mc.dig")
        && args["y"].as_i64().is_some_and(|y| y < 318)
    {
        Some(short_probes + 1)
    } else if reach && matches!(op, "mc.fill_area" | "mc.clear_area") {
        // The area's overhead stance is already a one-second probe, so the
        // very first side flight is the first one to bound.
        Some(short_probes)
    } else {
        None
    };
    // One recovery allowance for all candidate flights AND placement retries.
    // Fresh per-candidate deadlines can otherwise keep a cottage build busy
    // through the observer's entire deadline without returning to Slow.
    let recovery_end = tokio::time::Instant::now() + budget;
    let mut latest = first;
    'candidates: for (index, approach) in candidates.into_iter().enumerate() {
        let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
        let probe = index < short_probes;
        let bounded_tail = bounded_tail_from.is_some_and(|from| index >= from);
        let flight_seconds = remaining.as_secs_f64().ceil().min(if probe {
            1.0
        } else if bounded_tail {
            3.0
        } else {
            15.0
        }) as u64;
        if flight_seconds == 0 {
            break;
        }

        let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
            return Err("product dispatch superseded".into());
        };
        let mut body = body;
        let moved = loop {
            let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
            let seconds = remaining.as_secs_f64().ceil().min(flight_seconds as f64) as u64;
            if seconds == 0 {
                break 'candidates;
            }
            let moved = fabric
                .call_until(
                    "mc.goto".to_string(),
                    json!({"body": body, "args": approach, "deadline_s": seconds, "_product_action": action_id}),
                    recovery_end,
                )
                .await?;
            let result = receipt_result(&moved);
            if result["status"] != "rejected" || result["code"] != "rate_limited" {
                break moved;
            }
            // Admission was definitively refused: no movement occurred. Keep
            // this stance instead of burning every candidate in the same
            // rolling-second limit window. Never retry uncertain receipts.
            let wake = tokio::time::Instant::now() + std::time::Duration::from_secs(1);
            if wake >= recovery_end {
                break 'candidates;
            }
            tokio::time::sleep_until(wake).await;
            let Some(current) = authorized_body(telemetry, paused, action_id, None) else {
                break 'candidates;
            };
            body = current;
        };
        if receipt_status(&moved) == Some("timed_out") {
            if probe || bounded_tail {
                continue;
            }
            // A spent approach deadline is the end of this recovery attempt, not
            // a fresh 15s allowance for every cardinal fallback. Return the actual
            // work refusal so Slow can replan without consuming the observer budget.
            break;
        }
        if receipt_status(&moved) != Some("done") {
            continue;
        }
        if let Some(pos) = extract_pos(&receipt_result(&moved)["evidence"]["pos"])
            .or_else(|| current_self_pos(telemetry))
        {
            self_pos = Some(pos);
        }
        let remaining = recovery_end.saturating_duration_since(tokio::time::Instant::now());
        let retry_seconds = remaining.as_secs_f64().ceil().min(deadline_s(op) as f64) as u64;
        if retry_seconds == 0 {
            break;
        }
        let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
            return Err("product dispatch superseded".into());
        };
        match fabric
            .call_until(
                op.to_string(),
                json!({"body": body, "args": args, "deadline_s": retry_seconds, "_product_action": action_id}),
                recovery_end,
            )
            .await
        {
            Ok(mut receipt) => {
                confirmed.observe(op, args, &receipt);
                strip_self_occupied(&mut receipt, &progress.placed, prior_placed_cells);
                progress.absorb(op, &receipt);
                if op == "mc.fill_area" { confirmed.completed = progress.completed; }
                if is_recoverable_reach_refusal(op, &receipt)
                    || is_self_overlap_occupied(op, args, &receipt, self_pos)
                {
                    latest = Ok(receipt);
                } else {
                    progress.write_back(&mut receipt);
                    return Ok(receipt);
                }
            }
            other => return other,
        }
    }
    if let Ok(receipt) = latest.as_mut() {
        progress.write_back(receipt);
    }
    latest
}

#[cfg(test)]
#[path = "approach_tests.rs"]
mod area_integration_tests;
#[cfg(test)]
#[path = "approach/tests/foliage_area.rs"]
mod foliage_area_tests;
#[cfg(test)]
#[path = "approach/recovery_tests.rs"]
mod recovery_tests;
#[cfg(test)]
#[path = "approach/tests.rs"]
mod tests;

#[cfg(test)]
#[test]
fn area_side_targets_prioritize_nearest_face_for_underground_tunnel() {
    let args = json!({"x": -29, "x2": -26, "y": 80, "y2": 83, "z": -8, "z2": -5, "floor_y": 79});
    let targets = area_side_targets("mc.clear_area", &args, Some((-28.0, 80.0, -3.0)));
    assert_eq!(
        targets.first(),
        Some(&json!({"x": -28, "y": 81, "z": -3, "r": 1}))
    );
}
