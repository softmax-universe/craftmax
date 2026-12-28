//! The game as a `coglet-surface-rust` backend.
//!
//! Effects are queued to the southbound thread under the same lock `stop_all`
//! takes, and each queued action carries its kill fence.

use crate::RESULT_EVENT;
use crate::guard::Guard;
use coglet_surface_rust::backend::{KillFence, Native, Sink};
use coglet_surface_rust::{ActionRequest, ApiError, Backend, Code, KillSwitch};
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::mpsc::Sender;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// How long the game has to confirm a safety stop before the link is dropped.
const STOP_ACK: Duration = Duration::from_secs(2);
/// Longest silence of the control loop before the game link is dropped.
const LEASE: Duration = Duration::from_millis(400);
/// Largest game result carried in `mc.result`; matches the catalog. The margin
/// below the SDK's 262,144-byte event limit holds the rest of the payload.
const RESULT_DATA_MAX: usize = 261_000;

/// One frame for the game server. A fenced frame is dropped after a kill, and
/// any frame once `until` has passed.
pub(crate) struct Frame {
    pub text: String,
    pub fence: Option<KillFence>,
    pub until: Option<Instant>,
}

struct InFlight {
    token: String,
    wire_id: String,
    op: String,
    text: Option<String>,
}

#[derive(Default)]
struct State {
    sink: Option<Sink>,
    link: Option<Sender<Frame>>,
    /// Operations the body advertised in its latest `body.appeared`.
    route: Option<BTreeSet<String>>,
    appeared: Option<Value>,
    online: bool,
    data_class: Option<String>,
    reply_chars: Value,
    in_flight: HashMap<String, InFlight>,
    /// Safety stops the game has not yet confirmed.
    stops: HashMap<String, Instant>,
    /// The owner named by the latest `body.appeared`.
    owner: Option<String>,
    /// Replies the server's moderation dropped; never sent again by this process.
    dropped: HashSet<String>,
    next_id: u64,
    lost: bool,
    guard: Guard,
    grant_until: Option<Instant>,
}

#[derive(Deserialize)]
struct Notification<'a> {
    body: &'a str,
    seq: u64,
    at: u64,
    #[serde(borrow)]
    data: &'a RawValue,
}

pub struct GameBackend {
    body: String,
    operations: BTreeSet<String>,
    state: Mutex<State>,
    kill: Mutex<Option<KillSwitch>>,
    min_interval_ms: u64,
    /// Last sign of life from the control loop, while it is running.
    lease: Mutex<Option<Instant>>,
}

impl GameBackend {
    pub fn new(body: &str, operations: impl IntoIterator<Item = String>) -> Self {
        let mut operations: BTreeSet<String> = operations.into_iter().collect();
        operations.insert(RESULT_EVENT.into());
        Self {
            body: body.into(),
            operations,
            state: Mutex::default(),
            kill: Mutex::default(),
            min_interval_ms: 0,
            lease: Mutex::default(),
        }
    }

    /// Refuse an action sent sooner than this after the previous one.
    pub fn with_min_interval(mut self, ms: u64) -> Self {
        self.min_interval_ms = ms;
        self
    }

    fn lease(&self) -> MutexGuard<'_, Option<Instant>> {
        self.lease.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The control loop is running; `None` while it is not expected to.
    pub(crate) fn beat(&self, at: Option<Instant>) {
        *self.lease() = at;
    }

    pub(crate) fn stalled(&self) -> bool {
        self.lease().is_some_and(|at| at.elapsed() >= LEASE)
    }

    /// No action frame leaves after the grant ends.
    pub(crate) fn grant_until(&self, at: Instant) {
        self.state().grant_until = Some(at);
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Lets an authenticated adapter-side kill latch the surface.
    pub fn set_kill_switch(&self, kill: KillSwitch) {
        *self.kill.lock().unwrap_or_else(|e| e.into_inner()) = Some(kill);
    }

    pub(crate) fn attach(&self, link: Sender<Frame>, limits: &Value) {
        let mut state = self.state();
        state.link = Some(link);
        state.reply_chars = limits["reply_chars"].clone();
        state.guard.pace(self.min_interval_ms, limits);
        state.lost = false;
        state.stops.clear();
    }

    pub(crate) fn has_route(&self) -> bool {
        self.state().route.is_some()
    }

    pub(crate) fn is_lost(&self) -> bool {
        self.state().lost
    }

    /// The game connection ended: fail admitted work, never replay it.
    pub(crate) fn lost(&self) {
        let mut state = self.state();
        state.lost = true;
        state.link = None;
        state.route = None;
        state.guard.reset_route();
        state.stops.clear();
        let pending: Vec<InFlight> = state.in_flight.drain().map(|(_, f)| f).collect();
        if let Some(sink) = &state.sink {
            for flight in pending {
                sink.complete(
                    &flight.token,
                    Err(ApiError::unavailable("game connection lost")),
                );
            }
        }
    }

    /// Deliver the current appearance to a newly negotiated runtime.
    pub(crate) fn announce(&self) {
        let state = self.state();
        if let (Some(sink), Some(payload)) = (&state.sink, &state.appeared) {
            sink.native(Native::Extension {
                kind: "mc.body_appeared".into(),
                payload: payload.clone(),
            });
        }
    }

    /// A schema-checked-by-kind game notification. `data` is forwarded as its
    /// original JSON text, so decimals survive the float-free wire unchanged.
    pub(crate) fn notification(&self, method: &str, params: &str) -> Result<(), String> {
        let n: Notification = serde_json::from_str(params).map_err(|e| e.to_string())?;
        if n.body != self.body {
            return Ok(());
        }
        let kind = match method {
            "body.appeared" => "mc.body_appeared",
            "body.gone" => "mc.body_gone",
            "body.arrived" => "mc.body_arrived",
            "body.departed" => "mc.body_departed",
            "body.stopped" => "mc.body_stopped",
            "mc.state" | "mc.heard" | "mc.stuck" | "mc.clicked" => method,
            _ => return Ok(()),
        };
        let data: Value = serde_json::from_str(n.data.get()).map_err(|e| e.to_string())?;
        let payload = json!({"body": n.body, "seq": n.seq, "at": n.at, "data": n.data.get()});
        let killed = method == "body.gone" && data["reason"] == "killed";
        let mut state = self.state();
        match method {
            "body.appeared" => {
                state.guard.reset_route();
                state.route = data["capabilities"]["ops"].as_array().map(|ops| {
                    ops.iter()
                        .filter_map(|v| v.as_str().map(str::to_owned))
                        .collect()
                });
                state.online = data["owner"]["online"] == true;
                state.data_class = data["owner"]["data_class"].as_str().map(str::to_owned);
                state.owner = data["owner"]["player"].as_str().map(str::to_owned);
                state.appeared = Some(payload.clone());
            }
            "body.gone" | "body.departed" => {
                state.route = None;
                state.guard.reset_route();
                state.appeared = None;
                state.online = false;
            }
            "mc.state" => state.online = data["owner"]["online"] == true,
            // Delegates are heard too; only the owner sets the class.
            "mc.heard"
                if state.owner.is_some() && data["player"].as_str() == state.owner.as_deref() =>
            {
                if let Some(class) = data["data_class"].as_str() {
                    state.data_class = Some(class.to_owned());
                }
            }
            _ => {}
        }
        if let Some(sink) = &state.sink {
            sink.native(Native::Extension {
                kind: kind.into(),
                payload,
            });
        }
        // Latch only after the body state is cleared; `stop_all` takes the lock.
        // The latch revokes all grants, so the SDK may discard the event above;
        // the runtime then learns of the kill from its `kill` message.
        drop(state);
        if killed && let Some(kill) = self.kill.lock().unwrap_or_else(|e| e.into_inner()).clone() {
            kill.trigger("authenticated adapter kill");
        }
        Ok(())
    }

    /// A safety stop has gone unconfirmed for too long.
    pub(crate) fn stop_overdue(&self) -> bool {
        self.state()
            .stops
            .values()
            .any(|sent| sent.elapsed() >= STOP_ACK)
    }

    /// A terminal JSON-RPC response. An error means a safety stop was refused:
    /// the caller must drop the link, which cancels the body's tasks.
    pub(crate) fn response(
        &self,
        id: &str,
        result: Option<&str>,
        error: Option<&str>,
    ) -> Result<(), String> {
        let mut state = self.state();
        let parsed: Value = result
            .and_then(|r| serde_json::from_str(r).ok())
            .unwrap_or_default();
        if state.stops.remove(id).is_some() {
            // The game refuses every action for a body it has already frozen or
            // lost, so such a refusal confirms that no work is running.
            return match (parsed["status"].as_str(), parsed["code"].as_str()) {
                (Some("done"), _)
                | (Some("rejected"), Some("killed" | "unknown_body" | "switched_off")) => {
                    state.guard.stopped(id);
                    Ok(())
                }
                _ => Err("game refused a safety stop".into()),
            };
        }
        // Counted even for a cancelled action, whose flight is already gone.
        state.guard.receipt(id, &parsed);
        let Some(flight) = state.in_flight.remove(id) else {
            return Ok(());
        };
        // The runtime's own `mc.stop`: only `done` confirms it. The stopped
        // action stays in flight, so its receipt is still reported.
        if flight.op == "mc.stop" && parsed["status"] == "done" {
            state.guard.stopped(id);
        }
        let status = parsed["status"]
            .as_str()
            .filter(|s| ["done", "rejected", "failed", "cancelled", "timed_out"].contains(s))
            .unwrap_or("failed");
        let code = parsed["code"].as_str().filter(|c| c.len() <= 64);
        if code == Some("moderation_dropped")
            && let Some(text) = &flight.text
        {
            state.dropped.insert(text.clone());
        }
        let Some(sink) = state.sink.clone() else {
            return Ok(());
        };
        let mut data = result.or(error).unwrap_or("{}").to_owned();
        let (mut status, mut code) = (status, code.unwrap_or_default());
        // An oversized receipt would be discarded by the schema check: say so
        // and fail the action rather than report success without evidence.
        if data.len() > RESULT_DATA_MAX {
            data = json!({"truncated": true, "bytes": data.len()}).to_string();
            (status, code) = ("failed", "receipt_too_large");
        }
        sink.native(Native::Extension {
            kind: RESULT_EVENT.into(),
            payload: json!({"body": self.body, "id": flight.wire_id, "request": id,
                "op": flight.op, "status": status, "code": code, "data": data}),
        });
        sink.complete(
            &flight.token,
            match status {
                "done" => Ok(()),
                "cancelled" => Err(ApiError::new(Code::Cancelled, "game cancelled the action")),
                _ => Err(ApiError::unavailable("game did not confirm completion")),
            },
        );
        Ok(())
    }

    fn frame(&self, id: &str, op: &str, deadline_s: u64, args: &Value) -> String {
        json!({"jsonrpc": "2.0", "id": id, "method": op,
            "params": {"body": self.body, "deadline_s": deadline_s, "args": args}})
        .to_string()
    }

    fn send_stop(&self, state: &mut State) {
        state.next_id += 1;
        let id = format!("stop-{}", state.next_id);
        let text = self.frame(&id, "mc.stop", 5, &json!({}));
        if let Some(link) = &state.link
            && link
                .send(Frame {
                    text,
                    fence: None,
                    until: None,
                })
                .is_ok()
        {
            state.stops.insert(id, Instant::now());
        }
    }

    /// Text authority: only a reviewed exact line, within the owner's class
    /// budget, to an online owner, and never one moderation already dropped.
    fn text_allowed(state: &State, text: &str) -> bool {
        let Some(class @ ("minor" | "adult")) = state.data_class.as_deref() else {
            return false;
        };
        let rules: Value = serde_json::from_str(crate::REPLY_RULES).unwrap_or_default();
        state.online
            && !state.dropped.contains(text)
            && state.reply_chars[class]
                .as_u64()
                .is_some_and(|max| text.encode_utf16().count() as u64 <= max)
            && rules["answerApproved"]
                .as_array()
                .is_some_and(|a| a.iter().any(|v| v == text))
    }

    fn admit(&self, state: &State, req: &ActionRequest, now: u64) -> Result<u64, ApiError> {
        if !state.route.as_ref().is_some_and(|r| r.contains(&req.op)) {
            return Err(ApiError::unavailable(
                "body route or capability unavailable",
            ));
        }
        let remaining = req.deadline.saturating_sub(now) / 1_000_000;
        if remaining < 1 {
            return Err(ApiError::new(
                Code::DeadlineExceeded,
                "under one second left",
            ));
        }
        if req.op == "mc.reply"
            && !Self::text_allowed(state, req.args["text"].as_str().unwrap_or_default())
        {
            return Err(ApiError::denied("text_suppressed"));
        }
        state.guard.check(&req.op, &req.args)?;
        Ok(remaining.min(60))
    }
}

impl Backend for GameBackend {
    fn operations(&self) -> BTreeSet<String> {
        self.operations.clone()
    }
    fn bind(&self, sink: Sink) {
        self.state().sink = Some(sink);
    }
    fn preflight(&self, req: &ActionRequest, now: u64) -> Result<(), ApiError> {
        self.admit(&self.state(), req, now).map(|_| ())
    }
    fn execute(&self, req: &ActionRequest, now: u64) -> Result<(), ApiError> {
        let mut state = self.state();
        req.kill_fence.check()?;
        let deadline_s = self.admit(&state, req, now)?;
        state.next_id += 1;
        let id = format!("act-{}", state.next_id);
        let text = self.frame(&id, &req.op, deadline_s, &req.args);
        let flight = InFlight {
            token: req.id.clone(),
            wire_id: req.wire_id.clone(),
            op: req.op.clone(),
            text: req.args["text"].as_str().map(str::to_owned),
        };
        let left = Duration::from_micros(req.deadline.saturating_sub(now).min(3_600_000_000));
        let deadline = Instant::now() + left;
        let until = state
            .grant_until
            .map_or(deadline, |grant| grant.min(deadline));
        let sent = state.link.as_ref().is_some_and(|link| {
            link.send(Frame {
                text,
                fence: Some(req.kill_fence.clone()),
                until: Some(until),
            })
            .is_ok()
        });
        if !sent {
            return Err(ApiError::unavailable("game connection unavailable"));
        }
        state.guard.sent(&id, &req.op, &req.args);
        state.in_flight.insert(id, flight);
        Ok(())
    }
    fn cancel(&self, token: &str) {
        let mut state = self.state();
        let before = state.in_flight.len();
        state.in_flight.retain(|_, f| f.token != token);
        if state.in_flight.len() != before {
            self.send_stop(&mut state);
        }
    }
    fn revoke(&self, _coglet: &str) {
        self.stop_all();
    }
    fn stop_all(&self) {
        let mut state = self.state();
        state.in_flight.clear();
        self.send_stop(&mut state);
    }
}
