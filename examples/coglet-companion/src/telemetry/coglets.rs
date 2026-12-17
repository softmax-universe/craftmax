//! Read-only canonical 7-Coglet array projection for Flightdeck and Pip Observer.
use super::{
    Telemetry,
    intentions::{
        clean_goal_text, clip, humanize_op, parse_args, parse_receipt_summary, sanitize_s8,
        strip_mc,
    },
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

fn compact_job(job: &Value) -> Value {
    if job.is_null() || !job.is_object() {
        return Value::Null;
    }
    let receipts = job["receipts"].as_array();
    let recent_receipts: Vec<Value> = receipts
        .into_iter()
        .flatten()
        .rev()
        .take(8)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|r| parse_receipt_summary(r.as_str().unwrap_or_default()))
        .collect();
    let queue: Vec<Value> = job["queue"]
        .as_array()
        .into_iter()
        .flatten()
        .take(32)
        .map(|q| {
            let op = q["op"].as_str().unwrap_or("step");
            json!({"op": op, "summary": humanize_op(op, &parse_args(&q["args_json"]))})
        })
        .collect();
    let validation_errors: Vec<Value> = job["validation_errors"]
        .as_array()
        .into_iter()
        .flatten()
        .take(6)
        .map(|e| {
            json!({
                "code": sanitize_s8(e["code"].as_str().unwrap_or("invalid_plan")),
                "reason": sanitize_s8(&clip(e["reason"].as_str().unwrap_or_default(), 240)),
            })
        })
        .collect();
    let flight = if job["flight"].is_object() {
        let op = job["flight"]["op"].as_str().unwrap_or("mc.act");
        json!({
            "id": job["flight"]["id"],
            "op": op,
            "summary": humanize_op(op, &parse_args(&job["flight"]["args_json"])),
            "superseded": job["flight"]["superseded"] == true,
        })
    } else {
        Value::Null
    };
    let verify = if job["build_plan"]["kind"] == "blueprint_plan" {
        json!({
            "total": job["build_plan"]["verify"]["total"],
            "correct": job["build_plan"]["verify"]["correct"],
            "done": job["build_plan"]["verify"]["done"],
            "missing_count": job["build_plan"]["verify"]["missing"].as_array().map_or(0, Vec::len),
            "wrong_count": job["build_plan"]["verify"]["wrong"].as_array().map_or(0, Vec::len),
            "unverified_count": job["build_plan"]["verify"]["unknown"].as_array().map_or(0, Vec::len),
        })
    } else {
        Value::Null
    };
    json!({
        "correlation": job["correlation"],
        "intent": clean_goal_text(job["intent"].as_str().unwrap_or_default()),
        "active_request": clean_goal_text(job["active_request"].as_str().unwrap_or_default()),
        "play_profile": job["play_profile"],
        "rounds": job["rounds"].as_u64().unwrap_or(0),
        "model_errors": job["model_errors"].as_u64().unwrap_or(0),
        "validation_errors": validation_errors,
        "model_pending": !job["model"].is_null(),
        "model_request_id": job["model"],
        "concierge_acked": !job["concierge_reply"].is_null(),
        "flight": flight,
        "queue_len": job["queue"].as_array().map_or(0, Vec::len),
        "queue": queue,
        "receipts_count": receipts.map_or(0, Vec::len),
        "recent_receipts": recent_receipts,
        "has_build_plan": !job["build_plan"].is_null(),
        "blueprint_verify": verify,
        "start_pos": job["start_pos"],
        "last_reply": job["last_reply"].as_str().map(sanitize_s8),
    })
}

fn coworld_detail(t: &Telemetry) -> Value {
    let roster: Vec<Value> = if t.connected {
        t.bodies
            .as_array()
            .into_iter()
            .flatten()
            .take(16)
            .map(|b| {
                json!({
                    "body": b["body"],
                    "name": b["data"]["name"],
                    "kind": b["data"]["kind"],
                    "moves": b["data"]["capabilities"]["moves"],
                })
            })
            .collect()
    } else {
        Vec::new()
    };
    let selected_id = if t.connected {
        t.selected.as_str()
    } else {
        None
    };
    let roster_entry = selected_id.and_then(|id| {
        t.bodies
            .as_array()
            .and_then(|arr| arr.iter().find(|b| b["body"].as_str() == Some(id)))
    });
    let st_data = if t.connected {
        &t.state["data"]
    } else {
        &Value::Null
    };
    let pos = if st_data["pos"].is_object() {
        st_data["pos"].clone()
    } else if st_data["position"].is_object() {
        st_data["position"].clone()
    } else {
        roster_entry
            .and_then(|r| {
                r.pointer("/data/pos")
                    .or_else(|| r.pointer("/data/position"))
            })
            .cloned()
            .unwrap_or(Value::Null)
    };
    let ops = st_data
        .pointer("/capabilities/ops")
        .or_else(|| roster_entry.and_then(|r| r.pointer("/data/capabilities/ops")))
        .and_then(Value::as_array)
        .map(|a| a.iter().take(32).cloned().collect::<Vec<_>>())
        .unwrap_or_default();
    let owner_src = if st_data["owner"].is_object() {
        &st_data["owner"]
    } else {
        roster_entry
            .and_then(|r| r.pointer("/data/owner"))
            .unwrap_or(&Value::Null)
    };
    let looking_at = owner_src
        .pointer("/snapshot/looking_at")
        .or_else(|| owner_src.get("looking_at"))
        .cloned()
        .unwrap_or(Value::Null);

    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut local_slice: Vec<Value> = Vec::new();
    let ref_y = pos["y"].as_f64().map(|v| v.floor() as i64);
    let cells_iter = st_data["scan"]
        .as_array()
        .or_else(|| st_data["near"].as_array())
        .into_iter()
        .flatten();
    let mut scan_count = 0usize;
    for cell in cells_iter {
        scan_count += 1;
        let Some(block) = cell["block"].as_str() else {
            continue;
        };
        if matches!(
            block,
            "minecraft:air" | "minecraft:cave_air" | "minecraft:void_air"
        ) {
            continue;
        }
        *counts.entry(strip_mc(block).to_owned()).or_insert(0) += 1;
        if local_slice.len() < 96 {
            let cx = cell["pos"]["x"].as_i64().or_else(|| cell["x"].as_i64());
            let cy = cell["pos"]["y"].as_i64().or_else(|| cell["y"].as_i64());
            let cz = cell["pos"]["z"].as_i64().or_else(|| cell["z"].as_i64());
            if let (Some(x), Some(y), Some(z)) = (cx, cy, cz)
                && ref_y.is_none_or(|ry| (y - ry).abs() <= 2)
            {
                local_slice.push(json!({"x": x, "y": y, "z": z, "block": strip_mc(block)}));
            }
        }
    }
    let mut sorted_blocks: Vec<(String, usize)> = counts.into_iter().collect();
    sorted_blocks.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let block_counts: Vec<Value> = sorted_blocks
        .into_iter()
        .take(12)
        .map(|(block, count)| json!({"block": block, "count": count}))
        .collect();
    let entities: Vec<Value> = st_data["entities"]
        .as_array()
        .into_iter()
        .flatten()
        .take(12)
        .map(|e| {
            json!({
                "kind": e["type"].as_str().or_else(|| e["kind"].as_str()).map(strip_mc),
                "name": e["name"],
                "pos": if e["pos"].is_object() { e["pos"].clone() } else { e["position"].clone() },
            })
        })
        .collect();
    let inventory: Vec<Value> = st_data["inventory"]
        .as_array()
        .into_iter()
        .flatten()
        .take(16)
        .map(|item| {
            json!({
                "item": item["item"].as_str().or_else(|| item["id"].as_str()).map(strip_mc),
                "count": item["count"],
            })
        })
        .collect();

    json!({
        "connected": t.connected,
        "session": if t.connected { t.session.clone() } else { Value::Null },
        "selected_body": if t.connected { t.selected.clone() } else { Value::Null },
        "roster_count": roster.len(),
        "roster": roster,
        "body": if selected_id.is_some() {
            json!({
                "id": selected_id,
                "name": st_data["name"].as_str().or_else(|| roster_entry.and_then(|r| r["data"]["name"].as_str())),
                "kind": st_data["kind"].as_str().or_else(|| roster_entry.and_then(|r| r["data"]["kind"].as_str())),
                "moves": st_data.pointer("/capabilities/moves").or_else(|| roster_entry.and_then(|r| r.pointer("/data/capabilities/moves"))),
                "pos": pos,
                "hp": st_data["hp"],
                "inventory": inventory,
                "ops": ops,
            })
        } else {
            Value::Null
        },
        "owner": {
            "online": owner_src["online"] == true,
            "data_class": owner_src["data_class"],
            "away_work": owner_src["away_work"],
            "looking_at": looking_at,
        },
        "nearby": {
            "scan_count": scan_count,
            "block_counts": block_counts,
            "entities": entities,
            "local_slice": local_slice,
        },
        "standby_receiver": {
            "wal_present": t.wal_meta.coworld.present,
            "wal_bytes": t.wal_meta.coworld.bytes,
        },
    })
}

pub(crate) fn coglets_array(t: &Telemetry, factory_tasks: &Value) -> Value {
    let active = compact_job(&t.product["active"]);
    let settled = compact_job(&t.product["settled"]);
    let raw_goal = t.product["goal"].as_str().map(clean_goal_text);
    let surprises: Vec<Value> = t.product["surprises"]
        .as_array()
        .into_iter()
        .flatten()
        .take(8)
        .filter_map(|s| s.as_str().map(|txt| json!(sanitize_s8(txt))))
        .collect();
    let learned: Vec<Value> = t.product["learned"]
        .as_array()
        .into_iter()
        .flatten()
        .take(16)
        .map(|r| {
            json!({
                "id": r["id"],
                "title": r["title"].as_str().or_else(|| r["id"].as_str()).map(sanitize_s8),
                "steps_count": r["steps"].as_array().map_or(0, Vec::len),
            })
        })
        .collect();
    let recent_requests: Vec<Value> = t.product["recent_requests"]
        .as_array()
        .into_iter()
        .flatten()
        .take(12)
        .filter_map(|r| r.as_str().map(|s| json!(clean_goal_text(s))))
        .collect();

    let receipts_source = t.product["active"]["receipts"]
        .as_array()
        .filter(|a| !a.is_empty())
        .or_else(|| {
            t.product["goal_receipts"]
                .as_array()
                .filter(|a| !a.is_empty())
        })
        .or_else(|| t.product["settled"]["receipts"].as_array());
    let goal_receipts: Vec<Value> = receipts_source
        .into_iter()
        .flatten()
        .rev()
        .take(12)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|r| parse_receipt_summary(r.as_str().unwrap_or_default()))
        .collect();

    let mem_ctx = t.product["active"]
        .get("memory_context")
        .filter(|v| !v.is_null())
        .or_else(|| {
            t.product["settled"]
                .get("memory_context")
                .filter(|v| !v.is_null())
        });
    let world_builds = mem_ctx
        .map(|m| m["world"]["builds"].clone())
        .unwrap_or(Value::Null);
    let retained_mem = t.panels["memory"].as_array().map_or(0, Vec::len);
    let active_trial = if t.product["factory_trial"].is_array() {
        json!({"ticket_id": t.product["factory_trial"][0], "has_previous": !t.product["factory_trial"][1].is_null()})
    } else {
        Value::Null
    };
    let usage_hist: Vec<Value> = t.product_stats.usage_history.iter().cloned().collect();
    let recent_traces: Vec<Value> = t.recent_traces.iter().rev().take(16).cloned().collect();
    let recent_turns: Vec<Value> = t
        .recent_voice_turns
        .iter()
        .rev()
        .take(12)
        .cloned()
        .collect();
    let product_health = if t.guest_fault_count > 0 {
        "error"
    } else {
        "healthy"
    };

    json!([
        {
            "name": "product",
            "title": "Product Planner",
            "health": product_health,
            "available": true,
            "errors": t.guest_fault_count,
            "execution": "active_guest",
            "detail": {
                "wal_present": t.wal_meta.product.present,
                "wal_bytes": t.wal_meta.product.bytes,
                "commits": t.product_stats.commits,
                "last_record_hash": t.product_stats.last_record_hash,
                "budgets": {"compute": 100_000_000u64, "wall_time_us": 1_000_000u64, "memory_pages": 256u64},
                "last_usage": t.product_stats.last_usage,
                "usage_history": usage_hist,
                "goal": raw_goal,
                "recent_requests": recent_requests,
                "surprises": surprises,
                "active": active,
                "settled": settled,
            }
        },
        {
            "name": "coworld",
            "title": "Coworld Sensorium",
            "health": "projected",
            "available": true,
            "errors": 0,
            "execution": "host_projected",
            "detail": coworld_detail(t),
        },
        {
            "name": "memory",
            "title": "Memory Store",
            "health": "projected",
            "available": true,
            "errors": 0,
            "execution": "host_projected",
            "detail": {
                "goal": raw_goal,
                "goal_snapshot_present": !t.product["goal_snapshot"].is_null(),
                "recent_requests": recent_requests,
                "goal_receipts": goal_receipts,
                "learned_recipes": learned,
                "surprises": surprises,
                "world_builds": world_builds,
                "retained_events_count": retained_mem,
                "standby_receiver": {"wal_present": t.wal_meta.memory.present, "wal_bytes": t.wal_meta.memory.bytes},
            }
        },
        {
            "name": "face",
            "title": "Face & Voice",
            "health": "projected",
            "available": true,
            "errors": 0,
            "execution": "host_projected",
            "detail": {
                "rcon_enabled": t.rcon_enabled,
                "active_hud": t.active_hud,
                "voice_attempts": t.voice_attempts.len(),
                "recent_turns": recent_turns,
                "standby_receiver": {"wal_present": t.wal_meta.face.present, "wal_bytes": t.wal_meta.face.bytes},
            }
        },
        {
            "name": "fast",
            "title": "Fast Actuator Loop",
            "health": "projected",
            "available": true,
            "errors": 0,
            "execution": "host_projected",
            "detail": {
                "in_flight": active["flight"],
                "queue": active["queue"],
                "queue_len": active["queue_len"].as_u64().unwrap_or(0),
                "max_batch": 32,
                "recent_traces": recent_traces,
                "standby_guest": {"wal_present": t.wal_meta.fast.present, "wal_bytes": t.wal_meta.fast.bytes, "ceiling_us": 50_000u64},
            }
        },
        {
            "name": "slow",
            "title": "Deliberative Planner",
            "health": "projected",
            "available": true,
            "errors": 0,
            "execution": "host_projected",
            "detail": {
                "active_round": active["rounds"].as_u64().or_else(|| settled["rounds"].as_u64()).unwrap_or(0),
                "max_rounds": 64,
                "model_pending": active["model_pending"] == true,
                "model_request_id": active["model_request_id"],
                "concierge_acked": active["concierge_acked"] == true,
                "play_profile": active["play_profile"].as_str().or_else(|| settled["play_profile"].as_str()),
                "planner_commits": usage_hist,
                "standby_guest": {"wal_present": t.wal_meta.slow.present, "wal_bytes": t.wal_meta.slow.bytes, "mode": "disabled-local"},
            }
        },
        {
            "name": "factory",
            "title": "Skill Factory",
            "health": "healthy",
            "available": true,
            "errors": 0,
            "execution": if t.wal_meta.factory.present { "active_guest" } else { "standby_guest" },
            "detail": {
                "wal_present": t.wal_meta.factory.present,
                "wal_bytes": t.wal_meta.factory.bytes,
                "active_trial": active_trial,
                "learned_recipes": learned,
                "tasks": factory_tasks,
            }
        }
    ])
}
