//! Native actor program runners (`build_plan`, `clear_area`, `level_area`) and bounded Fabric step execution.
use super::approach::call_with_approach;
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
    json!({"source": "actor", "result": result})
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

pub(super) async fn dispatch_checked_step(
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
    let mut attempt = 0u8;
    let receipt = loop {
        let Some(body) = authorized_body(telemetry, paused, &action["id"], None) else {
            return Err(actor_outcome(
                "cancelled",
                Some("stopped"),
                json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
            ));
        };
        let result =
            call_with_approach(fabric, op, &body, args, &action["id"], telemetry, paused).await;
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
    let (chunk_x, chunk_z) = best_parcel_dims(span_x, span_z, parcel_cap);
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
                if parcels.len() > MAX_AREA_PARCELS {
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
                match op {
                    "mc.clear_area" => match slice_clear_area_parcels(args) {
                        Ok(parcels) => steps.extend(parcels),
                        Err(code) => {
                            return actor_outcome(
                                "rejected",
                                Some(code),
                                json!({"completed_steps": 0}),
                            );
                        }
                    },
                    "mc.fill_area" => match slice_fill_area_parcels(args) {
                        Ok(parcels) => steps.extend(parcels),
                        Err(code) => {
                            return actor_outcome(
                                "rejected",
                                Some(code),
                                json!({"completed_steps": 0}),
                            );
                        }
                    },
                    _ => steps.push((op.to_string(), args.clone())),
                }
                if steps.len() > MAX_BUILD_PARCELS {
                    return actor_outcome(
                        "rejected",
                        Some("too_many_parcels"),
                        json!({"completed_steps": 0}),
                    );
                }
            }
            if steps.is_empty() {
                return actor_outcome(
                    "done",
                    Some("build_plan_completed"),
                    json!({"completed_steps": 0, "total_steps": 0, "completed_cells": 0}),
                );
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
    fn slice_fill_area_parcels_hollow_large_box_is_disjoint_bottom_up_and_bounded() {
        let params = json!({"x": -3, "y": 90, "z": 20, "x2": 11, "y2": 94, "z2": 30, "block": "minecraft:oak_planks", "hollow": true});
        let parcels = slice_fill_area_parcels(&params).unwrap();
        let mut counts = std::collections::BTreeMap::<(i64, i64, i64), usize>::new();
        let mut prev_min_y = i64::MIN;
        for (op, p) in &parcels {
            assert_eq!(op, "mc.fill_area");
            assert!(p.get("hollow").is_none());
            let (x0, x1) = (p["x"].as_i64().unwrap(), p["x2"].as_i64().unwrap());
            let (y0, y1) = (p["y"].as_i64().unwrap(), p["y2"].as_i64().unwrap());
            let (z0, z1) = (p["z"].as_i64().unwrap(), p["z2"].as_i64().unwrap());
            assert!(y0 >= prev_min_y, "must stay bottom-up: {y0} < {prev_min_y}");
            prev_min_y = y0;
            assert!((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= 96);
            for x in x0..=x1 {
                for y in y0..=y1 {
                    for z in z0..=z1 {
                        *counts.entry((x, y, z)).or_default() += 1;
                    }
                }
            }
        }
        for x in -3..=11 {
            for y in 90..=94 {
                for z in 20..=30 {
                    let on_shell = x == -3 || x == 11 || y == 90 || y == 94 || z == 20 || z == 30;
                    assert_eq!(
                        counts.get(&(x, y, z)).copied().unwrap_or(0),
                        usize::from(on_shell),
                        "({x},{y},{z})"
                    );
                }
            }
        }
        // Degenerate 2-thick hollow box (span == 2 on every axis >96 only if larger, test 2x2x30).
        let thin = slice_fill_area_parcels(&json!({"x": 0, "y": 64, "z": 0, "x2": 1, "y2": 66, "z2": 29, "block": "minecraft:stone", "hollow": true})).unwrap();
        let mut thin_seen = std::collections::BTreeSet::new();
        for (_, p) in &thin {
            for x in p["x"].as_i64().unwrap()..=p["x2"].as_i64().unwrap() {
                for y in p["y"].as_i64().unwrap()..=p["y2"].as_i64().unwrap() {
                    for z in p["z"].as_i64().unwrap()..=p["z2"].as_i64().unwrap() {
                        assert!(thin_seen.insert((x, y, z)));
                    }
                }
            }
        }
        assert_eq!(thin_seen.len(), 2 * 3 * 30);
    }

    #[test]
    fn build_plan_expands_clear_area_and_oversized_fill_area_parcels() {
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
                        "result": {"status": "done", "code": "ok", "evidence": {"completed": 1}}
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
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Build", "flight": {"id": "act_1", "superseded": false}}});
            }
            let program = json!({"program": "build_plan", "params": {"steps": [
                {"op": "mc.clear_area", "args": {"x": 0, "y": 64, "z": 0, "x2": 14, "y2": 65, "z2": 10, "floor_y": 64}},
                {"op": "mc.fill_area", "args": {"x": 0, "y": 65, "z": 0, "x2": 14, "y2": 65, "z2": 10, "block": "minecraft:stone_bricks"}}
            ]}});
            let outcome = run("build_plan", &json!({"id": "act_1"}), &program, &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(outcome["result"]["status"], "done");
            let mut ops = Vec::new();
            while let Ok(c) = rx_calls.try_recv() { ops.push(c["method"].as_str().unwrap().to_string()); }
            assert_eq!(ops.len(), 4, "2 clear parcels + 2 fill parcels for 15x11");
            assert_eq!(ops[0], "mc.clear_area");
            assert_eq!(ops[1], "mc.clear_area");
            assert_eq!(ops[2], "mc.fill_area");
            assert_eq!(ops[3], "mc.fill_area");
            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn fenced_superseded_dispatch_returns_cancelled_without_wire_send() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let (tx_calls, mut rx_calls) = tokio::sync::mpsc::unbounded_channel::<Value>();
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(
                    json!({
                        "jsonrpc": "2.0", "id": "hello",
                        "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                    })
                    .to_string()
                    .into(),
                ))
                .await
                .unwrap();
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) =
                    ws.next().await
                {
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    tx_calls.send(req).unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric =
                Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone())
                    .await
                    .unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1"}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Follow me.", "flight": {"id": "act_1", "superseded": true}}});
            }
            let err = fabric
                .call(
                    "mc.place".into(),
                    json!({"body": "h_1", "args": {"x": 0, "y": 70, "z": 0, "block": "minecraft:stone"}, "_product_action": "act_1"}),
                )
                .await
                .unwrap_err();
            assert!(super::super::is_superseded_dispatch(&err));
            assert!(
                rx_calls.try_recv().is_err(),
                "superseded dispatch must fence before sending a websocket frame"
            );
            drop(fabric);
            server.abort();
        });
    }

    #[test]
    fn clear_area_2000_cell_cap_reduces_50x50_layer_to_two_parcels() {
        let parcels = slice_clear_area_parcels_with_cap(
            &json!({"x": 0, "y": 86, "z": 0, "x2": 49, "y2": 87, "z2": 49, "floor_y": 86}),
            2000,
        )
        .unwrap();
        assert_eq!(parcels.len(), 2);
        for (_, args) in &parcels {
            let dx = (args["x2"].as_i64().unwrap() - args["x"].as_i64().unwrap()).abs() + 1;
            let dz = (args["z2"].as_i64().unwrap() - args["z"].as_i64().unwrap()).abs() + 1;
            assert!(dx * dz <= 2000, "parcel cells={} > 2000", dx * dz);
        }
        let (fill_x, fill_z) = best_parcel_dims(50, 50, MAX_PARCEL_CELLS);
        assert!(fill_x * fill_z <= MAX_PARCEL_CELLS);
    }

    #[test]
    fn dispatch_checked_step_retries_after_rate_limited_without_aborting() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("ws://{}", listener.local_addr().unwrap());
            let server = tokio::spawn(async move {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
                let _ = ws.next().await.unwrap().unwrap();
                ws.send(tokio_tungstenite::tungstenite::Message::Text(
                    json!({
                        "jsonrpc": "2.0", "id": "hello",
                        "result": {"session": "sess_1", "bodies": [{"body": "h_1"}]}
                    })
                    .to_string()
                    .into(),
                ))
                .await
                .unwrap();
                let mut calls = 0usize;
                while let Some(Ok(tokio_tungstenite::tungstenite::Message::Text(txt))) =
                    ws.next().await
                {
                    calls += 1;
                    let req: Value = serde_json::from_str(&txt).unwrap();
                    let id = req["id"].clone();
                    let result = if calls == 1 {
                        json!({"status": "rejected", "code": "rate_limited", "evidence": {"retry_after_ms": 10}})
                    } else {
                        json!({"status": "done", "code": "area_cleared", "evidence": {"completed": 3}})
                    };
                    ws.send(tokio_tungstenite::tungstenite::Message::Text(
                        json!({"jsonrpc": "2.0", "id": id, "result": result})
                            .to_string()
                            .into(),
                    ))
                    .await
                    .unwrap();
                }
            });
            let tmp = tempfile::tempdir().unwrap();
            let telemetry = Telemetry::open(tmp.path()).unwrap();
            let paused = Arc::new(AtomicBool::new(false));
            let (events_tx, _) = tokio::sync::broadcast::channel(16);
            let fabric =
                Fabric::connect(&url, "secret".into(), events_tx, telemetry.clone(), paused.clone())
                    .await
                    .unwrap();
            {
                let mut t = telemetry.lock().unwrap();
                t.connected = true;
                t.session = json!("sess_1");
                t.bodies = json!([{"body": "h_1"}]);
                t.state = json!({"body": "h_1", "data": {"owner": {"online": true, "player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}}});
                t.binding = json!({"turn": "corr_1", "body": "h_1", "session": "sess_1", "owner": {"player": "p1", "stop_epoch": 1, "presence_epoch": 1, "delegation_epoch": "d1"}});
                t.product = json!({"active": {"correlation": "corr_1", "intent": "Clear.", "flight": {"id": "act_1", "superseded": false}}});
            }
            let (inner, cells) = dispatch_checked_step(
                "mc.clear_area",
                &json!({"x": 0, "y": 86, "z": 0, "x2": 1, "y2": 86, "z2": 1, "floor_y": 85}),
                0,
                0,
                1,
                0,
                &["already_air", "filtered"],
                &json!({"id": "act_1"}),
                &telemetry,
                &paused,
                &fabric,
            )
            .await
            .expect("rate_limited should backoff and succeed");
            assert_eq!(inner["code"], "area_cleared");
            assert_eq!(cells, 3);
            drop(fabric);
            server.abort();
        });
    }
}
