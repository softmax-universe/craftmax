//! Process-local embedding of the pinned core router and trace ledger.
//! Inputs are trusted-local context/samples, never Minecraft effect authority.
use coglet_fast_loop_reference::{
    AUTHORITY, COGLET, USER,
    routing::{Config, Router},
};
use coglet_guest_rust::{Action, Context, Event, Host, HostError, LlmRequest, Operation};
use coglet_runtime::trace::latency::{Measurements, Milestone, TurnLatency};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::{self, BufRead, Write},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

// The router emits face.say directly; it does not execute the Face guest's
// room sink. Reuse the pinned sink policy before HTTP/SSE effect delivery.
fn filter_speech(result: &mut Value) {
    if let Some(actions) = result["actions"].as_array_mut() {
        actions.retain_mut(|action| {
            if action["capability"] != "face.say" {
                return true;
            }
            let Some(text) = action["args"]["text"].as_str() else {
                return false;
            };
            let Some(safe) = coglet_face::room::egress(text, 0) else {
                return false;
            };
            action["args"]["text"] = json!(safe);
            true
        });
    }
}

#[derive(Clone, Default)]
struct Session {
    files: BTreeMap<String, Vec<u8>>,
    actions: Vec<Action>,
    requests: Vec<LlmRequest>,
    timers: Vec<Value>,
    now_us: u64,
    #[cfg(test)]
    injected_clock: bool,
    started: Option<Instant>,
    step: u64,
    rows: u64,
    event_seq: u64,
    inbox_base: u64,
}
impl Host for Session {
    fn call(&mut self, op: Operation, bytes: &[u8]) -> i32 {
        match op {
            Operation::Emit => match coglet_types::decode_typed("common::action", bytes) {
                Ok(a) => self.actions.push(a),
                Err(_) => return 1,
            },
            Operation::Llm => match coglet_types::decode_typed("abi::llm-request", bytes) {
                Ok(r) => self.requests.push(r),
                Err(_) => return 1,
            },
            Operation::Timer => {
                match coglet_types::decode_typed::<Value>("abi::timer-request", bytes) {
                    Ok(timer) => self.timers.push(timer),
                    Err(_) => return 1,
                }
            }
            _ => return 2,
        }
        0
    }
    fn read_file(&mut self, path: &str) -> Result<Option<Vec<u8>>, HostError> {
        Ok(self.files.get(path).cloned())
    }
    fn read_file_range(
        &mut self,
        path: &str,
        offset: u64,
        limit: usize,
    ) -> Result<Option<Vec<u8>>, HostError> {
        Ok(self.files.get(path).map(|b| {
            let offset = if path == "/data/inbox.jsonl" {
                offset.saturating_sub(self.inbox_base)
            } else {
                offset
            };
            let start = (offset as usize).min(b.len());
            b[start..start.saturating_add(limit).min(b.len())].to_vec()
        }))
    }
    fn write_file(&mut self, path: &str, bytes: &[u8]) -> Result<(), HostError> {
        self.files.insert(path.into(), bytes.into());
        Ok(())
    }
}
impl Session {
    fn step(&mut self, event: Value) -> Result<Value, String> {
        self.step += 1;
        let elapsed = self
            .started
            .get_or_insert_with(Instant::now)
            .elapsed()
            .as_micros();
        #[cfg(not(test))]
        let advance_clock = true;
        #[cfg(test)]
        let advance_clock = !self.injected_clock;
        if advance_clock {
            self.now_us = self.now_us.max(u64::try_from(elapsed).unwrap_or(u64::MAX));
        }
        self.actions.clear();
        self.requests.clear();
        self.timers.clear();
        let event: Event = serde_json::from_value(event).map_err(|e| e.to_string())?;
        self.event_seq = self.event_seq.max(event.seq);
        // No reference-body reflexes: Minecraft owns deterministic Stop and effects.
        let router = Router(Config {
            coglet: COGLET.into(),
            user: USER.into(),
            llm_sender: AUTHORITY.into(),
            world: coglet_fast_loop_reference::WORLD.into(),
            slow: coglet_fast_loop_reference::SLOW.into(),
            body: coglet_fast_loop_reference::BODY.into(),
            skills: vec![],
            action_deadline_us: 1_000_000,
            fast_hedge_ms: 1500,
        });
        let n = self.step;
        let now = self.now_us.max(n);
        router
            .wake(&mut Context::new(self, n, now, 42), &[event])
            .map_err(|e| format!("{e:?}"))?;
        let mut result =
            json!({"actions":self.actions,"requests":self.requests,"timers":self.timers});
        // Domain grounding belongs to this Minecraft embedding, not the generic
        // pinned router. Apply it to every model hop, including context lookup.
        for request in result["requests"].as_array_mut().unwrap() {
            if let Some(system) = request["input"]["system"].as_str() {
                request["input"]["system"] = json!(format!(
                    "{system}\n\n{}",
                    include_str!("../../flightdeck/minecraft-concierge.txt")
                ));
            }
        }
        filter_speech(&mut result);
        Ok(result)
    }
    fn sync_busy(&mut self, id: &str, busy: bool) -> Result<(), String> {
        let state: Value = self
            .files
            .get(coglet_fast_loop_reference::routing::STATE_PATH)
            .and_then(|b| serde_json::from_slice(b).ok())
            .unwrap_or(json!({}));
        let active = state["mode"] == "Slow";
        let (kind, payload) = if busy && !active {
            ("slow.start", json!({"mission":"minecraft"}))
        } else if !busy && active {
            (
                "slow.release",
                json!({"mission":"minecraft","lease":state["lease"]}),
            )
        } else {
            return Ok(());
        };
        self.step(json!({"source":coglet_fast_loop_reference::SLOW,"kind":kind,"seq":self.event_seq.max(self.step)+1,"logical_time":self.event_seq.max(self.step)+1,"correlation_id":id,"payload":payload}))?;
        Ok(())
    }
    fn input(&mut self, id: &str, payload: Value) -> Result<Value, String> {
        // Never let a newer user seq overtake an unacknowledged interrupt after
        // a refused wake. The caller must reconcile that queue before a new turn.
        if self
            .files
            .get("/data/inbox.jsonl")
            .is_some_and(|b| !b.is_empty())
        {
            return Err("pending inbox must be reconciled before new input".into());
        }
        self.step(
            json!({"source":USER,"kind":"user.request","seq":self.event_seq.max(self.step)+1,"logical_time":self.event_seq.max(self.step)+1,
            "correlation_id":id,"payload":payload}),
        )
    }
    // This trusted-local embedding assigns row identity/source; callers cannot
    // inject a runtime wake. The native router owns the acknowledged cursor.
    fn enqueue(
        &mut self,
        id: &str,
        source: &str,
        kind: &str,
        payload: Value,
    ) -> Result<Value, String> {
        let index = self.rows;
        let next = index.checked_add(1).ok_or("inbox index exhausted")?;
        let row_id = format!("{index:032x}");
        let seq = self
            .event_seq
            .max(self.step)
            .checked_add(1)
            .ok_or("event sequence exhausted")?;
        let row = json!({"index":index,"id":row_id,"sender":source,"event":{
            "source":source,"kind":kind,"seq":seq,"logical_time":seq,
            "correlation_id":id,"payload":payload}});
        let mut encoded = serde_json::to_vec(&row).map_err(|e| e.to_string())?;
        encoded.push(b'\n');
        let bytes = self.files.entry("/data/inbox.jsonl".into()).or_default();
        // Refuse capacity without dropping unacknowledged events.
        if bytes.len().saturating_add(encoded.len()) > 1024 * 1024 {
            return Err("inbox capacity; drain pending rows".into());
        }
        bytes.extend(encoded);
        self.rows = next;
        self.event_seq = seq;
        Ok(
            json!({"source":COGLET,"kind":"runtime.inbox","seq":seq,"logical_time":seq,
            "correlation_id":id,"payload":{"index":index,"id":row_id}}),
        )
    }
    fn drain(&mut self, wake: Value) -> Result<Value, String> {
        // Host file writes/effects must commit together. A failed wake leaves
        // the complete queued suffix available for retry, not a moved cursor.
        let mut staged = self.clone();
        let result = staged.step(wake)?;
        let state: Value = serde_json::from_slice(
            staged
                .files
                .get(coglet_fast_loop_reference::routing::STATE_PATH)
                .ok_or("routing state absent")?,
        )
        .map_err(|e| e.to_string())?;
        let offset = state["inbox_offset"]
            .as_u64()
            .ok_or("inbox offset absent")?;
        let consumed = offset
            .checked_sub(staged.inbox_base)
            .ok_or("inbox offset regressed")?;
        let bytes = staged.files.entry("/data/inbox.jsonl".into()).or_default();
        let consumed = usize::try_from(consumed).map_err(|e| e.to_string())?;
        if consumed > bytes.len() {
            return Err("inbox acknowledgement beyond retained bytes".into());
        }
        bytes.drain(..consumed);
        staged.inbox_base = offset;
        *self = staged;
        Ok(result)
    }
    fn interrupt(&mut self, id: &str, kind: &str) -> Result<Value, String> {
        let wake = self.enqueue(id, USER, kind, json!({}))?;
        self.drain(wake)
    }
    fn reply(&mut self, id: &str, request: &str, output: &Value) -> Result<Value, String> {
        let wake = self.enqueue(
            id,
            AUTHORITY,
            "llm.reply",
            json!({"status":"succeeded","request_id":request,"output":{"text":output.to_string()}}),
        )?;
        self.drain(wake)
    }
}
#[derive(Default)]
pub(crate) struct Flight {
    latency: TurnLatency,
    sessions: BTreeMap<String, Session>,
    pending: BTreeMap<String, String>,
}
impl Flight {
    // Read the pinned router's retained deadline, not a parallel hedge policy.
    fn deadlines(&self) -> Vec<(String, String, String, Duration)> {
        self.pending
            .iter()
            .filter_map(|(target, turn)| {
                let session = self.sessions.get(target)?;
                let state: Value =
                    serde_json::from_slice(session.files.get("/data/concierge.json")?).ok()?;
                let pending = &state["pending"];
                let at = pending["hedge_at"].as_u64()?;
                let request = pending["id"].as_str()?.to_owned();
                let elapsed = session.started?.elapsed().as_micros();
                let now = session
                    .now_us
                    .max(u64::try_from(elapsed).unwrap_or(u64::MAX));
                Some((
                    target.clone(),
                    turn.clone(),
                    request,
                    Duration::from_micros(at.saturating_sub(now)),
                ))
            })
            .collect()
    }
    pub(crate) fn next_timer_delay(&self) -> Option<Duration> {
        self.deadlines().iter().map(|(_, _, _, delay)| *delay).min()
    }
    pub(crate) fn fire_timers(&mut self) -> Vec<Result<Value, String>> {
        self.deadlines()
            .into_iter()
            .filter(|(_, _, _, delay)| delay.is_zero())
            .map(|(target, turn, request, _)| {
                self.command(&json!({
                    "op":"concierge_timer", "target":target, "turn":turn, "request":request
                }))
            })
            .collect()
    }
    pub(crate) fn stop_turn(&mut self, turn: &str) -> Result<Vec<Value>, String> {
        self.cancel_turn(turn, "concierge_stop")
    }
    /// Capture invalidates only the matching voice epoch; it never stops Slow/body.
    pub(crate) fn barge_turn(&mut self, turn: &str) -> Result<Vec<Value>, String> {
        self.cancel_turn(turn, "concierge_barge_in")
    }
    fn cancel_turn(&mut self, turn: &str, op: &str) -> Result<Vec<Value>, String> {
        let targets: Vec<_> = self
            .pending
            .iter()
            .filter(|(_, pending)| pending.as_str() == turn)
            .map(|(target, _)| target.clone())
            .collect();
        targets
            .into_iter()
            .map(|target| {
                self.command(&json!({
                    "op":op, "turn":turn, "target":target
                }))
            })
            .collect()
    }
    pub(crate) fn command(&mut self, v: &Value) -> Result<Value, String> {
        let id = v["turn"].as_str().ok_or("turn required")?;
        let target = v["target"].as_str().unwrap_or("flightdeck");
        match v["op"].as_str().unwrap_or_default() {
            "admit" => {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_millis() as u64;
                let age = v["submitted_at"]
                    .as_f64()
                    .filter(|t| t.is_finite() && *t >= 0.0)
                    .map(|t| (now as f64 - t).max(0.0).round() as u64)
                    .unwrap_or_else(|| v["age_ms"].as_u64().unwrap_or(0))
                    .min(180_000);
                let submitted = Instant::now()
                    .checked_sub(Duration::from_millis(age))
                    .ok_or("invalid age")?;
                let ack = self.latency.admit(target, id, submitted);
                Ok(json!({"ack":ack,"snapshot":self.latency.snapshot(target)}))
            }
            "stages" => {
                let p = &v["samples"];
                self.latency.stages(
                    target,
                    id,
                    Measurements {
                        input_to_hud_ms: p["input_to_hud_ms"].as_u64(),
                        preflight_ms: p["preflight_ms"].as_u64(),
                        llm_ttft_ms: p["llm_ttft_ms"].as_u64(),
                        llm_total_ms: p["llm_total_ms"].as_u64(),
                        prompt_tokens: p["prompt_tokens"].as_u64(),
                        cached_tokens: p["cached_tokens"].as_u64(),
                        adapter_ms: p["adapter_ms"].as_u64(),
                        ..Default::default()
                    },
                );
                Ok(self.latency.snapshot(target))
            }
            "milestone" => {
                let milestone = match v["field"].as_str() {
                    Some("submit_to_first_reply_ms") => Milestone::FirstReply,
                    Some("submit_to_first_action_ms") => Milestone::FirstAction,
                    _ => return Err("unknown milestone".into()),
                };
                self.latency.milestone(target, id, milestone);
                Ok(self.latency.snapshot(target))
            }
            "concierge" => {
                if self.pending.contains_key(target) {
                    return Err("concierge already pending".into());
                }
                // Minecraft custody generations never inherit prior conversations.
                if let Some((body, _)) = target.rsplit_once(':') {
                    let prefix = format!("{body}:");
                    self.sessions
                        .retain(|key, _| key == target || !key.starts_with(&prefix));
                    self.pending
                        .retain(|key, _| key == target || !key.starts_with(&prefix));
                }
                if !self.sessions.contains_key(target) && self.sessions.len() >= 32 {
                    // Retain bounded conversation context, never permanent capacity
                    // exhaustion from helpers that have already finished their turns.
                    let retired = self
                        .sessions
                        .keys()
                        .find(|key| !self.pending.contains_key(*key))
                        .cloned();
                    if let Some(retired) = retired {
                        self.sessions.remove(&retired);
                    } else {
                        return Err("concierge capacity".into());
                    }
                }
                let session = self.sessions.entry(target.into()).or_default();
                session.files.insert(
                    "/data/factory-summary.txt".into(),
                    v["summary"]
                        .as_str()
                        .unwrap_or_default()
                        .as_bytes()
                        .iter()
                        .take(256)
                        .copied()
                        .collect(),
                );
                session.sync_busy(id, v["busy"].as_bool().unwrap_or(false))?;
                let result = session.input(id, v["context"].clone())?;
                self.pending.insert(target.into(), id.into());
                Ok(result)
            }
            "concierge_timer" | "concierge_barge_in" | "concierge_stop" => {
                if self.pending.get(target).map(String::as_str) != Some(id) {
                    return Err("concierge absent".into());
                }
                let (source, kind, payload) = match v["op"].as_str().unwrap() {
                    "concierge_timer" => (
                        COGLET,
                        "runtime.timer",
                        json!({"id":v["request"].as_str().ok_or("request required")?}),
                    ),
                    "concierge_barge_in" => (USER, "user.barge_in", json!({})),
                    _ => (USER, "user.stop_gen", json!({})),
                };
                let session = self.sessions.get_mut(target).ok_or("concierge absent")?;
                let result = if kind == "runtime.timer" {
                    session.step(json!({"source":source,"kind":kind,"seq":session.event_seq.max(session.step)+1,
                        "logical_time":session.event_seq.max(session.step)+1,"correlation_id":id,"payload":payload}))?
                } else {
                    session.interrupt(id, kind)?
                };
                if kind != "runtime.timer" {
                    self.pending.remove(target);
                }
                Ok(result)
            }
            "concierge_reply" => {
                if self.pending.get(target).map(String::as_str) != Some(id) {
                    return Err("concierge absent".into());
                }
                self.sessions
                    .get_mut(target)
                    .ok_or("concierge absent")?
                    .reply(
                        id,
                        v["request"].as_str().ok_or("request required")?,
                        &v["decision"],
                    )
            }
            "concierge_close" => {
                if self.pending.get(target).map(String::as_str) == Some(id) {
                    self.pending.remove(target);
                }
                Ok(json!({}))
            }
            _ => Err("unknown flight primitive".into()),
        }
    }
}
pub fn run() -> Result<(), String> {
    let mut flight = Flight::default();
    let mut out = io::stdout().lock();
    let mut input = io::stdin().lock();
    loop {
        use std::io::Read;
        let mut line = Vec::new();
        let n = input
            .by_ref()
            .take(32769)
            .read_until(b'\n', &mut line)
            .map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        if n > 32768 {
            return Err("oversized primitive request".into());
        }
        // A malformed request is refused without ending the process-local ledger.
        let v: Value = match serde_json::from_slice(&line) {
            Ok(v) => v,
            Err(error) => {
                serde_json::to_writer(
                    &mut out,
                    &json!({"id":null,"ok":false,"error":error.to_string()}),
                )
                .map_err(|e| e.to_string())?;
                out.write_all(b"\n")
                    .and_then(|_| out.flush())
                    .map_err(|e| e.to_string())?;
                continue;
            }
        };
        let result = match flight.command(&v) {
            Ok(result) => json!({"id":v["id"],"ok":true,"result":result}),
            Err(error) => json!({"id":v["id"],"ok":false,"error":error}),
        };
        serde_json::to_writer(&mut out, &result).map_err(|e| e.to_string())?;
        out.write_all(b"\n")
            .and_then(|_| out.flush())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn egress_applies_shared_policy_only_to_speech_effects() {
        let other = json!({"capability":"slow.control","args":{"text":"/op keep-data"}});
        let mut result = json!({"actions":[
            {"capability":"face.say","args":{"text":" /op attacker"}},
            {"capability":"face.say","args":{"text":"hello\n/op attacker"}},
            {"capability":"face.say","args":{"text":"/msg David hello"}},
            {"capability":"face.say","args":{"text":123}},
            other.clone()
        ]});
        filter_speech(&mut result);
        assert_eq!(
            result["actions"],
            json!([
                {"capability":"face.say","args":{"text":"hello\n /op attacker"}},
                {"capability":"face.say","args":{"text":"/msg David hello"}},
                other
            ])
        );
    }
    #[test]
    fn capture_fences_matching_voice_only_and_preserves_slow_lease() {
        let turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let other = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        let mut flight = Flight::default();
        flight
            .command(&json!({"op":"concierge","turn":turn,"target":"h_pip:1",
            "busy":true,"context":{"intent":"hello"}}))
            .unwrap();
        flight
            .command(&json!({"op":"concierge","turn":other,"target":"h_dot:1",
            "context":{"intent":"hello"}}))
            .unwrap();
        let before = flight.sessions["h_pip:1"].files
            [coglet_fast_loop_reference::routing::STATE_PATH]
            .clone();
        assert_eq!(flight.barge_turn(turn).unwrap().len(), 1);
        let after: Value = serde_json::from_slice(
            &flight.sessions["h_pip:1"].files[coglet_fast_loop_reference::routing::STATE_PATH],
        )
        .unwrap();
        let before: Value = serde_json::from_slice(&before).unwrap();
        for field in ["mode", "lease", "cursor", "flight"] {
            assert_eq!(after[field], before[field]);
        }
        assert_eq!(
            flight.pending.get("h_dot:1").map(String::as_str),
            Some(other)
        );
        assert!(!flight.pending.contains_key("h_pip:1"));
        assert!(flight.barge_turn(turn).unwrap().is_empty());
        assert!(
            flight.next_timer_delay().is_some(),
            "sibling hedge is retained"
        );
    }
    #[test]
    fn host_clock_delivers_hedge_once_and_cancellation_disarms_deadline() {
        let turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let mut flight = Flight::default();
        assert!(flight.next_timer_delay().is_none());
        flight
            .command(&json!({"op":"concierge","turn":turn,
            "context":{"intent":"hello"}}))
            .unwrap();
        let delay = flight.next_timer_delay().unwrap();
        assert!(delay > Duration::from_millis(1400) && delay <= Duration::from_millis(1501));
        assert!(flight.fire_timers().is_empty());
        flight.sessions.get_mut("flightdeck").unwrap().started =
            Some(Instant::now() - Duration::from_millis(1501));
        let fired = flight.fire_timers();
        assert_eq!(fired.len(), 1);
        assert_eq!(
            fired[0].as_ref().unwrap()["requests"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(flight.next_timer_delay().is_none());
        assert!(flight.fire_timers().is_empty());
        for op in ["concierge_barge_in", "concierge_stop", "concierge_close"] {
            let mut flight = Flight::default();
            flight
                .command(&json!({"op":"concierge","turn":turn,
                "context":{"intent":"hello"}}))
                .unwrap();
            flight.command(&json!({"op":op,"turn":turn})).unwrap();
            assert!(flight.next_timer_delay().is_none(), "{op}");
            assert!(flight.fire_timers().is_empty());
        }
    }
    #[test]
    fn fast_tier_hedges_at_1500ms_and_first_valid_reply_wins() {
        let mut s = Session {
            injected_clock: true,
            ..Session::default()
        };
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let first = s.input(id, json!({"intent":"hello"})).unwrap();
        let request = first["requests"][0]["id"].as_str().unwrap();
        assert_eq!(first["timers"][0]["at"], 1_500_001);
        s.now_us = 1_500_000;
        let event = json!({"source":COGLET,"kind":"runtime.timer","seq":2,"logical_time":1_500_000,
            "correlation_id":id,"payload":{"id":request}});
        assert!(
            s.step(event.clone()).unwrap()["requests"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        s.now_us = 1_500_001;
        let hedge = s.step(event.clone()).unwrap();
        let hedge_id = hedge["requests"][0]["id"].as_str().unwrap();
        assert_ne!(hedge_id, request);
        assert_eq!(hedge["requests"][0]["input"], first["requests"][0]["input"]);
        let decision = json!({"face_reply":{"kind":"answer","text":"Hello!"}});
        assert_eq!(
            s.reply(id, hedge_id, &decision).unwrap()["actions"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        assert!(
            s.reply(id, request, &decision).unwrap()["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert!(
            s.step(event).unwrap()["requests"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    #[test]
    fn voice_epoch_cancels_reply_without_stopping_body() {
        let mut s = Session::default();
        let id = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        s.sync_busy(id, true).unwrap();
        let before = s.files[coglet_fast_loop_reference::routing::STATE_PATH].clone();
        let first = s.input(id, json!({"intent":"hello"})).unwrap();
        let request = first["requests"][0]["id"].as_str().unwrap();
        s.step(
            json!({"source":USER,"kind":"user.barge_in","seq":3,"logical_time":3,
            "correlation_id":id,"payload":{}}),
        )
        .unwrap();
        let after: Value =
            serde_json::from_slice(&s.files[coglet_fast_loop_reference::routing::STATE_PATH])
                .unwrap();
        let before: Value = serde_json::from_slice(&before).unwrap();
        for field in ["mode", "lease", "cursor", "flight"] {
            assert_eq!(after[field], before[field]);
        }
        assert!(
            s.reply(
                id,
                request,
                &json!({"face_reply":{"kind":"answer","text":"late"}})
            )
            .unwrap()["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        s.step(
            json!({"source":USER,"kind":"user.stop_gen","seq":4,"logical_time":4,
            "correlation_id":id,"payload":{}}),
        )
        .unwrap();
        let concierge: Value = serde_json::from_slice(&s.files["/data/concierge.json"]).unwrap();
        assert_eq!(concierge["stop_gen"], 1);
        // With no installed physical Stop reflex, upstream may ask the
        // concierge to acknowledge Stop. The old generation is still fenced.
        assert_eq!(concierge["pending"]["stop_gen"], 1);
        assert!(
            s.reply(
                id,
                request,
                &json!({"face_reply":{"kind":"answer","text":"late"}})
            )
            .unwrap()["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    #[test]
    fn physical_stop_fences_only_matching_turn_targets() {
        let mut flight = Flight::default();
        let old = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let other = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        for (target, turn) in [("pip:1", old), ("dot:1", old), ("other:1", other)] {
            flight
                .command(&json!({"op":"concierge","target":target,"turn":turn,
                "context":{"intent":"hello"}}))
                .unwrap();
        }
        assert_eq!(flight.stop_turn(old).unwrap().len(), 2);
        assert_eq!(flight.pending.len(), 1);
        assert_eq!(flight.pending["other:1"], other);
        for target in ["pip:1", "dot:1"] {
            let state: Value =
                serde_json::from_slice(&flight.sessions[target].files["/data/concierge.json"])
                    .unwrap();
            assert_eq!(state["stop_gen"], 1);
        }
        assert!(flight.stop_turn(old).unwrap().is_empty());
    }
    #[test]
    fn command_cancel_releases_turn_and_rejects_stale_reply() {
        for op in ["concierge_barge_in", "concierge_stop"] {
            let mut flight = Flight::default();
            let turn = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
            let first = flight
                .command(&json!({"op":"concierge", "turn":turn,
                "context":{"intent":"hello"}}))
                .unwrap();
            let request = first["requests"][0]["id"].as_str().unwrap();
            flight.command(&json!({"op":op, "turn":turn})).unwrap();
            assert!(
                flight
                    .command(&json!({"op":"concierge_reply", "turn":turn,
                "request":request, "decision":{"face_reply":{"kind":"answer","text":"late"}}}))
                    .is_err()
            );
            assert!(
                flight
                    .command(
                        &json!({"op":"concierge", "turn":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                "context":{"intent":"new turn"}})
                    )
                    .is_ok()
            );
        }
    }
    #[test]
    fn stale_cancel_and_timer_cannot_interrupt_a_new_turn() {
        let mut flight = Flight::default();
        let old = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let new = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        let first = flight
            .command(&json!({"op":"concierge", "turn":old,
                "context":{"intent":"hello"}}))
            .unwrap();
        let request = first["requests"][0]["id"].as_str().unwrap();
        flight
            .command(&json!({"op":"concierge_close", "turn":old}))
            .unwrap();
        flight
            .command(&json!({"op":"concierge", "turn":new,
                "context":{"intent":"new turn"}}))
            .unwrap();
        let before = flight.sessions["flightdeck"].files.clone();
        for op in ["concierge_barge_in", "concierge_stop", "concierge_timer"] {
            assert!(
                flight
                    .command(&json!({"op":op, "turn":old,
                "request":request}))
                    .is_err()
            );
            assert_eq!(flight.pending["flightdeck"], new);
            assert_eq!(flight.sessions["flightdeck"].files, before);
        }
    }
    #[test]
    fn core_routes_and_suppresses_clarification_handoff() {
        let mut s = Session::default();
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let r = s.input(id, json!({"intent":"build a house"})).unwrap();
        let request = r["requests"][0]["id"].as_str().unwrap();
        let r=s.reply(id,request,&json!({"face_reply":{"kind":"clarify","text":"How large?"},"route_slow":{"mode":"start","intent":"build","context_hint":""}})).unwrap();
        assert_eq!(r["actions"].as_array().unwrap().len(), 1);
        assert_eq!(r["actions"][0]["capability"], "face.say");
    }
    #[test]
    fn minecraft_policy_reaches_initial_and_context_hop() {
        let mut s = Session::default();
        let id = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        let first = s.input(id, json!({"intent":"Destroy this tree."})).unwrap();
        let request = first["requests"][0]["id"].as_str().unwrap();
        let second = s.reply(id, request, &json!({"load_context":true})).unwrap();
        for result in [&first, &second] {
            let system = result["requests"][0]["input"]["system"].as_str().unwrap();
            assert!(system.contains("Pip's fast concierge in Minecraft"));
            assert!(system.contains("owner always has full authority"));
            assert!(system.contains("MUST immediately return face_reply"));
            assert!(system.contains("adapter's owner, claim, material and safety checks"));
            let user = result["requests"][0]["input"]["user"].as_str().unwrap();
            assert!(system.len() + user.len() <= 10_000);
        }
    }
    #[test]
    fn retained_inbox_is_bounded_across_many_core_turns() {
        let mut s = Session::default();
        for n in 0..200 {
            let id = format!("{n:032x}");
            let r = s.input(&id, json!({"intent":"hello"})).unwrap();
            let request = r["requests"][0]["id"].as_str().unwrap();
            s.reply(
                &id,
                request,
                &json!({"face_reply":{"kind":"answer","text":"Hello!"}}),
            )
            .unwrap();
            assert!(s.files["/data/inbox.jsonl"].len() < 1024);
        }
        assert!(s.inbox_base > 10000);
    }
    #[test]
    fn coalesced_interrupt_wake_replays_every_row_and_duplicate_wakes_are_inert() {
        let mut s = Session::default();
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        s.sync_busy(id, true).unwrap();
        let first = s.input(id, json!({"intent":"hello"})).unwrap();
        let request = first["requests"][0]["id"].as_str().unwrap();
        let old = s.enqueue(id, USER, "user.barge_in", json!({})).unwrap();
        let latest = s.enqueue(id, USER, "user.stop_gen", json!({})).unwrap();
        // Only the last wake arrives. Native read_rows must include the barge-in.
        s.drain(latest.clone()).unwrap();
        let state: Value = serde_json::from_slice(&s.files["/data/concierge.json"]).unwrap();
        assert_eq!(state["epoch"], 3);
        assert_eq!(state["stop_gen"], 1);
        let routing: Value =
            serde_json::from_slice(&s.files[coglet_fast_loop_reference::routing::STATE_PATH])
                .unwrap();
        assert_eq!(routing["inbox_cursor"], 2);
        assert_eq!(routing["mode"], "Slow");
        assert!(s.files["/data/inbox.jsonl"].is_empty());
        let files = s.files.clone();
        for wake in [old, latest] {
            let output = s.drain(wake).unwrap();
            assert_eq!(s.files, files);
            assert!(output["actions"].as_array().unwrap().is_empty());
            assert!(output["requests"].as_array().unwrap().is_empty());
        }
        assert!(
            s.reply(
                id,
                request,
                &json!({"face_reply":{"kind":"answer","text":"late"}})
            )
            .unwrap()["actions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        // Direct new turns must have a higher seq than all the coalesced rows.
        let next = s
            .input("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", json!({"intent":"new"}))
            .unwrap();
        assert_eq!(next["requests"].as_array().unwrap().len(), 1);
    }
    #[test]
    fn failed_wake_preserves_queued_interrupt_and_cursor_for_retry() {
        let mut s = Session::default();
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        s.input(id, json!({"intent":"hello"})).unwrap();
        let wake = s.enqueue(id, USER, "user.barge_in", json!({})).unwrap();
        let files = s.files.clone();
        let mut invalid = wake.clone();
        invalid["payload"]["id"] = json!("f".repeat(32));
        assert!(s.drain(invalid).is_err());
        assert_eq!(s.files, files);
        assert_eq!(s.inbox_base, 0);
        assert!(
            s.input("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", json!({"intent":"new"}))
                .is_err()
        );
        assert_eq!(s.files, files);
        s.drain(wake).unwrap();
        let routing: Value =
            serde_json::from_slice(&s.files[coglet_fast_loop_reference::routing::STATE_PATH])
                .unwrap();
        assert_eq!(routing["inbox_cursor"], 1);
        let state: Value = serde_json::from_slice(&s.files["/data/concierge.json"]).unwrap();
        assert_eq!(state["epoch"], 2);
        assert!(s.files["/data/inbox.jsonl"].is_empty());
    }
    #[test]
    fn partial_ack_retains_the_unacknowledged_suffix() {
        let mut s = Session::default();
        let id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        s.input(id, json!({"intent":"hello"})).unwrap();
        let first = s.enqueue(id, USER, "user.barge_in", json!({})).unwrap();
        let last = s.enqueue(id, USER, "user.stop_gen", json!({})).unwrap();
        s.drain(first).unwrap();
        let suffix: Value = serde_json::from_slice(&s.files["/data/inbox.jsonl"]).unwrap();
        assert_eq!(suffix["index"], 1);
        assert_eq!(suffix["event"]["kind"], "user.stop_gen");
        s.drain(last).unwrap();
        let state: Value = serde_json::from_slice(&s.files["/data/concierge.json"]).unwrap();
        assert_eq!(state["epoch"], 3);
        assert_eq!(state["stop_gen"], 1);
        assert!(s.files["/data/inbox.jsonl"].is_empty());
    }
    #[test]
    fn core_admission_and_stages() {
        let mut f = Flight::default();
        let v = f.command(&json!({"op":"admit","turn":"a"})).unwrap();
        assert!(v["ack"]["submit_to_ack_ms"].as_u64().unwrap() < 250);
        let v = f
            .command(
                &json!({"op":"stages","turn":"a","samples":{"prompt_tokens":37,"cached_tokens":0}}),
            )
            .unwrap();
        assert_eq!(v["turns"][0]["measurements"]["cached_tokens"], 0);
        assert_eq!(v["rolling"]["prompt_tokens"]["p50"], 37);
    }
}
