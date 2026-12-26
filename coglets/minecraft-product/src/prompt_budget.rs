//! Prompt byte budget enforcement and progressive Tier 1–4 shedding.
use crate::{FULL_RECEIPTS, clip_chars, receipts, transcript::TurnRecord};
use serde_json::{Map, Value, json};

const PROMPT_SOFT_BYTES: usize = 116_000;
const PROMPT_HARD_BYTES: usize = 124_000;

fn minimal_observation(prompt: &Value) -> Value {
    let parsed;
    let obs = match &prompt["observation_wire_json"] {
        Value::String(raw) => {
            let Ok(v) = serde_json::from_str::<Value>(raw) else {
                return Value::Null;
            };
            parsed = v;
            &parsed
        }
        other if other.is_object() => other,
        _ => return Value::Null,
    };
    let Some(obj) = obs.pointer("/params/data").and_then(Value::as_object) else {
        return Value::Null;
    };
    let mut kept = Map::new();
    for k in ["kind", "capabilities", "state"] {
        if let Some(v) = obj.get(k) {
            kept.insert(k.into(), v.clone());
        }
    }
    Value::String(json!({"method":"mc.state","params":{"data":Value::Object(kept)}}).to_string())
}

pub(crate) fn bound_prompt_json(
    prompt: &mut Value,
    recent_turns: &[TurnRecord],
    prompt_receipts: &[String],
) -> String {
    prompt["recent_turns"] = json!(recent_turns);
    let mut out = prompt.to_string();
    if out.len() <= PROMPT_SOFT_BYTES {
        return out;
    }

    // Tier 1: collapse all adapter receipts into compact summary lines.
    let mut summaries = receipts::compact_all(prompt_receipts);
    prompt["adapter_receipts_json"] = json!(summaries);
    out = prompt.to_string();
    if out.len() <= PROMPT_SOFT_BYTES {
        return out;
    }
    if summaries.len() > FULL_RECEIPTS {
        let drop_n = summaries.len() - FULL_RECEIPTS;
        summaries.drain(..drop_n);
        prompt["adapter_receipts_json"] = json!(summaries);
        out = prompt.to_string();
        if out.len() <= PROMPT_SOFT_BYTES {
            return out;
        }
    }

    // Tier 2: compact suspended goals (drop nested receipts & build_plan).
    if let Some(list) = prompt
        .get_mut("suspended_goals")
        .and_then(Value::as_array_mut)
    {
        for item in list {
            if let Some(obj) = item.as_object_mut() {
                obj.insert("adapter_receipts_json".into(), json!([]));
                obj.insert("build_plan".into(), Value::Null);
            }
        }
        out = prompt.to_string();
        if out.len() <= PROMPT_SOFT_BYTES {
            return out;
        }
    }

    // Tier 3: shed build history, cached build plans, older turns, and older validation errors.
    if let Some(world) = prompt
        .pointer_mut("/memory_context/world")
        .and_then(Value::as_object_mut)
    {
        world.insert("builds".into(), json!([]));
    }
    prompt["build_plan"] = Value::Null;
    prompt["finishing_plan"] = Value::Null;
    prompt["recent_turns"] = json!(recent_turns.last().into_iter().collect::<Vec<_>>());
    if let Some(errs) = prompt
        .get_mut("plan_validation_errors")
        .and_then(Value::as_array_mut)
    {
        if let Some(mut last) = errs.pop() {
            if let Some(reason) = last
                .get("reason")
                .and_then(Value::as_str)
                .map(|r| clip_chars(r, 400))
            {
                last["reason"] = json!(reason);
            }
            *errs = vec![last];
        }
    }
    out = prompt.to_string();
    if out.len() <= PROMPT_SOFT_BYTES {
        return out;
    }

    // Tier 4: enforce hard ceiling strictly below companion max_prompt_bytes (131072).
    prompt["goal_ledger"] = Value::Null;
    prompt["memory_context"] = Value::Null;
    prompt["observation_wire_json"] = minimal_observation(prompt);
    prompt["recent_user_requests"] = json!([]);
    prompt["steering_text"] = Value::Null;
    prompt["command_owner_snapshot"] = Value::Null;
    prompt["recent_world_surprises"] = json!([]);
    out = prompt.to_string();
    if out.len() <= PROMPT_HARD_BYTES {
        return out;
    }

    if let Some(owner_req) = prompt["owner_request"].as_str().map(|s| clip_chars(s, 256)) {
        prompt["owner_request"] = json!(owner_req);
    }
    prompt["recent_turns"] = json!([]);
    prompt["completion_requirements"] = json!([]);
    prompt["suspended_goals"] = json!([]);
    prompt["observation_wire_json"] = Value::Null;
    prompt["concierge_reply"] = Value::Null;
    prompt["in_flight_action"] = Value::Null;
    prompt["adapter_receipts_json"] = json!([]);
    prompt["plan_validation_errors"] = json!([]);
    out = prompt.to_string();
    if out.len() > PROMPT_HARD_BYTES {
        if let Some(active) = prompt["active_request"]
            .as_str()
            .map(|s| clip_chars(s, 1024))
        {
            prompt["active_request"] = json!(active);
        }
        out = prompt.to_string();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bound_prompt_json_tier4_preserves_minimal_observation_string_and_clamps_under_cap() {
        let mut prompt = json!({
            "instruction": "x".repeat(70_000),
            "goal_ledger": {"history": ["h".repeat(20_000)]},
            "memory_context": {"note": "m".repeat(30_000), "world": {"builds": [{"name": "b"}]}},
            "observation_wire_json": json!({
                "method": "mc.state",
                "params": {"data": {"kind": "allay", "capabilities": {"moves": true}, "state": {"pos": {"x": 1, "y": 70, "z": 2}}, "extra": "e".repeat(15_000)}}
            }).to_string(),
            "recent_user_requests": ["r".repeat(10_000)],
            "steering_text": "s".repeat(4_000),
            "command_owner_snapshot": {"pad": "c".repeat(4_000)},
            "recent_world_surprises": ["w".repeat(1_000)],
            "adapter_receipts_json": [],
            "plan_validation_errors": [],
            "active_request": "Build a house",
            "owner_request": "Build a house"
        });
        let out = bound_prompt_json(&mut prompt, &[], &[]);
        assert!(out.len() <= PROMPT_HARD_BYTES, "len={}", out.len());
        let parsed: Value = serde_json::from_str(&out).unwrap();
        assert!(parsed["memory_context"].is_null());
        assert!(parsed["goal_ledger"].is_null());
        let obs_raw = parsed["observation_wire_json"]
            .as_str()
            .expect("string wire_json");
        let obs: Value = serde_json::from_str(obs_raw).unwrap();
        assert_eq!(obs["method"], "mc.state");
        assert_eq!(obs["params"]["data"]["kind"], "allay");
        assert_eq!(obs["params"]["data"]["capabilities"]["moves"], true);
        assert_eq!(obs["params"]["data"]["state"]["pos"]["y"], 70);
        assert!(obs["params"]["data"].get("extra").is_none());
    }
}
