//! JSON framing recovery for the two Minecraft decision routes, not transport retries.
use crate::Result;
use serde_json::Value;

fn normalize(text: &str) -> Option<String> {
    if serde_json::from_str::<Value>(text).is_ok() {
        return Some(text.to_owned());
    }
    let fenced = text.trim().strip_prefix("```")?.strip_suffix("```")?;
    let (language, body) = fenced.split_once('\n')?;
    if !matches!(language.trim(), "" | "json") {
        return None;
    }
    serde_json::from_str::<Value>(body.trim()).ok()?;
    Some(body.trim().to_owned())
}

pub(super) fn complete(
    request: &Value,
    mut check: impl FnMut() -> Result<()>,
    mut call: impl FnMut(u8) -> Result<String>,
) -> Result<String> {
    let text = call(0)?;
    if !matches!(
        request["model"].as_str(),
        Some("minecraft-planner" | "minecraft-concierge")
    ) {
        return Ok(text);
    }
    if let Some(json) = normalize(&text) {
        return Ok(json);
    }
    // Only a received, syntactically invalid completion permits one new call.
    // Errors/uncertain sends propagate without replay. The guest remains the
    // authority for semantic validity and its own bounded correction budget.
    check()?;
    let retry = call(1)?;
    Ok(normalize(&retry).unwrap_or(retry))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn valid_and_fenced_json_need_one_call() {
        for text in [
            "{\"actions\":[]}",
            "```json\n{\"actions\":[]}\n```",
            "```\n{}\n```",
            "null",
        ] {
            let mut calls = 0;
            let out = complete(
                &json!({"model":"minecraft-planner"}),
                || Ok(()),
                |_| {
                    calls += 1;
                    Ok(text.into())
                },
            )
            .unwrap();
            assert!(serde_json::from_str::<Value>(&out).is_ok());
            assert_eq!(calls, 1);
        }
    }

    #[test]
    fn malformed_retries_once_for_both_decision_routes_only() {
        for route in ["minecraft-planner", "minecraft-concierge", "factory"] {
            let mut attempts = Vec::new();
            let out = complete(
                &json!({"model":route}),
                || Ok(()),
                |n| {
                    attempts.push(n);
                    Ok("{bad".into())
                },
            )
            .unwrap();
            assert_eq!(out, "{bad");
            assert_eq!(attempts.len(), if route == "factory" { 1 } else { 2 });
        }
    }

    #[test]
    fn corrected_retry_is_normalized() {
        let out = complete(
            &json!({"model":"minecraft-planner"}),
            || Ok(()),
            |n| Ok(if n == 0 { "{bad" } else { "```json\n{}\n```" }.into()),
        )
        .unwrap();
        assert_eq!(out, "{}");
    }

    #[test]
    fn cancellation_or_uncertain_transport_never_retries() {
        let mut calls = 0;
        assert!(
            complete(
                &json!({"model":"minecraft-planner"}),
                || Err("paused".into()),
                |_| {
                    calls += 1;
                    Ok("{bad".into())
                }
            )
            .is_err()
        );
        assert_eq!(calls, 1);
        calls = 0;
        assert!(
            complete(
                &json!({"model":"minecraft-planner"}),
                || Ok(()),
                |_| {
                    calls += 1;
                    Err("uncertain".into())
                }
            )
            .is_err()
        );
        assert_eq!(calls, 1);
    }
}
