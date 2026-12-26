//! Minecraft dispatch/receipt adapter for the SDK guarded loop.
use super::*;
use coglet_fast_loop::policy::{
    self, GuardedConfig, GuardedController, GuardedLoop, PredictedAction, SurfaceState,
};
use coglet_fast_loop::{Budget, Exhausted, ExpectedResult, PolicyState};
use coglet_guest_rust::Operation;

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Policy {
    #[serde(default)]
    expected: BTreeMap<String, ExpectedResult>,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Guard {
    policy: PolicyState<Policy>,
    surface: SurfaceState,
}
pub(super) type Prediction = PredictedAction;

// The SDK ABI has integer-only numbers. Preserve fractional Minecraft evidence
// losslessly as decimal text in its private projection, never in stored receipts.
fn sdk_value(value: &Value) -> Value {
    match value {
        Value::Number(n) if !n.is_i64() && !n.is_u64() => Value::String(n.to_string()),
        Value::Array(a) => Value::Array(a.iter().map(sdk_value).collect()),
        Value::Object(o) => {
            Value::Object(o.iter().map(|(k, v)| (k.clone(), sdk_value(v))).collect())
        }
        other => other.clone(),
    }
}
struct Controller(Option<Prediction>);
impl GuardedController for Controller {
    type Policy = Policy;
    fn observation_kind(&self) -> &str {
        "minecraft.receipt"
    }
    fn fast_step(
        &self,
        _: &Value,
        _: &Policy,
        _: &SurfaceState,
        _: &mut Budget,
    ) -> Result<Option<Prediction>, Exhausted> {
        Ok(self.0.clone())
    }
}
// SDK effects are proposals here, not a second world-action or model writer.
// dispatch.rs emits admitted actions; receipt failures use the existing planner.
struct Bridge<'a> {
    guard: &'a mut Guard,
    inbox: Vec<u8>,
    admitted: bool,
}
impl Host for Bridge<'_> {
    fn call(&mut self, op: Operation, _: &[u8]) -> i32 {
        match op {
            Operation::Emit => self.admitted = true,
            Operation::Llm | Operation::Log => {}
            _ => return 2,
        }
        0
    }
    fn read_file(&mut self, path: &str) -> Result<Option<Vec<u8>>, HostError> {
        let bytes = match path {
            policy::POLICY_STATE_PATH => serde_json::to_vec(&self.guard.policy),
            policy::SURFACE_STATE_PATH => serde_json::to_vec(&self.guard.surface),
            _ => return Err(HostError::PermissionDenied),
        }
        .map_err(|_| bad())?;
        Ok(Some(bytes))
    }
    fn read_file_range(
        &mut self,
        path: &str,
        offset: u64,
        limit: usize,
    ) -> Result<Option<Vec<u8>>, HostError> {
        if path != policy::INBOX_PATH {
            return Err(HostError::PermissionDenied);
        }
        Ok(Some(
            self.inbox
                .iter()
                .skip(offset as usize)
                .take(limit)
                .copied()
                .collect(),
        ))
    }
    fn write_file(&mut self, path: &str, bytes: &[u8]) -> Result<(), HostError> {
        match path {
            policy::POLICY_STATE_PATH => {
                self.guard.policy = serde_json::from_slice(bytes).map_err(|_| bad())?
            }
            policy::SURFACE_STATE_PATH => {
                self.guard.surface = serde_json::from_slice(bytes).map_err(|_| bad())?
            }
            _ => return Err(HostError::PermissionDenied),
        }
        Ok(())
    }
}
impl Guard {
    fn drive(
        &mut self,
        candidate: Option<Prediction>,
        observation: Option<&Value>,
        install: Option<Value>,
    ) -> Result<bool, HostError> {
        let mut events = Vec::new();
        let mut inbox = Vec::new();
        if let Some(payload) = install {
            let index = self.surface.inbox_cursor;
            let event = json!({"source":USER,"kind":policy::POLICY_INSTALL_KIND,"payload":payload,
                "seq":index,"logical_time":0,"correlation_id":"00000000000000000000000000000000"});
            inbox = serde_json::to_vec(&json!({"index":index,"id":"00000000000000000000000000000000","sender":USER,"event":event})).map_err(|_| bad())?;
            inbox.push(b'\n');
            // Only an owner-admitted control row is presented, not an ambient
            // inbox. Byte offsets are local; the SDK owns its durable index.
            self.surface.inbox_offset = Some(0);
            events.push(
                serde_json::from_value(
                    json!({"source":USER,"kind":"runtime.inbox","payload":{"index":index},
                "seq":0,"logical_time":0,"correlation_id":"00000000000000000000000000000000"}),
                )
                .map_err(|_| bad())?,
            );
        }
        if let Some(obs) = observation {
            events.push(
                serde_json::from_value(
                    json!({"source":BODY,"kind":"minecraft.receipt","payload":sdk_value(obs),
                "seq":0,"logical_time":0,"correlation_id":"00000000000000000000000000000000"}),
                )
                .map_err(|_| bad())?,
            );
        }
        let step = self.surface.tick;
        let mut host = Bridge {
            guard: self,
            inbox,
            admitted: false,
        };
        GuardedLoop::new(
            Controller(candidate),
            GuardedConfig {
                coglet: ID.into(),
                policy_authority: USER.into(),
                llm_sender: PLANNER.into(),
                route: "minecraft-slow".into(),
                tick_budget: 64,
                request_timeout_ticks: u64::MAX,
                action_deadline_us: 1,
            },
        )
        .wake(&mut Context::new(&mut host, step, 0, 0), &events)?;
        Ok(host.admitted)
    }
    fn bootstrap(&mut self) -> Result<(), HostError> {
        if self.policy.current().is_none() {
            self.drive(
                None,
                None,
                Some(
                    json!({"version":1,"policy":{"expected":{}},"slow_required":[],"set_aside":[]}),
                ),
            )?;
        }
        Ok(())
    }
    pub(super) fn control(&mut self, e: &Event) -> Result<(), HostError> {
        if e.kind == "fast_policy.rollback" {
            self.policy.rollback();
            return Ok(());
        }
        let raw = text(e, "policy_json")?;
        if raw.len() > 16384 {
            return Err(HostError::ResourceExhausted);
        }
        let update: Value = serde_json::from_str(raw).map_err(|_| bad())?;
        if update["version"].as_u64().ok_or_else(bad)? <= self.surface.policy_version_high_water {
            return Err(HostError::Conflict);
        }
        self.drive(None, None, Some(update))?;
        Ok(())
    }
    /// A new admitted user request starts a new Minecraft receipt episode.
    /// Keep owner-installed policy and authenticated SetAside statements intact.
    pub(super) fn fresh_turn(&mut self) {
        self.surface = SurfaceState {
            set_aside_ids: self.surface.set_aside_ids.clone(),
            tick: self.surface.tick,
            inbox_cursor: self.surface.inbox_cursor,
            inbox_offset: self.surface.inbox_offset,
            policy_version_high_water: self.surface.policy_version_high_water,
            ..SurfaceState::default()
        };
    }
    pub(super) fn predict(&self, op: &str, args: &str) -> Result<Option<Prediction>, HostError> {
        let mut probe = self.clone();
        probe.bootstrap()?;
        // Preserve operation-wide explicit controls after introducing program
        // rule identities. The SDK still checks program-specific rule controls.
        if probe
            .policy
            .current()
            .is_some_and(|p| p.set_aside.iter().any(|id| id == op))
            || probe.surface.set_aside_ids.iter().any(|id| id == op)
        {
            return Ok(None);
        }
        let expected = probe
            .policy
            .current()
            .and_then(|p| {
                let parsed: Value = serde_json::from_str(args).ok()?;
                // Actor programs share one wire operation, but their receipts and
                // failure modes are independent. Keep the default policy lookup
                // compatible while giving every program its own rule identity.
                let scoped = match op {
                    "actor.assign_program" => parsed["program"].as_str(),
                    "skill.run" => parsed["id"].as_str(),
                    _ => None,
                }
                .map(|program| format!("{op}:{program}"));
                scoped
                    .as_deref()
                    .and_then(|rule| p.policy.expected.get(rule))
                    .or_else(|| p.policy.expected.get(op))
                    .cloned()
            })
            .unwrap_or(ExpectedResult::Equals {
                pointer: "/result/status".into(),
                value: json!("done"),
            });
        let parsed_args: Value = serde_json::from_str(args).map_err(|_| bad())?;
        let rule = match op {
            "actor.assign_program" => parsed_args["program"].as_str(),
            "skill.run" => parsed_args["id"].as_str(),
            _ => None,
        }
        .map(|program| format!("{op}:{program}"))
        .unwrap_or_else(|| op.to_string());
        let prediction = Prediction {
            kind: op.into(),
            rule,
            args: parsed_args.as_object().cloned().ok_or_else(bad)?,
            expected,
        };
        // Read-only SDK admission. The actual flight pins the prediction until
        // its matching receipt, including parcel predictions in a composite.
        probe.surface.last_action = None;
        probe.surface.last_expected = None;
        Ok(probe
            .drive(Some(prediction.clone()), Some(&json!({})), None)?
            .then_some(prediction))
    }
    pub(super) fn verify(
        &mut self,
        predictions: &[Prediction],
        before: &Value,
        after: &Value,
    ) -> Result<bool, HostError> {
        self.bootstrap()?;
        let mut verified = true;
        for prediction in predictions {
            self.surface.last_action = Some(prediction.clone());
            self.surface.last_expected = Some(prediction.expected.clone());
            self.surface.last_action_policy_version = self.policy.current().map(|p| p.version);
            self.surface.last_sensed = Some(if before.is_null() {
                json!({})
            } else {
                sdk_value(before)
            });
            // Minecraft requires terminal done in addition to target evidence.
            if after["result"]["status"] != "done" {
                self.surface.last_expected = Some(ExpectedResult::Equals {
                    pointer: "/result/status".into(),
                    value: json!("done"),
                });
            }
            self.drive(None, Some(after), None)?;
            verified &= !self
                .surface
                .last_surprise
                .as_ref()
                .is_some_and(|s| s.tick == self.surface.tick);
        }
        Ok(verified)
    }
    pub(super) fn offline(&mut self) {
        self.surface.slow_unreachable = true;
        self.surface.pending = None;
        // Re-enter the SDK with the latest receipt: its threshold and rollback
        // stay upstream, including when provider failure arrives after Surprise.
        if let Some(obs) = self.surface.last_sensed.clone() {
            let _ = self.drive(None, Some(&obs), None);
        }
    }
}
/// Minecraft planner recovery is bounded even if Slow repeats a withheld op.
pub(super) fn blocked<H: Host>(
    ctx: &mut Context<'_, H>,
    s: &mut State,
    mut job: Job,
) -> Result<(), HostError> {
    let op = job
        .validation_errors
        .last()
        .and_then(|error| error["op"].as_str())
        .map(str::to_owned);
    job.guard_blocked_op = op;
    job.guard_blocked_rounds = job.guard_blocked_rounds.saturating_add(1);
    if job.guard_blocked_rounds >= 3 || job.rounds >= MAX_ROUNDS {
        crate::push_validation_error(
            &mut job.validation_errors,
            json!({"source":"fast_policy","code":"SetAsideBounded",
            "reason":"Fast policy recovery budget exhausted; stopping Slow Planner retries. Provide new evidence or revise the applicable policy."}),
        );
        report(ctx, &job, "needs_help")?;
        s.settled = Some(job);
    } else {
        request(ctx, &mut job, s)?;
        s.active = Some(job);
    }
    Ok(())
}
