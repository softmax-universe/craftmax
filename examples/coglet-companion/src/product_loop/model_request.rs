//! Minecraft Slow's provider contract, without changing the guest prompt ABI.
use crate::Result;
use serde_json::{Value, json};
// A chat request includes JSON escaping and the response-format envelope. A legacy
// 124KB prompt can nearly double when quoted, without increasing model input.
pub(super) const CHAT_PROMPT_BYTES: u32 = 262_144;

pub(super) fn planner_pricing() -> coglet_llm::http::ChatPricing {
    coglet_llm::http::ChatPricing {
        cache_read_micro_per_token: Some(1),
        cache_write_micro_per_token: Some(1),
        ..Default::default()
    }
}

/// Keep Fast, Factory and other legacy completion callers unchanged. Only the
/// Minecraft planner's text prompt becomes a canonical Coglet chat request.
pub(super) fn structured_planner(request: &Value) -> Result<Value> {
    if request["model"] != "minecraft-planner" || request["capability"] != "llm.complete" {
        return Ok(request.clone());
    }
    let prompt = request["input"]["prompt"]
        .as_str()
        .ok_or("planner prompt absent")?;
    let mut chat = request.clone();
    chat["capability"] = json!("llm.chat");
    chat["input"] = json!({
        "system": "Return only a valid JSON Decision object following the supplied Minecraft planner contract. Use JSON objects for action.args_json and actions[].args_json, not JSON-encoded strings, so nested build_plan data is constrained by JSON mode too.",
        "messages": [{"role": "user", "content": prompt}],
        "response_format": {"type": "json_object"}
    });
    Ok(chat)
}

#[cfg(test)]
#[path = "model_request_tests.rs"]
mod tests;
