//! Native `level_area` actor: clears hills above `floor_y`, drains exposed air/water
//! columns descending to intact solids (preserving buried caves), and fills valleys bottom-up.
use super::program::{SkippedWork, actor_outcome, dispatch_checked_step, slice_clear_area_parcels};
use super::{AtomicBool, Fabric, Shared, Value, json};
use std::collections::BTreeSet;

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

fn mark_cell(spec: &LevelSpec, depth: usize, pos: &Value, flag: &mut [bool], val: bool) {
    if let (Some(cx), Some(cz)) = (pos["x"].as_i64(), pos["z"].as_i64()) {
        if cx >= spec.min_x && cx <= spec.max_x && cz >= spec.min_z && cz <= spec.max_z {
            let idx = (cx - spec.min_x) as usize * depth + (cz - spec.min_z) as usize;
            flag[idx] = val;
        }
    }
}

pub(super) async fn run(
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
    let mut attempted = 0usize;
    let mut skipped = SkippedWork::default();
    let mut total_steps = clear_steps.len();
    let mut cells_changed = 0u64;
    for (op, args) in clear_steps {
        match dispatch_checked_step(
            &op,
            &args,
            attempted,
            completed,
            total_steps,
            cells_changed,
            &["already_air", "filtered"],
            &BTreeSet::new(),
            action,
            telemetry,
            paused,
            fabric,
        )
        .await
        {
            Ok((inner, next_cells)) => {
                attempted += 1;
                cells_changed = next_cells;
                if !skipped.observe(&inner, &op, &args) {
                    completed += 1;
                }
            }
            Err(outcome) => return skipped.finish(outcome),
        }
    }

    let clear_cap = super::program::max_clear_parcel_cells() as usize;
    let fill_cap = super::program::max_fill_parcel_cells() as usize;
    let width = (spec.max_x - spec.min_x + 1) as usize;
    let depth = (spec.max_z - spec.min_z + 1) as usize;
    let mut active = vec![true; width * depth];
    let mut gap_layers: Vec<(i64, Vec<bool>)> = Vec::new();
    for y in (spec.min_y..=spec.floor_y).rev() {
        if !active.iter().any(|&a| a) {
            break;
        }
        let rects = slice_layer_rects(&active, width, depth, spec.min_x, spec.min_z, clear_cap);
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
                attempted,
                completed,
                total_steps,
                cells_changed,
                &["already_air", "filtered", "skip_zero_clear_reach"],
                &BTreeSet::new(),
                action,
                telemetry,
                paused,
                fabric,
            )
            .await
            {
                Ok((inner, next_cells)) => {
                    attempted += 1;
                    cells_changed = next_cells;
                    if skipped.observe(&inner, "mc.clear_area", &args) {
                        // Unknown/blocked columns must not be drilled deeper or filled.
                        for x in rx1..=rx2 {
                            for z in rz1..=rz2 {
                                mark_cell(&spec, depth, &json!({"x":x,"z":z}), &mut active, false);
                            }
                        }
                        continue;
                    }
                    completed += 1;
                    inner
                }
                Err(outcome) => return skipped.finish(outcome),
            };
            for row in inner["evidence"]["changed"]
                .as_array()
                .into_iter()
                .flatten()
            {
                mark_cell(&spec, depth, &row["pos"], &mut layer_gaps, true);
            }
            for row in inner["evidence"]["skipped"]
                .as_array()
                .into_iter()
                .flatten()
            {
                match row["code"].as_str() {
                    Some("already_air") => {
                        mark_cell(&spec, depth, &row["pos"], &mut layer_gaps, true)
                    }
                    Some("filtered") => mark_cell(&spec, depth, &row["pos"], &mut active, false),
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
            slice_layer_rects(&layer_gaps, width, depth, spec.min_x, spec.min_z, fill_cap);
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
                    attempted,
                    completed,
                    total_steps,
                    cells_changed,
                    &["occupied", "already_placed"],
                    &BTreeSet::new(),
                    action,
                    telemetry,
                    paused,
                    fabric,
                )
                .await
                {
                    Ok((inner, next_cells)) => {
                        attempted += 1;
                        cells_changed = next_cells;
                        if skipped.observe(&inner, "mc.fill_area", &args) {
                            continue;
                        }
                        completed += 1;
                        inner
                    }
                    Err(outcome) => return skipped.finish(outcome),
                };
                for row in inner["evidence"]["skipped"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    if row["code"].as_str() == Some("occupied") {
                        mark_cell(&spec, depth, &row["pos"], &mut refilled_mask, true);
                        has_occupied = true;
                    }
                }
            }
            if !has_occupied {
                break;
            }
            if retries >= 2 {
                return skipped.finish(actor_outcome(
                    "needs_help",
                    Some("occupied"),
                    json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
                ));
            }
            retries += 1;
            let drain_rects = slice_layer_rects(
                &refilled_mask,
                width,
                depth,
                spec.min_x,
                spec.min_z,
                clear_cap,
            );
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
                    attempted,
                    completed,
                    total_steps,
                    cells_changed,
                    &["already_air", "filtered"],
                    &BTreeSet::new(),
                    action,
                    telemetry,
                    paused,
                    fabric,
                )
                .await
                {
                    Ok((inner, next_cells)) => {
                        attempted += 1;
                        cells_changed = next_cells;
                        if skipped.observe(&inner, "mc.clear_area", &args) {
                            continue;
                        }
                        completed += 1;
                        inner
                    }
                    Err(outcome) => return skipped.finish(outcome),
                };
                for row in inner["evidence"]["changed"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    mark_cell(&spec, depth, &row["pos"], &mut drained_mask, true);
                }
                for row in inner["evidence"]["skipped"]
                    .as_array()
                    .into_iter()
                    .flatten()
                {
                    match row["code"].as_str() {
                        Some("already_air") => {
                            mark_cell(&spec, depth, &row["pos"], &mut drained_mask, true)
                        }
                        Some("filtered") => {
                            return skipped.finish(actor_outcome(
                                "needs_help",
                                Some("occupied"),
                                json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
                            ));
                        }
                        _ => {}
                    }
                }
            }
            pending_rects = slice_layer_rects(
                &drained_mask,
                width,
                depth,
                spec.min_x,
                spec.min_z,
                fill_cap,
            );
        }
    }

    skipped.finish(actor_outcome(
        "done",
        Some("area_leveled"),
        json!({"completed_steps": completed, "total_steps": total_steps, "completed_cells": cells_changed}),
    ))
}

#[cfg(test)]
mod tests {
    use super::super::Arc;
    use super::*;
    use crate::telemetry::Telemetry;
    use futures_util::{SinkExt, StreamExt};

    #[test]
    fn level_area_clears_hills_drains_water_fills_valleys_and_preserves_caves() {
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
            let params = json!({"x": 0, "y": 62, "z": 0, "x2": 2, "y2": 65, "z2": 0, "floor_y": 64});
            let outcome = run(&params, &action, &telemetry, &paused, Some(&fabric)).await;
            assert_eq!(outcome["source"], "actor");
            assert_eq!(outcome["result"]["status"], "done", "{outcome}");
            assert_eq!(outcome["result"]["code"], "area_leveled");

            let mut recorded = Vec::new();
            while let Ok(call) = rx_calls.try_recv() {
                recorded.push((call["method"].as_str().unwrap().to_string(), call["params"]["args"].clone()));
            }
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
                let params = json!({"x": 0, "y": 64, "z": 0, "x2": 0, "y2": 64, "z2": 0, "floor_y": 64});
                let outcome = run(&params, &action, &telemetry, &paused, Some(&fabric)).await;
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
