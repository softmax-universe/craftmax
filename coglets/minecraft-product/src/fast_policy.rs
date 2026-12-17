use super::*;
use coglet_fast_loop::{ExpectedResult, PolicyState};
use coglet_fast_loop::policy::{Surprise, PredictedAction};
use coglet_fast_loop::policy::{MAX_FORBIDDEN_ACTIONS, OFFLINE_ROLLBACK_SURPRISE_LIMIT, VersionedPolicy};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Policy {
    #[serde(default)]
    expected: BTreeMap<String, ExpectedResult>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Guard {
    policy: PolicyState<Policy>,
    high_water: u64,
    forbidden: Vec<String>,
    surprises: u64,
    #[serde(default)]
    last_surprise: Option<Surprise>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Prediction {
    op: String,
    args_json: String,
    expected: ExpectedResult,
}

fn identity(op: &str, args: &str) -> Result<String, HostError> {
    let args: Value = serde_json::from_str(args).map_err(|_| bad())?;
    Ok(json!({"op":op,"args":args}).to_string())
}

impl Guard {
    pub(super) fn control(&mut self, e: &Event) -> Result<(), HostError> {
        if e.kind == "fast_policy.rollback" {
            self.policy.rollback();
            self.surprises = 0;
            return Ok(());
        }
        let raw = text(e, "policy_json")?;
        if raw.len() > 16384 { return Err(HostError::ResourceExhausted); }
        let update: VersionedPolicy<Policy> = serde_json::from_str(raw).map_err(|_| bad())?;
        if update.version <= self.high_water { return Err(HostError::Conflict); }
        // This private PolicyState representation is used only after USER admission
        // and the idle fence; model decisions never reach this installation path.
        let state = json!({"current":update,"previous":self.policy.current()});
        self.policy = serde_json::from_value(state).map_err(|_| bad())?;
        self.high_water = self.policy.current().ok_or_else(bad)?.version;
        self.surprises = 0;
        Ok(())
    }

    pub(super) fn predict(&self, op: &str, args: &str) -> Result<Option<Prediction>, HostError> {
        let key = identity(op, args)?;
        if self.forbidden.len() >= MAX_FORBIDDEN_ACTIONS || self.forbidden.contains(&key) {
            return Ok(None);
        }
        if self.policy.current().is_some_and(|policy|
            policy.slow_required.iter().any(|kind| kind == op)
                || policy.set_aside.iter().any(|rule| rule == op)) {
            return Ok(None);
        }
        let expected = self.policy.current().and_then(|p| p.policy.expected.get(op)).cloned()
            .unwrap_or(ExpectedResult::Equals { pointer: "/result/status".into(), value: json!("done") });
        Ok(Some(Prediction { op: op.into(), args_json: args.into(), expected }))
    }

    pub(super) fn verify(&mut self, predictions: &[Prediction], before: &Value, after: &Value) -> Result<bool, HostError> {
        let mut verified = true;
        let forbidden_outcome = self.policy.current().and_then(|p|
            p.not_expected.iter().find(|predicate| predicate.verify(before, after))).cloned();
        for prediction in predictions {
            if forbidden_outcome.is_some() || after["result"]["status"] != "done" || !prediction.expected.verify(before, after) {
                self.last_surprise = Some(Surprise {
                    action: Some(PredictedAction { kind: prediction.op.clone(), rule: prediction.op.clone(),
                        args: serde_json::from_str(&prediction.args_json).map_err(|_| bad())?, expected: prediction.expected.clone() }),
                    not_expected: forbidden_outcome.clone(),
                    observed: after.clone(), tick: self.surprises.saturating_add(1),
                });
                verified = false;
                let key = identity(&prediction.op, &prediction.args_json)?;
                if !self.forbidden.contains(&key) && self.forbidden.len() < MAX_FORBIDDEN_ACTIONS {
                    self.forbidden.push(key);
                }
            }
        }
        if verified { self.surprises = 0; }
        else { self.surprises = self.surprises.saturating_add(1); }
        Ok(verified)
    }

    pub(super) fn offline(&mut self) {
        if self.surprises >= OFFLINE_ROLLBACK_SURPRISE_LIMIT && self.policy.rollback() {
            self.surprises = 0;
        }
    }
}
