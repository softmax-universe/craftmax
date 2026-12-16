//! Native actor program runners (`build_plan`, `clear_area`, `level_area`) and bounded Fabric step execution.
use super::*;

pub(super) fn deadline_s(op: &str) -> u64 {
    match op {
        "mc.fill_area" | "mc.clear_area" | "mc.blueprint" | "mc.collect" | "mc.goto"
        | "mc.place" | "mc.dig" | "mc.craft" | "mc.smelt" | "mc.harvest" => 60,
        _ => 10,
    }
}

pub(super) fn authorized_body(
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

fn receipt_result(receipt: &Value) -> Value {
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
    json!({"source": "actor", "result": result})
}

fn is_zero_change_reach_refusal(receipt: &Value) -> bool {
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
    let reach_code = |s: Option<&str>| matches!(s, Some("out_of_reach" | "too_far"));
    if status == Some("rejected") && reach_code(code) {
        let no_changes = evidence
            .get("changed")
            .is_none_or(|c| c.as_array().is_some_and(|a| a.is_empty()));
        let no_completed = evidence
            .get("completed")
            .is_none_or(|c| c.as_u64() == Some(0));
        return no_changes && no_completed;
    }
    status == Some("failed")
        && (reach_code(code) || (code == Some("interrupted") && reach_code(note)))
        && evidence["changed"].as_array().is_some_and(|a| a.is_empty())
        && evidence["completed"].as_u64() == Some(0)
}

fn approach_target(op: &str, args: &Value) -> Option<Value> {
    if !matches!(
        op,
        "mc.place" | "mc.fill_area" | "mc.clear_area" | "mc.blueprint"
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
    if op == "mc.place" {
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
    Some(json!({
        "x": clamp_xz(mid(x, args["x2"].as_i64())),
        "y": clamp_y(mid(y, args["y2"].as_i64())),
        "z": clamp_xz(mid(z, args["z2"].as_i64())),
        "r": 1
    }))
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

pub(super) async fn call_with_approach(
    fabric: &Fabric,
    op: &str,
    body: &Value,
    args: &Value,
    action_id: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
) -> Result<Value> {
    let first = fabric
        .call(
            op.to_string(),
            json!({"body": body, "args": args, "deadline_s": deadline_s(op), "_product_action": action_id}),
        )
        .await;
    let Ok(ref receipt) = first else { return first };
    if !is_creative_sandbox(telemetry) || !is_zero_change_reach_refusal(receipt) {
        return first;
    }
    let Some(target) = approach_target(op, args) else {
        return first;
    };
    let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
        return first;
    };
    let Ok(moved) = fabric
        .call(
            "mc.goto".to_string(),
            json!({"body": body, "args": target, "deadline_s": deadline_s("mc.goto"), "_product_action": action_id}),
        )
        .await
    else {
        return first;
    };
    if receipt_status(&moved) != Some("done") {
        return first;
    }
    let Some(body) = authorized_body(telemetry, paused, action_id, None) else {
        return first;
    };
    fabric
        .call(
            op.to_string(),
            json!({"body": body, "args": args, "deadline_s": deadline_s(op), "_product_action": action_id}),
        )
        .await
}

fn incomplete_done_code(receipt: &Value, inner: &Value, benign_skips: &[&str]) -> Option<String> {
    if receipt["truncated"] == true || inner["evidence"]["truncated"] == true {
        return Some("truncated".into());
    }
    inner["evidence"]["skipped"].as_array().and_then(|skipped| {
        skipped
            .iter()
            .filter_map(|cell| cell["code"].as_str())
            .find(|code| !benign_skips.contains(code))
            .map(str::to_owned)
    })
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
    out
}

async fn dispatch_checked_step(
    op: &str,
    args: &Value,
    idx: usize,
    completed: usize,
    total_steps: usize,
    cells_changed: u64,
    benign_skips: &[&str],
    action: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: &Fabric,
) -> std::result::Result<(Value, u64), Value> {
    let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
        return Err(actor_outcome(
            "cancelled",
            Some("stopped"),
            json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
        ));
    };
    let result =
        call_with_approach(fabric, op, &body, args, &action["id"], telemetry, paused).await;
    let Ok(receipt) = result else {
        return Err(actor_outcome(
            "uncertain",
            None,
            json!({"completed_steps": completed, "total_steps": total_steps, "failed_step": idx, "last_op": op, "completed_cells": cells_changed}),
        ));
    };
    let inner = receipt_result(&receipt);
    let next_cells = cells_changed + inner["evidence"]["completed"].as_u64().unwrap_or(0);
    match receipt_status(&receipt) {
        Some("done") => {
            if let Some(skip_code) = incomplete_done_code(&receipt, &inner, benign_skips) {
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
    for (idx, (op, args)) in steps.into_iter().enumerate() {
        match dispatch_checked_step(
            &op,
            &args,
            idx,
            completed,
            total,
            cells_changed,
            &["already_air", "filtered"],
            action,
            telemetry,
            paused,
            fabric,
        )
        .await
        {
            Ok((_, next_cells)) => {
                cells_changed = next_cells;
                completed += 1;
            }
            Err(outcome) => return outcome,
        }
    }
    actor_outcome(
        "done",
        Some(done_code),
        json!({"completed_steps": completed, "total_steps": total, "completed_cells": cells_changed}),
    )
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LevelSpec {
    pub min_x: i64,
    pub max_x: i64,
    pub min_y: i64,
    pub max_y: i64,
    pub min_z: i64,
    pub max_z: i64,
    pub floor_y: i64,
    pub fill_block: String,
}

fn valid_resource_id(s: &str) -> bool {
    if s.is_empty() || s.len() > 128 {
        return false;
    }
    let Some((ns, path)) = s.split_once(':') else {
        return false;
    };
    !ns.is_empty()
        && !path.is_empty()
        && ns
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'.' | b'-'))
        && path
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'.' | b'/' | b'-'))
}

pub(super) fn parse_level_spec(params: &Value) -> std::result::Result<LevelSpec, &'static str> {
    let coord = |k: &str| params[k].as_i64().ok_or("missing_coord");
    let (x1, x2) = (coord("x")?, coord("x2")?);
    let (y1, y2) = (coord("y")?, coord("y2")?);
    let (z1, z2) = (coord("z")?, coord("z2")?);
    let floor_y = coord("floor_y")?;
    let (min_x, max_x) = (x1.min(x2), x1.max(x2));
    let (min_y, max_y) = (y1.min(y2), y1.max(y2));
    let (min_z, max_z) = (z1.min(z2), z1.max(z2));
    if min_x < -30_000_000
        || max_x > 30_000_000
        || min_z < -30_000_000
        || max_z > 30_000_000
        || min_y < -2047
        || max_y > 2047
        || floor_y < -2048
        || floor_y > 2047
        || floor_y < min_y
        || floor_y > max_y
    {
        return Err("invalid_region");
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
    let acts = ((span_x + 1) / 2)
        .saturating_mul((span_z + 1) / 2)
        .saturating_mul(max_y - floor_y)
        .saturating_add(
            span_x
                .saturating_mul(span_z)
                .saturating_mul(floor_y - min_y + 1)
                .saturating_mul(2),
        );
    if acts > 100_000 {
        return Err("invalid_region");
    }
    let fill_block = match params.get("fill_block") {
        None => "minecraft:dirt".to_string(),
        Some(Value::String(s))
            if valid_resource_id(s)
                && !matches!(
                    s.as_str(),
                    "minecraft:air"
                        | "minecraft:cave_air"
                        | "minecraft:void_air"
                        | "minecraft:water"
                        | "minecraft:lava"
                ) =>
        {
            s.clone()
        }
        _ => return Err("invalid_block"),
    };
    Ok(LevelSpec {
        min_x,
        max_x,
        min_y,
        max_y,
        min_z,
        max_z,
        floor_y,
        fill_block,
    })
}

pub(super) fn slice_layer_rects(
    mask: &[bool],
    width: usize,
    depth: usize,
    min_x: i64,
    min_z: i64,
    max_cells: usize,
) -> Vec<(i64, i64, i64, i64)> {
    let mut visited = vec![false; width * depth];
    let mut rects = Vec::new();
    for ix in 0..width {
        for iz in 0..depth {
            let idx = ix * depth + iz;
            if !mask[idx] || visited[idx] {
                continue;
            }
            let mut ex = ix;
            while ex + 1 < width
                && ex + 1 - ix + 1 <= max_cells
                && mask[(ex + 1) * depth + iz]
                && !visited[(ex + 1) * depth + iz]
            {
                ex += 1;
            }
            let rw = ex - ix + 1;
            let mut ez = iz;
            'grow_z: while ez + 1 < depth && rw * (ez + 1 - iz + 1) <= max_cells {
                for x in ix..=ex {
                    let c = x * depth + (ez + 1);
                    if !mask[c] || visited[c] {
                        break 'grow_z;
                    }
                }
                ez += 1;
            }
            for x in ix..=ex {
                for z in iz..=ez {
                    visited[x * depth + z] = true;
                }
            }
            rects.push((
                min_x + ix as i64,
                min_z + iz as i64,
                min_x + ex as i64,
                min_z + ez as i64,
            ));
        }
    }
    rects
}

async fn run_level_area(
    params: &Value,
    action: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    let spec = match parse_level_spec(params) {
        Ok(s) => s,
        Err(code) => return actor_outcome("rejected", Some(code), json!({"completed_steps": 0})),
    };
    let clear_steps = match slice_clear_area_parcels(&json!({
        "x": spec.min_x, "y": spec.min_y, "z": spec.min_z,
        "x2": spec.max_x, "y2": spec.max_y, "z2": spec.max_z,
        "floor_y": spec.floor_y
    })) {
        Ok(steps) => steps,
        Err(code) => return actor_outcome("rejected", Some(code), json!({"completed_steps": 0})),
    };
    let Some(fabric) = fabric else {
        return actor_outcome(
            "uncertain",
            None,
            json!({"completed_steps": 0, "total_steps": clear_steps.len()}),
        );
    };
    let mut completed = 0usize;
    let mut total_steps = clear_steps.len();
    let mut cells_changed = 0u64;
    for (op, args) in clear_steps {
        match dispatch_checked_step(
            &op,
            &args,
            completed,
            completed,
            total_steps,
            cells_changed,
            &["already_air", "filtered"],
            action,
            telemetry,
            paused,
            fabric,
        )
        .await
        {
            Ok((_, next_cells)) => {
                cells_changed = next_cells;
                completed += 1;
            }
            Err(outcome) => return outcome,
        }
    }

    let width = (spec.max_x - spec.min_x + 1) as usize;
    let depth = (spec.max_z - spec.min_z + 1) as usize;
    let mut active = vec![true; width * depth];
    let mut gap_layers: Vec<(i64, Vec<bool>)> = Vec::new();
    for y in (spec.min_y..=spec.floor_y).rev() {
        if !active.iter().any(|&a| a) {
            break;
        }
        let rects = slice_layer_rects(&active, width, depth, spec.min_x, spec.min_z, 96);
        total_steps += rects.len();
        let mut layer_gaps = vec![false; width * depth];
        for (rx1, rz1, rx2, rz2) in rects {
            let args = json!({
                "x": rx1, "y": y, "z": rz1, "x2": rx2, "y2": y, "z2": rz2,
                "floor_y": y - 1,
                "blocks": ["minecraft:water"]
            });
            let inner = match dispatch_checked_step(
                "mc.clear_area",
                &args,
                completed,
                completed,
                total_steps,
                cells_changed,
                &["already_air", "filtered"],
                action,
                telemetry,
                paused,
                fabric,
            )
            .await
            {
                Ok((inner, next_cells)) => {
                    cells_changed = next_cells;
                    completed += 1;
                    inner
                }
                Err(outcome) => return outcome,
            };
            let mark_cell = |pos: &Value, flag: &mut [bool], val: bool| {
                if let (Some(cx), Some(cz)) = (pos["x"].as_i64(), pos["z"].as_i64()) {
                    if cx >= spec.min_x && cx <= spec.max_x && cz >= spec.min_z && cz <= spec.max_z
                    {
                        let idx = (cx - spec.min_x) as usize * depth + (cz - spec.min_z) as usize;
                        flag[idx] = val;
                    }
                }
            };
            for row in inner["evidence"]["changed"]
                .as_array()
                .into_iter()
                .flatten()
            {
                mark_cell(&row["pos"], &mut layer_gaps, true);
            }
            for row in inner["evidence"]["skipped"]
                .as_array()
                .into_iter()
                .flatten()
            {
                match row["code"].as_str() {
                    Some("already_air") => mark_cell(&row["pos"], &mut layer_gaps, true),
                    Some("filtered") => mark_cell(&row["pos"], &mut active, false),
                    _ => {}
                }
            }
        }
        if layer_gaps.iter().any(|&g| g) {
            gap_layers.push((y, layer_gaps));
        }
    }

    for (y, layer_gaps) in gap_layers.into_iter().rev() {
        let mut pending_rects =
            slice_layer_rects(&layer_gaps, width, depth, spec.min_x, spec.min_z, 96);
        let mut retries = 0u8;
        while !pending_rects.is_empty() {
            total_steps += pending_rects.len();
            let mut refilled_mask = vec![false; width * depth];
            let mut has_occupied = false;
            for (rx1, rz1, rx2, rz2) in pending_rects.drain(..) {
                let args = json!({
                    "x": rx1, "y": y, "z": rz1, "x2": rx2, "y2": y, "z2": rz2,
                    "block": spec.fill_block
                });
                let inner = match dispatch_checked_step(
                    "mc.fill_area",
                    &args,
                    completed,
                    completed,
                    total_steps,
                    cells_changed,
                    &["occupied"],
                    action,
                    telemetry,
                    paused,
                    fabric,
                )
                .await
                {
                    Ok((inner, next_cells)) => {
                        cells_changed = next_cells;
                        completed += 1;
                        inner
                    }
                    Err(outcome) => return outcome,
                };
                for row in inner["evidence"]["skipped"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    if row["code"].as_str() == Some("occupied") {
                        if let (Some(cx), Some(cz)) =
                            (row["pos"]["x"].as_i64(), row["pos"]["z"].as_i64())
                        {
                            if cx >= spec.min_x
                                && cx <= spec.max_x
                                && cz >= spec.min_z
                                && cz <= spec.max_z
                            {
                                let idx =
                                    (cx - spec.min_x) as usize * depth + (cz - spec.min_z) as usize;
                                refilled_mask[idx] = true;
                                has_occupied = true;
                            }
                        }
                    }
                }
            }
            if !has_occupied {
                break;
            }
            if retries >= 2 {
                return actor_outcome(
                    "needs_help",
                    Some("occupied"),
                    json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
                );
            }
            retries += 1;
            let drain_rects =
                slice_layer_rects(&refilled_mask, width, depth, spec.min_x, spec.min_z, 96);
            total_steps += drain_rects.len();
            let mut drained_mask = vec![false; width * depth];
            for (rx1, rz1, rx2, rz2) in drain_rects {
                let args = json!({
                    "x": rx1, "y": y, "z": rz1, "x2": rx2, "y2": y, "z2": rz2,
                    "floor_y": y - 1,
                    "blocks": ["minecraft:water"]
                });
                let inner = match dispatch_checked_step(
                    "mc.clear_area",
                    &args,
                    completed,
                    completed,
                    total_steps,
                    cells_changed,
                    &["already_air", "filtered"],
                    action,
                    telemetry,
                    paused,
                    fabric,
                )
                .await
                {
                    Ok((inner, next_cells)) => {
                        cells_changed = next_cells;
                        completed += 1;
                        inner
                    }
                    Err(outcome) => return outcome,
                };
                for row in inner["evidence"]["changed"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    if let (Some(cx), Some(cz)) =
                        (row["pos"]["x"].as_i64(), row["pos"]["z"].as_i64())
                    {
                        if cx >= spec.min_x
                            && cx <= spec.max_x
                            && cz >= spec.min_z
                            && cz <= spec.max_z
                        {
                            let idx =
                                (cx - spec.min_x) as usize * depth + (cz - spec.min_z) as usize;
                            drained_mask[idx] = true;
                        }
                    }
                }
                for row in inner["evidence"]["skipped"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    match row["code"].as_str() {
                        Some("already_air") => {
                            if let (Some(cx), Some(cz)) =
                                (row["pos"]["x"].as_i64(), row["pos"]["z"].as_i64())
                            {
                                if cx >= spec.min_x
                                    && cx <= spec.max_x
                                    && cz >= spec.min_z
                                    && cz <= spec.max_z
                                {
                                    let idx = (cx - spec.min_x) as usize * depth
                                        + (cz - spec.min_z) as usize;
                                    drained_mask[idx] = true;
                                }
                            }
                        }
                        Some("filtered") => {
                            return actor_outcome(
                                "needs_help",
                                Some("occupied"),
                                json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
                            );
                        }
                        _ => {}
                    }
                }
            }
            pending_rects =
                slice_layer_rects(&drained_mask, width, depth, spec.min_x, spec.min_z, 96);
        }
    }

    actor_outcome(
        "done",
        Some("area_leveled"),
        json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
    )
}

pub(super) fn slice_clear_area_parcels(
    params: &Value,
) -> std::result::Result<Vec<(String, Value)>, &'static str> {
    const MAX_CELLS: i64 = 96;
    const MAX_PARCELS: usize = 100_000;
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
    let (mut chunk_x, mut chunk_z, mut best_parcels) = (1, 1, i64::MAX);
    for cx in 1..=span_x.min(MAX_CELLS) {
        let cz = (MAX_CELLS / cx).min(span_z).max(1);
        let parcels_per_layer = ((span_x + cx - 1) / cx) * ((span_z + cz - 1) / cz);
        if parcels_per_layer <= best_parcels {
            best_parcels = parcels_per_layer;
            chunk_x = cx;
            chunk_z = cz;
        }
    }
    let mut parcels = Vec::new();
    for y in (min_y..=max_y).rev() {
        let mut cx = min_x;
        while cx <= max_x {
            let ex = (cx + chunk_x - 1).min(max_x);
            let mut cz = min_z;
            while cz <= max_z {
                let ez = (cz + chunk_z - 1).min(max_z);
                let mut args = json!({"x": cx, "y": y, "z": cz, "x2": ex, "y2": y, "z2": ez, "floor_y": floor_y});
                if let Some(filter) = blocks.as_ref().filter(|v| v.is_array()) {
                    args["blocks"] = filter.clone();
                }
                parcels.push(("mc.clear_area".to_string(), args));
                if parcels.len() > MAX_PARCELS {
                    return Err("too_many_parcels");
                }
                cz = ez + 1;
            }
            cx = ex + 1;
        }
    }
    Ok(parcels)
}

pub(super) async fn run(
    program_name: &str,
    action: &Value,
    program: &Value,
    telemetry: &Shared,
    paused: &AtomicBool,
    fabric: Option<&Fabric>,
) -> Value {
    match program_name {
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
                steps.push((op.to_string(), args.clone()));
            }
            run_steps(
                steps,
                "build_plan_completed",
                action,
                telemetry,
                paused,
                fabric,
            )
            .await
        }
        "clear_area" => match slice_clear_area_parcels(&program["params"]) {
            Ok(steps) if steps.is_empty() => actor_outcome(
                "done",
                Some("area_cleared"),
                json!({"completed_steps": 0, "total_steps": 0, "completed_cells": 0}),
            ),
            Ok(steps) => run_steps(steps, "area_cleared", action, telemetry, paused, fabric).await,
            Err(code) => actor_outcome("rejected", Some(code), json!({"completed_steps": 0})),
        },
        "level_area" => run_level_area(&program["params"], action, telemetry, paused, fabric).await,
        _ => actor_outcome(
            "rejected",
            Some("unsupported_program"),
            json!({"program": program_name}),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::telemetry::Telemetry;
    use futures_util::{SinkExt, StreamExt};

    #[test]
    fn spatial_and_movement_ops_use_full_60s_deadline() {
        for op in [
            "mc.fill_area",
            "mc.clear_area",
            "mc.blueprint",
            "mc.collect",
            "mc.goto",
            "mc.place",
            "mc.dig",
        ] {
            assert_eq!(deadline_s(op), 60, "expected 60s deadline for {op}");
        }
        for op in ["mc.query", "mc.stop", "mc.follow"] {
            assert_eq!(deadline_s(op), 10, "expected 10s deadline for {op}");
        }
    }

    #[test]
    fn clear_area_parcels_sweep_top_down_within_96_cells() {
        let parcels = slice_clear_area_parcels(&json!({
            "x": 0, "y": 63, "z": 0, "x2": 15, "y2": 66, "z2": 15, "floor_y": 64
        }))
        .unwrap();
        // Only y=66 then y=65 are above floor_y=64; 16x16 = 256 cells -> 3 parcels per layer (16x6, 16x6, 16x4).
        assert_eq!(parcels.len(), 6);
        assert_eq!(parcels[0].1["y"], 66);
        assert_eq!(parcels[3].1["y"], 65);
        for (op, args) in &parcels {
            assert_eq!(op, "mc.clear_area");
            let dx = (args["x2"].as_i64().unwrap() - args["x"].as_i64().unwrap()).abs() + 1;
            let dy = (args["y2"].as_i64().unwrap() - args["y"].as_i64().unwrap()).abs() + 1;
            let dz = (args["z2"].as_i64().unwrap() - args["z"].as_i64().unwrap()).abs() + 1;
            assert!(dx * dy * dz <= 96);
        }
        assert!(
            slice_clear_area_parcels(
                &json!({"x": 0, "y": 64, "z": 0, "x2": 5, "y2": 64, "z2": 5, "floor_y": 64})
            )
            .unwrap()
            .is_empty()
        );
    }

    #[test]
    fn build_plan_executes_all_steps_via_fabric_with_60s_deadline() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                }).to_string().into())).await.unwrap();
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    tx_calls.send(req).unwrap();
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {"status": "done", "code": "placed", "evidence": {"completed": 4}}
                    }).to_string().into())).await.unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1"}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Build bench", "flight": {"id": "act_1", "superseded": false}}});
            }
            let action = json!({"id": "act_1"});
            let program = json!({"program": "build_plan", "params": {"steps": [
                {"op": "mc.place", "args": {"x": 1, "y": 77, "z": 1, "block": "minecraft:oak_log"}},
                {"op": "mc.fill_area", "args": {"x": 0, "y": 78, "z": 1, "x2": 2, "y2": 78, "z2": 1, "block": "minecraft:oak_planks"}}
            ]}});
            let outcome = run("build_plan", &action, &program, &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(outcome["source"], "actor");
            assert_eq!(outcome["result"]["status"], "done");
            assert_eq!(outcome["result"]["evidence"]["completed_steps"], 2);
            assert_eq!(outcome["result"]["evidence"]["completed_cells"], 8);
            let c1 = rx_calls.recv().await.unwrap();
            let c2 = rx_calls.recv().await.unwrap();
            assert_eq!(c1["method"], "mc.place");
            assert_eq!(c1["params"]["deadline_s"], 60);
            assert_eq!(c2["method"], "mc.fill_area");
            assert_eq!(c2["params"]["deadline_s"], 60);

            // Unsupported actor program returns structured actor rejection instead of transport uncertain.
            let rejected = run("unknown_program", &action, &json!({"program":"unknown_program","params":{}}), &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(rejected["source"], "actor");
            assert_eq!(rejected["result"]["status"], "rejected");
            assert_eq!(rejected["result"]["code"], "unsupported_program");

            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn build_plan_stops_on_step_failure_and_reports_partial_progress() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                }).to_string().into())).await.unwrap();
                let mut n = 0usize;
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    tx_calls.send(req).unwrap();
                    n += 1;
                    let result = if n == 1 {
                        json!({"status": "done", "code": "placed", "evidence": {"completed": 2}})
                    } else {
                        json!({"status": "timed_out", "code": "deadline", "evidence": {"completed": 0}})
                    };
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": id, "result": result
                    }).to_string().into())).await.unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1"}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Build bench", "flight": {"id": "act_1", "superseded": false}}});
            }
            let action = json!({"id": "act_1"});
            let program = json!({"program": "build_plan", "params": {"steps": [
                {"op": "mc.place", "args": {"x": 1, "y": 77, "z": 1, "block": "minecraft:oak_log"}},
                {"op": "mc.fill_area", "args": {"x": 0, "y": 78, "z": 1, "x2": 2, "y2": 78, "z2": 1, "block": "minecraft:oak_planks"}},
                {"op": "mc.place", "args": {"x": 0, "y": 79, "z": 1, "block": "minecraft:oak_planks"}}
            ]}});
            let outcome = run("build_plan", &action, &program, &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(outcome["source"], "actor");
            assert_eq!(outcome["result"]["status"], "timed_out");
            assert_eq!(outcome["result"]["code"], "deadline");
            assert_eq!(outcome["result"]["evidence"]["completed_steps"], 1);
            assert_eq!(outcome["result"]["evidence"]["failed_step"], 1);
            assert_eq!(outcome["result"]["evidence"]["total_steps"], 3);
            assert_eq!(outcome["result"]["evidence"]["completed_cells"], 2);
            assert!(rx_calls.recv().await.is_some());
            assert!(rx_calls.recv().await.is_some());
            assert!(rx_calls.try_recv().is_err(), "step 3 must not dispatch after step 2 fails");
            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn creative_sandbox_place_retries_once_after_goto_on_out_of_reach() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1", "data": {"capabilities": {"creative": true}}}]}
                }).to_string().into())).await.unwrap();
                let mut n = 0usize;
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    tx_calls.send(req).unwrap();
                    n += 1;
                    let result = if n == 1 {
                        json!({"status": "rejected", "code": "out_of_reach", "note": "block rule refused", "evidence": {}})
                    } else if n == 2 {
                        json!({"status": "done", "code": "arrived"})
                    } else {
                        json!({"status": "done", "code": "placed", "evidence": {"completed": 1}})
                    };
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": id, "result": result
                    }).to_string().into())).await.unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1", "data": {"capabilities": {"creative": true}}}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Build bench", "flight": {"id": "act_1", "superseded": false}}});
            }
            let action = json!({"id": "act_1"});
            let args = json!({"x": 248, "y": 77, "z": 8, "block": "minecraft:oak_log"});
            let outcome = call_with_approach(&fabric, "mc.place", &json!("h_1"), &args, &action["id"], &telemetry, &paused).await.unwrap();
            assert_eq!(outcome["result"]["status"], "done");
            let c1 = rx_calls.recv().await.unwrap();
            let c2 = rx_calls.recv().await.unwrap();
            let c3 = rx_calls.recv().await.unwrap();
            assert_eq!(c1["method"], "mc.place");
            assert_eq!(c2["method"], "mc.goto");
            assert_eq!(c2["params"]["args"], json!({"x": 248, "y": 79, "z": 8, "r": 1}));
            assert_eq!(c2["params"]["deadline_s"], 60);
            assert_eq!(c3["method"], "mc.place");
            assert_eq!(c3["params"]["args"], args);
            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn approach_target_respects_ceiling_and_world_border() {
        assert_eq!(
            approach_target("mc.place", &json!({"x": 10, "y": 318, "z": 5})),
            Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
        );
        assert_eq!(
            approach_target("mc.place", &json!({"x": -30_000_000, "y": 319, "z": 5})),
            Some(json!({"x": -29_999_998, "y": 319, "z": 5, "r": 1}))
        );
        assert_eq!(
            approach_target(
                "mc.blueprint",
                &json!({"x": 10, "y": 318, "z": 5, "size": {"x": 3, "y": 1, "z": 3}})
            ),
            Some(json!({"x": 8, "y": 318, "z": 5, "r": 1}))
        );
    }

    #[test]
    fn incomplete_done_code_and_failure_evidence_stay_bounded() {
        let benign = json!({"result": {"status": "done", "evidence": {"skipped": [{"code": "already_air"}, {"code": "filtered"}]}}});
        assert_eq!(
            incomplete_done_code(&benign, &benign["result"], &["already_air", "filtered"]),
            None
        );
        let claimed = json!({"result": {"status": "done", "evidence": {"skipped": [{"code": "not_in_claim"}]}}});
        assert_eq!(
            incomplete_done_code(&claimed, &claimed["result"], &["already_air", "filtered"])
                .as_deref(),
            Some("not_in_claim")
        );
        let trunc = json!({"truncated": true, "result": {"status": "done"}});
        assert_eq!(
            incomplete_done_code(&trunc, &trunc["result"], &["already_air", "filtered"]).as_deref(),
            Some("truncated")
        );

        let huge = json!({
            "status": "timed_out",
            "code": "deadline",
            "note": "n".repeat(10_000),
            "evidence": {
                "completed": 12,
                "changed": (0..96).map(|i| json!({"pos": {"x": i, "y": 70, "z": 0}, "to": "minecraft:stone"})).collect::<Vec<_>>()
            }
        });
        let outcome = actor_outcome(
            "timed_out",
            Some("deadline"),
            step_failure_evidence(1, 3, 1, "mc.fill_area", 12, &huge),
        );
        assert!(outcome.to_string().len() < 1024);
    }

    #[test]
    fn level_area_clears_hills_drains_water_fills_valleys_and_preserves_caves() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            // 3x1 columns (x=0,1,2; z=0), floor_y=64, y=62..65:
            // x=0: solid up to y=65 (hill top cleared at y=65, solid at y=64)
            // x=1: solid at y=64 over cave air at y=63 (must NOT be probed/filled below y=64)
            // x=2: water at y=64, air at y=63, solid at y=62 (must drain y=64 water, fill y=63 then y=64)
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                    "jsonrpc": "2.0", "id": "hello",
                    "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                }).to_string().into())).await.unwrap();
                let mut world: std::collections::BTreeMap<(i64, i64), &'static str> = [
                    ((0, 65), "minecraft:dirt"), ((0, 64), "minecraft:dirt"), ((0, 63), "minecraft:dirt"), ((0, 62), "minecraft:stone"),
                    ((1, 65), "minecraft:air"), ((1, 64), "minecraft:grass_block"), ((1, 63), "minecraft:cave_air"), ((1, 62), "minecraft:stone"),
                    ((2, 65), "minecraft:air"), ((2, 64), "minecraft:water"), ((2, 63), "minecraft:air"), ((2, 62), "minecraft:stone"),
                ].into_iter().collect();
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    let method = req["method"].as_str().unwrap_or("");
                    let args = &req["params"]["args"];
                    tx_calls.send(req.clone()).unwrap();
                    let (x1, x2) = (args["x"].as_i64().unwrap(), args["x2"].as_i64().unwrap());
                    let (y1, y2) = (args["y"].as_i64().unwrap(), args["y2"].as_i64().unwrap());
                    let mut changed = Vec::new();
                    let mut skipped = Vec::new();
                    let mut completed = 0u64;
                    if method == "mc.clear_area" {
                        let filter: Option<Vec<&str>> = args["blocks"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect());
                        for y in (y1.min(y2)..=y1.max(y2)).rev() {
                            for x in x1.min(x2)..=x1.max(x2) {
                                let b = *world.get(&(x, y)).unwrap_or(&"minecraft:air");
                                if matches!(b, "minecraft:air" | "minecraft:cave_air") {
                                    skipped.push(json!({"pos":{"x":x,"y":y,"z":0},"code":"already_air"}));
                                } else if filter.as_ref().is_some_and(|f| !f.contains(&b)) {
                                    skipped.push(json!({"pos":{"x":x,"y":y,"z":0},"code":"filtered"}));
                                } else {
                                    world.insert((x, y), "minecraft:air");
                                    changed.push(json!({"pos":{"x":x,"y":y,"z":0},"from":b,"to":"minecraft:air"}));
                                    completed += 1;
                                }
                            }
                        }
                    } else if method == "mc.fill_area" {
                        for y in y1.min(y2)..=y1.max(y2) {
                            for x in x1.min(x2)..=x1.max(x2) {
                                let b = *world.get(&(x, y)).unwrap_or(&"minecraft:air");
                                if matches!(b, "minecraft:air" | "minecraft:cave_air") {
                                    world.insert((x, y), "minecraft:dirt");
                                    changed.push(json!({"pos":{"x":x,"y":y,"z":0},"to":"minecraft:dirt"}));
                                    completed += 1;
                                } else {
                                    skipped.push(json!({"pos":{"x":x,"y":y,"z":0},"code":"occupied"}));
                                }
                            }
                        }
                    }
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": id,
                        "result": {"status": "done", "code": if method == "mc.clear_area" { "area_cleared" } else { "area_filled" }, "evidence": {"changed": changed, "skipped": skipped, "completed": completed}}
                    }).to_string().into())).await.unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1"}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Flatten area", "flight": {"id": "act_1", "superseded": false}}});
            }
            let action = json!({"id": "act_1"});
            let program = json!({
                "program": "level_area",
                "params": {"x": 0, "y": 62, "z": 0, "x2": 2, "y2": 65, "z2": 0, "floor_y": 64}
            });
            let outcome = run("level_area", &action, &program, &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(outcome["source"], "actor");
            assert_eq!(outcome["result"]["status"], "done", "{outcome}");
            assert_eq!(outcome["result"]["code"], "area_leveled");

            let mut recorded = Vec::new();
            while let Ok(call) = rx_calls.try_recv() {
                recorded.push((call["method"].as_str().unwrap().to_string(), call["params"]["args"].clone()));
            }
            // Step 1: clear hill y=65; Step 2: drain/probe y=64 [0..2], then only col x=2 at y=63 and y=62; Step 3: fill x=2 at y=63 then y=64 bottom-up.
            assert_eq!(recorded.len(), 6, "{recorded:?}");
            assert_eq!(recorded[0].0, "mc.clear_area");
            assert_eq!(recorded[0].1["y"], 65);
            assert_eq!(recorded[1].0, "mc.clear_area");
            assert_eq!(recorded[1].1["y"], 64);
            assert_eq!(recorded[2].1, json!({"x":2,"y":63,"z":0,"x2":2,"y2":63,"z2":0,"floor_y":62,"blocks":["minecraft:water"]}));
            assert_eq!(recorded[3].1, json!({"x":2,"y":62,"z":0,"x2":2,"y2":62,"z2":0,"floor_y":61,"blocks":["minecraft:water"]}));
            assert_eq!(recorded[4].0, "mc.fill_area");
            assert_eq!(recorded[4].1, json!({"x":2,"y":63,"z":0,"x2":2,"y2":63,"z2":0,"block":"minecraft:dirt"}));
            assert_eq!(recorded[5].0, "mc.fill_area");
            assert_eq!(recorded[5].1, json!({"x":2,"y":64,"z":0,"x2":2,"y2":64,"z2":0,"block":"minecraft:dirt"}));

            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn level_area_bounds_and_50x50_hill_parcels() {
        assert_eq!(
            parse_level_spec(
                &json!({"x": 0, "y": -2048, "z": 0, "x2": 1, "y2": 64, "z2": 1, "floor_y": 64})
            ),
            Err("invalid_region")
        );
        assert_eq!(
            parse_level_spec(
                &json!({"x": i64::MIN, "y": 60, "z": 0, "x2": i64::MAX, "y2": 64, "z2": 0, "floor_y": 64})
            ),
            Err("invalid_region")
        );
        assert_eq!(
            parse_level_spec(
                &json!({"x": 0, "y": 60, "z": 0, "x2": 1, "y2": 64, "z2": 1, "floor_y": 64, "fill_block": null})
            ),
            Err("invalid_block")
        );
        assert_eq!(
            parse_level_spec(
                &json!({"x": 0, "y": 60, "z": 0, "x2": 1, "y2": 64, "z2": 1, "floor_y": 64, "fill_block": "Bad:Block!"})
            ),
            Err("invalid_block")
        );
        assert_eq!(
            parse_level_spec(
                &json!({"x": 0, "y": 60, "z": 0, "x2": 49, "y2": 80, "z2": 49, "floor_y": 79})
            ),
            Err("invalid_region")
        );
        let hill = parse_level_spec(
            &json!({"x": 0, "y": 63, "z": 0, "x2": 49, "y2": 146, "z2": 49, "floor_y": 64}),
        )
        .unwrap();
        let clear = slice_clear_area_parcels(&json!({
            "x": hill.min_x, "y": hill.min_y, "z": hill.min_z,
            "x2": hill.max_x, "y2": hill.max_y, "z2": hill.max_z,
            "floor_y": hill.floor_y
        }))
        .unwrap();
        assert!(
            clear.len() < 3000,
            "unexpected parcel count: {}",
            clear.len()
        );
    }

    #[test]
    fn level_area_redrains_water_inflow_and_surfaces_solid_occupied() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        for solid_block in [false, true] {
            rt.block_on(async {
                let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
                let url = format!("ws://{}", listener.local_addr().unwrap());
                let server = tokio::spawn(async move {
                    let (tcp, _) = listener.accept().await.unwrap();
                    let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                    let _ = ws.next().await.unwrap().unwrap();
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                        "jsonrpc": "2.0", "id": "hello",
                        "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                    }).to_string().into())).await.unwrap();
                    let mut fill_seen = 0u32;
                    let mut drained_again = false;
                    while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) = ws.next().await {
                        let req: Value = serde_json::from_str(&txt).unwrap();
                        let id = req["id"].clone();
                        let method = req["method"].as_str().unwrap_or("");
                        let result = if method == "mc.clear_area" {
                            if fill_seen > 0 && !solid_block {
                                drained_again = true;
                                json!({"status":"done","code":"area_cleared","evidence":{"changed":[{"pos":{"x":0,"y":64,"z":0},"from":"minecraft:water","to":"minecraft:air"}],"skipped":[],"completed":1}})
                            } else if fill_seen > 0 && solid_block {
                                json!({"status":"done","code":"area_cleared","evidence":{"changed":[],"skipped":[{"pos":{"x":0,"y":64,"z":0},"code":"filtered"}],"completed":0}})
                            } else {
                                json!({"status":"done","code":"area_cleared","evidence":{"changed":[{"pos":{"x":0,"y":64,"z":0},"from":"minecraft:water","to":"minecraft:air"}],"skipped":[],"completed":1}})
                            }
                        } else {
                            fill_seen += 1;
                            if drained_again {
                                json!({"status":"done","code":"area_filled","evidence":{"changed":[{"pos":{"x":0,"y":64,"z":0},"to":"minecraft:dirt"}],"skipped":[],"completed":1}})
                            } else {
                                json!({"status":"done","code":"area_filled","evidence":{"changed":[],"skipped":[{"pos":{"x":0,"y":64,"z":0},"code":"occupied"}],"completed":0}})
                            }
                        };
                        ws.send(tokio_tungstenite::tungstenite::Message::Text(json!({
                            "jsonrpc": "2.0", "id": id, "result": result
                        }).to_string().into())).await.unwrap();
                    }
                });
                let tmp = tempfile::tempdir().unwrap();
                let telemetry = Telemetry::open(tmp.path()).unwrap();
                let paused = Arc::new(AtomicBool::new(false));
                let (events_tx, _) = tokio::sync::broadcast::channel(16);
                let fabric = Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone()).await.unwrap();
                {
                    let mut t = telemetry.lock().unwrap();
                    t.connected = true;
                    t.session = json!("sess_1");
                    t.bodies = json!([{"body": "h_1"}]);
                    t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                    t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                    t.product = json!({"active": {"correlation": "corr_1", "intent": "Flatten", "flight": {"id": "act_1", "superseded": false}}});
                }
                let action = json!({"id": "act_1"});
                let program = json!({"program": "level_area", "params": {"x": 0, "y": 64, "z": 0, "x2": 0, "y2": 64, "z2": 0, "floor_y": 64}});
                let outcome = run("level_area", &action, &program, &telemetry, &paused, Some(&fabric)).await;
                if solid_block {
                    assert_eq!(outcome["result"]["status"], "needs_help", "{outcome}");
                    assert_eq!(outcome["result"]["code"], "occupied");
                } else {
                    assert_eq!(outcome["result"]["status"], "done", "{outcome}");
                    assert_eq!(outcome["result"]["code"], "area_leveled");
                }
                drop(fabric);
                server.abort();
            });
        }
    }
}
