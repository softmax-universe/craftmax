//! Structured Factory capability-ticket arguments shared by both skill names.
use super::{HostError, Map, Value, bad, bounded};

pub const FIELDS: &[&str] = &[
    "title",
    "requested_capability",
    "user_intent",
    "why_missing",
    "target_coglet",
];

pub fn validate(args: &Map<String, Value>) -> Result<(), HostError> {
    if FIELDS.iter().any(|key| {
        !args
            .get(*key)
            .and_then(Value::as_str)
            .is_some_and(|s| bounded(s, 512))
    }) || !matches!(
        args.get("target_coglet").and_then(Value::as_str),
        Some("product" | "memory/skills")
    ) {
        return Err(bad());
    }
    Ok(())
}
