//! Privacy-safe `step` frames for the Hub's turn log: an operation code, an error code and a
//! duration. They go only into a turn the Hub is still waiting on.
use super::*;

/// The Hub logs this many steps of a turn; later ones use up its reply budget.
const MAX_STEPS: u8 = 64;
/// Room kept in the outbound queue for speech and `done`.
const RESERVED: usize = 8;

/// Opt-in: the Hub has no way to say that it knows `step`, and one that does not fails the turn.
pub(super) fn enabled() -> bool {
    non_empty_env("CRAFTMAX_HUB_STEPS").as_deref() == Some("1")
}

/// The Hub's shape of a `tool` or `error` code.
pub(crate) fn is_code(code: &str) -> bool {
    (1..=64).contains(&code.len())
        && code
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.".contains(&b))
}

impl Face {
    /// Best effort: a step is dropped rather than disturbing the turn.
    pub(crate) fn step(
        &self,
        correlation: &Value,
        tool: &str,
        error: Option<&str>,
        took: Option<Duration>,
    ) {
        if !self.hub_steps || !is_code(tool) {
            return;
        }
        let Some(sender) = self.domain.lock().ok().and_then(|s| s.clone()) else {
            return;
        };
        let Ok(mut binding) = self.binding.lock() else {
            return;
        };
        let Some(turn) = binding.as_mut().filter(|b| {
            correlation.as_str() == Some(b.correlation_id.as_str()) && b.steps < MAX_STEPS
        }) else {
            return;
        };
        // Held until the frame is queued, as `domain_request` requires.
        let Ok(request) = self.domain_request.lock() else {
            return;
        };
        let Some((_, id)) = request.as_ref().filter(|(t, _)| *t == turn.face_turn_id) else {
            return;
        };
        let mut frame = json!({"kind":"step","id":id,"tool":tool});
        if let Some(error) = error.filter(|e| is_code(e)) {
            frame["error"] = json!(error);
        }
        if let Some(took) = took {
            frame["took_ms"] = json!(u64::try_from(took.as_millis()).unwrap_or(u64::MAX));
        }
        if sender.capacity() > RESERVED && sender.try_send(frame).is_ok() {
            turn.steps += 1;
        }
    }

    /// Reports a planner decision that the product guest refused to act on.
    pub(super) fn plan_check(&self, journal: &Value) {
        let Some(event) = journal["events"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|e| e["kind"] == "model.result" && e["payload"]["error"].is_null())
        else {
            return;
        };
        // The last retry drops the job, and only its report says so.
        let refused = journal["actions"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|a| a["capability"] == "product.report" && a["args"]["status"] == "refused");
        let retrying = journal["output_files"]["/data/minecraft-product.json"]
            .as_str()
            .and_then(|raw| hex::decode(raw).ok())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .is_some_and(|state| {
                let job = &state["active"];
                !job["syntax_error"].is_null()
                    || job["validation_errors"]
                        .as_array()
                        .and_then(|errors| errors.last())
                        .is_some_and(|e| e["code"] == "invalid_plan")
            });
        if refused || retrying {
            self.step(
                &event["correlation_id"],
                "plan.check",
                Some("invalid_plan"),
                None,
            );
        }
    }
}
