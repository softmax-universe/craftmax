//! Admission guards carried over from the version 1 Connector: action pacing and
//! the no-repeat cap on expected mutations (`connector/expected-delta.mjs`).

use coglet_surface_rust::{ApiError, Code};
use serde_json::Value;
use std::time::{Duration, Instant};

const SURPRISE_LIMIT: u8 = 3;

/// `None`: not a mutation. `Some(field)`: the evidence field that shows the change.
fn delta(op: &str, args: &Value) -> Option<Option<&'static str>> {
    Some(match op {
        "mc.dig" | "mc.place" | "mc.collect" | "mc.clear_area" | "mc.fill_area"
        | "mc.blueprint" | "mc.harvest" | "mc.interact" => Some("changed"),
        "mc.take" | "mc.store" | "mc.pickup" | "mc.craft" | "mc.smelt" | "mc.eat" => Some("count"),
        "mc.till_sow" | "mc.ignite" | "mc.attack" | "mc.sleep" => None,
        "mc.torch" => (args["force"] == true).then_some("placed"),
        "mc.trade" if args["mode"] == "buy" => Some("delta"),
        "mc.give" => Some("given"),
        _ => return None,
    })
}

#[derive(Default)]
pub(crate) struct Guard {
    gap: Duration,
    sent: Option<Instant>,
    last: Option<(String, Value)>,
    surprises: u8,
    /// The mutation awaiting its game receipt: wire id and evidence field.
    pending: Option<(String, Option<&'static str>)>,
}

impl Guard {
    /// The configured interval, widened to the server's advertised rates.
    pub fn pace(&mut self, min_interval_ms: u64, limits: &Value) {
        let server = ["actions_per_s_connection", "actions_per_s_body"]
            .iter()
            .filter_map(|key| limits[*key].as_u64().filter(|rate| *rate > 0))
            .map(|rate| Duration::from_micros(1_000_000 / rate + 5_000))
            .max()
            .unwrap_or_default();
        self.gap = server.max(Duration::from_millis(min_interval_ms));
    }

    /// A new or removed body route starts a new history.
    pub fn reset_route(&mut self) {
        self.last = None;
        self.surprises = 0;
        self.pending = None;
    }

    pub fn check(&self, op: &str, args: &Value) -> Result<(), ApiError> {
        // An explicit emergency stop must reach the game even just after an
        // action. This exempts only spacing: backend route/deadline admission,
        // SDK grants/kill fences and the game's owner_stop_epoch still apply.
        if op == "mc.stop" {
            return Ok(());
        }
        let paced = || ApiError::new(Code::ResourceExhausted, "paced");
        if self.sent.is_some_and(|at| at.elapsed() < self.gap) {
            return Err(paced());
        }
        if delta(op, args).is_none() {
            return Ok(());
        }
        // One mutation at a time, so a fourth cannot overtake three failures.
        if self.pending.is_some() {
            return Err(paced());
        }
        let repeated = self
            .last
            .as_ref()
            .is_some_and(|(o, a)| o == op && a == args);
        if repeated && self.surprises >= SURPRISE_LIMIT {
            return Err(ApiError::denied("stall_detected"));
        }
        Ok(())
    }

    pub fn sent(&mut self, id: &str, op: &str, args: &Value) {
        self.sent = Some(Instant::now());
        let Some(field) = delta(op, args) else {
            return;
        };
        if !self
            .last
            .as_ref()
            .is_some_and(|(o, a)| o == op && a == args)
        {
            self.last = Some((op.to_owned(), args.clone()));
            self.surprises = 0;
        }
        self.pending = Some((id.to_owned(), field));
    }

    /// The game's terminal answer; `result` is null for a protocol error.
    pub fn receipt(&mut self, id: &str, result: &Value) {
        let Some((_, field)) = self.pending.take_if(|(pending, _)| pending == id) else {
            return;
        };
        let zero = field.is_some_and(|field| {
            let change = &result["evidence"][field];
            change.as_array().is_some_and(Vec::is_empty)
                || change.as_i64() == Some(0)
                || change.as_bool() == Some(false)
        });
        self.surprises = if result["status"] != "done" || zero {
            SURPRISE_LIMIT.min(self.surprises + 1)
        } else {
            0
        };
    }

    /// A confirmed stop, safety or explicit: nothing sent before it is still running.
    pub fn stopped(&mut self, stop: &str) {
        // `act-N` and `stop-N` share one counter.
        let number = |id: &str| id.rsplit('-').next().and_then(|n| n.parse::<u64>().ok());
        self.pending
            .take_if(|(pending, _)| number(pending) < number(stop));
    }
}
