//! Minecraft inspection projection. Durable history is never execution authority.
mod coglets;
mod intentions;

use crate::Result;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::AtomicBool},
};

pub(crate) type Shared = Arc<Mutex<Telemetry>>;
pub(crate) struct Telemetry {
    db: Connection,
    pub root: PathBuf,
    pub paused: Arc<AtomicBool>,
    pub rcon_enabled: bool,
    pub session: Value,
    pub connected: bool,
    pub bodies: Value,
    pub state: Value,
    pub product: Value,
    pub binding: Value,
    pub factory_path: Option<PathBuf>,
    pub selected: Value,
    states: BTreeMap<String, Value>,
    pub selection_epoch: u64,
    pub(crate) panels: Value,
    sequence: u64,
    pub(crate) voice_attempts: BTreeSet<String>,
    pub(crate) wal_meta: intentions::WalMeta,
    pub(crate) factory_tasks_cache: Value,
    pub(crate) product_stats: intentions::GuestStats,
    pub(crate) intentions: VecDeque<intentions::IntentionEntry>,
    pub(crate) committed_errors: VecDeque<Value>,
    pub(crate) runtime_errors: VecDeque<Value>,
    pub(crate) guest_fault_count: u64,
    pub(crate) recent_traces: VecDeque<Value>,
    pub(crate) active_hud: Value,
    pub(crate) recent_voice_turns: VecDeque<Value>,
    pub(crate) cleared_hud_turns: VecDeque<String>,
}
impl Telemetry {
    pub fn open(root: &Path) -> Result<Shared> {
        let db = Connection::open(root.join("inspection.sqlite")).map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS chat(id TEXT PRIMARY KEY, role TEXT NOT NULL, text TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS trace(seq INTEGER PRIMARY KEY AUTOINCREMENT, entry TEXT NOT NULL);")
            .map_err(|e| e.to_string())?;
        let wal_meta = intentions::read_wal_meta(root);
        Ok(Arc::new(Mutex::new(Self {
            db,
            root: root.to_path_buf(),
            paused: Arc::new(AtomicBool::new(false)),
            rcon_enabled: false,
            session: Value::Null,
            connected: false,
            bodies: Value::Null,
            state: Value::Null,
            product: Value::Null,
            binding: Value::Null,
            factory_path: None,
            selected: Value::Null,
            states: Default::default(),
            selection_epoch: 0,
            panels: json!({"memory":[],"build-plan":[],"spend":[],"chat":[]}),
            sequence: 0,
            voice_attempts: Default::default(),
            wal_meta,
            factory_tasks_cache: Value::Null,
            product_stats: Default::default(),
            intentions: Default::default(),
            committed_errors: Default::default(),
            runtime_errors: Default::default(),
            guest_fault_count: 0,
            recent_traces: Default::default(),
            active_hud: Value::Null,
            recent_voice_turns: Default::default(),
            cleared_hud_turns: Default::default(),
        })))
    }
    pub fn refresh_caches(&mut self) {
        self.wal_meta = intentions::read_wal_meta(&self.root);
        self.factory_tasks_cache = self.factory_tasks();
    }
    pub fn record_command_error(&mut self, error: &str, guest_fault: bool) {
        if guest_fault {
            self.guest_fault_count += 1;
        }
        if self.runtime_errors.len() >= 32 {
            self.runtime_errors.pop_front();
        }
        self.runtime_errors.push_back(json!({
            "source": if guest_fault { "product" } else { "daemon" },
            "severity": if guest_fault { "error" } else { "warning" },
            "title": if guest_fault { "Guest runtime fault" } else { "Command refused" },
            "detail": intentions::sanitize_s8(error),
            "correlation_id": Value::Null,
        }));
    }
    pub fn mark_hud_turn_cleared(&mut self, norm_turn: Option<&str>) {
        let Some(norm_turn) = norm_turn.filter(|s| !s.is_empty()) else {
            return;
        };
        if self.cleared_hud_turns.iter().any(|t| t == norm_turn) {
            return;
        }
        if self.cleared_hud_turns.len() >= 256 {
            self.cleared_hud_turns.pop_front();
        }
        self.cleared_hud_turns.push_back(norm_turn.to_owned());
    }
    pub fn is_hud_turn_cleared(&self, norm_turn: Option<&str>) -> bool {
        norm_turn
            .filter(|s| !s.is_empty())
            .is_some_and(|norm| self.cleared_hud_turns.iter().any(|t| t == norm))
    }
    pub fn coglet_state_frame(&self) -> Value {
        json!({
            "coglets": coglets::coglets_array(self, &self.factory_tasks_cache),
            "deck": intentions::deck_meta(self, &self.factory_tasks_cache),
        })
    }
    fn chat(&self, id: &str, role: &str, text: &str) -> Result<()> {
        self.db
            .execute(
                "INSERT OR IGNORE INTO chat VALUES(?1,?2,?3)",
                params![id, role, text],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    // Rebuild inspection from verified native commits, including a commit whose
    // projection was interrupted by process loss. Never feed recovered outboxes
    // to the execution pump, and never restore a prior connection's binding.
    pub fn recover(&mut self, records: &[Value]) -> Result<()> {
        self.db
            .execute_batch("BEGIN IMMEDIATE; DELETE FROM chat;")
            .map_err(|e| e.to_string())?;
        self.product = Value::Null;
        self.product_stats = Default::default();
        self.intentions.clear();
        self.committed_errors.clear();
        self.guest_fault_count = 0;
        self.refresh_caches();
        let result = records
            .iter()
            .filter(|r| r["status"] == "committed")
            .try_for_each(|r| self.committed(r));
        match result {
            Ok(()) => self.db.execute_batch("COMMIT").map_err(|e| e.to_string()),
            Err(e) => {
                let _ = self.db.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }
    pub fn committed(&mut self, journal: &Value) -> Result<()> {
        let prev = intentions::PrevSnapshot::capture(&self.product);
        for event in journal["events"].as_array().into_iter().flatten() {
            if event["source"] == crate::guests::USER
                && matches!(event["kind"].as_str(), Some("user.request" | "user.steer"))
            {
                let text = event["payload"]["intent"]
                    .as_str()
                    .or_else(|| event["payload"]["text"].as_str());
                if let Some(text) = text {
                    self.chat(
                        &format!(
                            "{}:{}",
                            event["correlation_id"].as_str().unwrap_or_default(),
                            event["seq"]
                        ),
                        "user",
                        text,
                    )?;
                }
            }
        }
        for a in journal["actions"].as_array().into_iter().flatten() {
            if a["capability"] == "face.say" {
                if let (Some(id), Some(text)) = (a["id"].as_str(), a["args"]["text"].as_str()) {
                    self.chat(id, "cogent", text)?;
                }
            }
        }
        if let Some(raw) = journal["output_files"]["/data/minecraft-product.json"].as_str() {
            self.product = serde_json::from_slice(&hex::decode(raw).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        }
        intentions::ingest_committed_journal(self, journal, &prev);
        Ok(())
    }
    pub fn action_authorized(&self, action: &Value) -> bool {
        let owner = &self.state["data"]["owner"];
        self.connected
            && self.binding["turn"] == self.product["active"]["correlation"]
            && self.binding["body"].is_string()
            && self.binding["body"] == self.state["body"]
            && self
                .bodies
                .as_array()
                .is_some_and(|bodies| bodies.iter().any(|b| b["body"] == self.binding["body"]))
            && self.session.is_string()
            && self.binding["session"] == self.session
            && self.product["active"]["flight"]["id"] == *action
            && owner["online"] == true
            && ["player", "stop_epoch", "presence_epoch", "delegation_epoch"]
                .iter()
                .all(|k| owner[k] == self.binding["owner"][k])
    }
    pub fn wire(&mut self, wire: &Value) {
        if wire["method"] == "mc.state" {
            if let Some(body) = wire["params"]["body"].as_str() {
                if !self.connected
                    || !self
                        .bodies
                        .as_array()
                        .is_some_and(|bodies| bodies.iter().any(|entry| entry["body"] == body))
                {
                    return;
                }
                self.states.insert(body.into(), wire["params"].clone());
                if self.selected.is_null()
                    && (std::env::var("CRAFTMAX_BODY").ok().as_deref() == Some(body)
                        || self
                            .bodies
                            .as_array()
                            .is_some_and(|b| b.len() == 1 && b[0]["body"] == body))
                {
                    self.selected = json!(body);
                }
                if self.selected == body {
                    self.state = wire["params"].clone();
                }
            }
            // A state is authenticated by this connection, but cannot establish a roster.
        }
        if wire["method"] == "body.appeared" {
            if let Some(bodies) = self.bodies.as_array_mut() {
                bodies.retain(|b| b["body"] != wire["params"]["body"]);
                bodies.push(wire["params"].clone());
            } else {
                // Appearance establishes only this body, not an exhaustive roster.
                self.bodies = json!([wire["params"].clone()]);
            }
        }
        if matches!(wire["method"].as_str(), Some("body.gone" | "body.vanished")) {
            let body = &wire["params"]["body"];
            if let Some(body) = body.as_str() {
                self.states.remove(body);
            }
            if self.selected == *body {
                self.selected = Value::Null;
                self.selection_epoch += 1;
            }
            if let Some(bodies) = self.bodies.as_array_mut() {
                bodies.retain(|b| b["body"] != *body);
            }
            if self.state["body"] == *body {
                self.state = Value::Null;
            }
            if self.binding["body"] == *body {
                self.binding = Value::Null;
            }
        }
    }
    pub fn select(&mut self, body: &str) -> Result<()> {
        if !self.connected
            || !self
                .bodies
                .as_array()
                .is_some_and(|bodies| bodies.iter().any(|entry| entry["body"] == body))
        {
            return Err("helper is not in the connected roster".into());
        }
        self.selection_epoch += 1;
        self.selected = json!(body);
        self.state = self.states.get(body).cloned().unwrap_or(Value::Null);
        self.binding = Value::Null;
        Ok(())
    }
    pub fn disconnected(&mut self) {
        self.connected = false;
        self.session = Value::Null;
        self.bodies = Value::Null;
        self.selected = Value::Null;
        self.states.clear();
        self.state = Value::Null;
        self.binding = Value::Null;
        self.selection_epoch += 1;
    }
    pub fn ingress_fence(&self) -> Result<Value> {
        if !self.connected
            || self.selected.is_null()
            || self.state["body"] != self.selected
            || self.state["data"]["owner"]["online"] != true
            || !self
                .bodies
                .as_array()
                .is_some_and(|bodies| bodies.iter().any(|entry| entry["body"] == self.selected))
        {
            return Err("selected helper owner unavailable".into());
        }
        let owner = &self.state["data"]["owner"];
        let authority = json!({"player":owner["player"],"online":owner["online"],"stop_epoch":owner["stop_epoch"],
            "presence_epoch":owner["presence_epoch"],"delegation_epoch":owner["delegation_epoch"]});
        Ok(
            json!({"epoch":self.selection_epoch,"body":self.selected,"session":self.session,
            "owner":authority,"active":self.product["active"]["correlation"],"binding":self.binding}),
        )
    }
    pub fn custody_matches(a: &Value, b: &Value) -> bool {
        ["epoch", "body", "session", "owner"]
            .iter()
            .all(|k| a[*k] == b[*k])
    }
    pub fn claim_voice(&mut self, turn: &str) -> Result<()> {
        if self.voice_attempts.len() >= 4096 || !self.voice_attempts.insert(turn.into()) {
            return Err(
                "voice turn already attempted or process attempt limit reached; not retried".into(),
            );
        }
        Ok(())
    }
    pub fn retain(&mut self, kind: &str, data: Value) -> Value {
        self.sequence += 1;
        let frame = json!({"type":kind,"data":data,"sequence":self.sequence});
        let panel = if kind == "action" {
            if frame["data"]["capability"] == "face.say" {
                "chat"
            } else {
                "build-plan"
            }
        } else {
            kind
        };
        if let Some(rows) = self.panels.get_mut(panel).and_then(Value::as_array_mut) {
            rows.push(frame.clone());
            if rows.len() > 128 {
                rows.remove(0);
            }
        }
        frame
    }
    pub fn snapshot(&self) -> Value {
        json!({
            "revision":crate::REVISION,
            "pid":std::process::id(),
            "mode":"resident",
            "server_session":if self.connected {self.session.clone()}else{Value::Null},
            "sequence":self.sequence,
            "panels":self.panels,
            "retention":{"per_panel":128,"scope":"daemon_process"},
            "coglets":coglets::coglets_array(self, &self.factory_tasks_cache),
            "deck":intentions::deck_meta(self, &self.factory_tasks_cache),
        })
    }
    pub fn trace(
        &mut self,
        phase: &str,
        id: &Value,
        op: &Value,
        status: Value,
        source: &str,
        receipt: Value,
    ) -> Result<()> {
        let entry = json!({"kind":"action","phase":phase,"id":id,"op":op,"status":status,"source":source,"receipt":receipt});
        self.db
            .execute("INSERT INTO trace(entry) VALUES(?1)", [entry.to_string()])
            .map_err(|e| e.to_string())?;
        let op_str = op.as_str().unwrap_or("action");
        let status_str = status.as_str();
        let code = receipt
            .pointer("/result/result/code")
            .or_else(|| receipt.pointer("/result/code"))
            .and_then(Value::as_str)
            .map(intentions::sanitize_s8);
        let pos = receipt
            .pointer("/result/result/evidence/pos")
            .or_else(|| receipt.pointer("/result/evidence/pos"))
            .cloned()
            .unwrap_or(Value::Null);
        if self.recent_traces.len() >= 32 {
            self.recent_traces.pop_front();
        }
        self.recent_traces.push_back(json!({
            "id": id,
            "phase": phase,
            "op": op_str,
            "status": status_str.map(intentions::sanitize_s8),
            "code": code,
            "pos": pos,
            "source": source,
        }));
        if phase == "result"
            && (matches!(status_str, Some("failed" | "uncertain"))
                || receipt.get("error").is_some())
        {
            let err_note = receipt
                .pointer("/error/message")
                .or_else(|| receipt.pointer("/result/result/note"))
                .or_else(|| receipt.pointer("/result/note"))
                .and_then(Value::as_str)
                .unwrap_or("Adapter operation failed");
            if self.runtime_errors.len() >= 32 {
                self.runtime_errors.pop_front();
            }
            self.runtime_errors.push_back(json!({
                "source": "coworld",
                "severity": "error",
                "title": format!("{} {}", op_str, status_str.unwrap_or("error")),
                "detail": intentions::sanitize_s8(err_note),
                "correlation_id": Value::Null,
            }));
        }
        Ok(())
    }
    pub fn traces(&self) -> Result<Value> {
        let mut stmt = self
            .db
            .prepare("SELECT seq,entry FROM trace ORDER BY seq")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        let mut entries = vec![];
        for row in rows {
            let (seq, raw) = row.map_err(|e| e.to_string())?;
            let mut v: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            v["seq"] = json!(seq);
            entries.push(v);
        }
        Ok(json!({"entries":entries}))
    }
    fn factory_tasks(&self) -> Value {
        let Some(path) = &self.factory_path else {
            return Value::Null;
        };
        let read = || -> Result<Value> {
            let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(|e| e.to_string())?;
            let mut q = db
                .prepare("SELECT id,status,data_json FROM objects WHERE type='task' ORDER BY id")
                .map_err(|e| e.to_string())?;
            let rows = q
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            let mut tasks = vec![];
            for row in rows {
                let (id, status, data) = row.map_err(|e| e.to_string())?;
                let data: Value = serde_json::from_str(&data).map_err(|e| e.to_string())?;
                tasks.push(json!({"id":id,"status":status,"data":data}));
            }
            Ok(json!(tasks))
        };
        read().unwrap_or(Value::Null)
    }
    pub fn overview(&self) -> Result<Value> {
        let mut stmt = self
            .db
            .prepare("SELECT id,role,text FROM chat ORDER BY rowid")
            .map_err(|e| e.to_string())?;
        let rows=stmt.query_map([], |r| Ok(json!({"id":r.get::<_,String>(0)?,"role":r.get::<_,String>(1)?,"text":r.get::<_,String>(2)?}))).map_err(|e|e.to_string())?;
        let chat = rows
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        let active = &self.product["active"];
        let memory = active
            .get("memory_context")
            .or_else(|| self.product["settled"].get("memory_context"));
        let tasks = self.factory_tasks();
        Ok(
            json!({"mode":"resident","server_session":self.session,"status":{"connected":self.connected,
            "busy":if self.product.is_null(){Value::Null}else{json!(!active.is_null())}},
            "state":if self.connected {self.state.clone()}else{Value::Null},
            "bodies":if self.connected {self.bodies.clone()}else{Value::Null},"chat":chat,
            "selected_body":if self.connected {self.selected.clone()}else{Value::Null},
            "memory":{"world":{"builds":memory.map(|m|m["world"]["builds"].clone()).unwrap_or(Value::Null)}},
            "native":{"factory":{"tasks":tasks}},
            "coglets":coglets::coglets_array(self, &tasks),
            "deck":intentions::deck_meta(self, &tasks)}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selection_owns_cached_state_and_invalidates_old_admission() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut telemetry = shared.lock().unwrap();
        assert!(telemetry.select("h_pip").is_err());
        telemetry.connected = true;
        telemetry.session = json!("session");
        telemetry.bodies = json!([{"body":"h_pip"},{"body":"h_dot"}]);
        for body in ["h_pip", "h_dot"] {
            telemetry.wire(&json!({"method":"mc.state","params":{"body":body,"data":{"owner":{"player":"owner","online":true}}}}));
        }
        assert!(telemetry.state.is_null());
        telemetry.select("h_pip").unwrap();
        let fence = telemetry.ingress_fence().unwrap();
        telemetry.binding = json!({"body":"h_pip"});
        telemetry.wire(&json!({"method":"mc.state","params":{"body":"h_dot","data":{"hp":7}}}));
        assert_eq!(telemetry.state["body"], "h_pip");
        telemetry.select("h_dot").unwrap();
        assert!(telemetry.binding.is_null());
        assert_eq!(telemetry.state["data"]["hp"], 7);
        telemetry.select("h_pip").unwrap();
        assert_ne!(telemetry.ingress_fence().unwrap(), fence);
        telemetry
            .chat("reply", "cogent", "Committed reply")
            .unwrap();
        telemetry.disconnected();
        let overview = telemetry.overview().unwrap();
        assert_eq!(overview["status"]["connected"], false);
        assert!(overview["server_session"].is_null());
        assert!(overview["bodies"].is_null());
        assert_eq!(overview["chat"][0]["text"], "Committed reply");
        assert!(telemetry.selected.is_null());
        assert!(telemetry.state.is_null());
        assert!(telemetry.states.is_empty());
        telemetry.claim_voice("voice-turn").unwrap();
        assert!(telemetry.claim_voice("voice-turn").is_err());
    }

    #[test]
    fn retained_panels_are_process_bounded_and_share_sequence() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut telemetry = shared.lock().unwrap();
        for index in 0..140 {
            assert_eq!(
                telemetry.retain("memory", json!({"index":index}))["sequence"],
                index + 1
            );
        }
        telemetry.retain(
            "action",
            json!({"capability":"face.say","args":{"text":"hello"}}),
        );
        telemetry.retain("build-plan", json!({"args":{"args_json":"{}"}}));
        telemetry.retain("spend", json!({"cost_usd":null}));
        let snapshot = telemetry.snapshot();
        assert_eq!(snapshot["sequence"], 143);
        assert_eq!(snapshot["panels"]["memory"].as_array().unwrap().len(), 128);
        assert_eq!(snapshot["panels"]["memory"][0]["sequence"], 13);
        assert_eq!(
            snapshot["panels"]["chat"][0]["data"]["args"]["text"],
            "hello"
        );
        assert!(snapshot["panels"]["spend"][0]["data"]["cost_usd"].is_null());
        assert_eq!(
            snapshot["retention"],
            json!({"per_panel":128,"scope":"daemon_process"})
        );
    }

    #[test]
    fn restart_rebuilds_only_committed_history_without_restoring_authority() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        let product = json!({"active":null,"settled":{"memory_context":{"world":{"builds":[{"name":"shed"}]}}},"requests":["turn"]});
        let committed = json!({"status":"committed","events":[{"source":crate::guests::USER,"kind":"user.request","seq":7,"correlation_id":"turn","payload":{"intent":"Build a shed"}}],"actions":[{"id":"reply","capability":"face.say","args":{"text":"Built."}}],"output_files":{"/data/minecraft-product.json":hex::encode(product.to_string())}});
        // Simulate a crash after native commit but before inspection projection,
        // and discard inspection rows with no corresponding native commit.
        t.chat("orphan", "cogent", "uncommitted").unwrap();
        t.trace(
            "dispatch-attempt",
            &json!("wire"),
            &json!("mc.query"),
            Value::Null,
            "daemon",
            Value::Null,
        )
        .unwrap();
        t.recover(&[committed.clone(), json!({"status":"failed","actions":[{"id":"bad","capability":"face.say","args":{"text":"bad"}}]})]).unwrap();
        let overview = t.overview().unwrap();
        assert_eq!(overview["chat"].as_array().unwrap().len(), 2);
        assert_eq!(overview["status"]["busy"], false);
        assert_eq!(
            overview["memory"]["world"]["builds"],
            json!([{"name":"shed"}])
        );
        assert_eq!(t.product, product);
        assert!(!t.action_authorized(&Value::Null));
        t.recover(&[committed]).unwrap();
        assert_eq!(t.overview().unwrap(), overview);
        assert_eq!(t.traces().unwrap()["entries"][0]["seq"], 1);
        drop(t);
        drop(shared);
        let reopened = Telemetry::open(root.path()).unwrap();
        let mut t = reopened.lock().unwrap();
        t.trace(
            "result",
            &json!("wire"),
            &json!("mc.query"),
            json!("done"),
            "adapter",
            json!({"result":{"status":"done"}}),
        )
        .unwrap();
        assert_eq!(t.traces().unwrap()["entries"][1]["seq"], 2);
    }

    #[test]
    fn writer_fences_missing_roster_owner_and_superseded_action() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        t.connected = true;
        t.session = json!("session");
        t.bodies = json!([{"body":"h_pip"}]);
        t.state = json!({"body":"h_pip","data":{"owner":{"player":"owner","online":true}}});
        t.product = json!({"active":{"correlation":"turn","flight":{"id":"action"}}});
        t.binding = json!({"turn":"turn","body":"h_pip","session":"session","owner":{"player":"owner","online":true}});
        assert!(t.action_authorized(&json!("action")));
        assert!(!t.action_authorized(&json!("old-action")));
        t.state["data"]["owner"]["online"] = Value::Null;
        assert!(!t.action_authorized(&json!("action")));
        t.state["data"]["owner"]["online"] = json!(true);
        t.bodies = json!([]);
        assert!(!t.action_authorized(&json!("action")));
        t.bodies = json!([{"body":"h_pip"}]);
        t.product["active"]["correlation"] = json!("replacement");
        assert!(!t.action_authorized(&json!("action")));
    }

    #[test]
    fn disconnect_clears_connection_identity_and_roster() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        t.connected = true;
        t.session = json!("session");
        t.bodies = json!([{"body":"h_pip"}]);
        t.selected = json!("h_pip");
        t.state = json!({"body":"h_pip"});
        t.binding = json!({"body":"h_pip"});
        let epoch = t.selection_epoch;
        t.disconnected();
        let overview = t.overview().unwrap();
        assert_eq!(overview["status"]["connected"], false);
        assert!(overview["server_session"].is_null());
        assert!(overview["bodies"].is_null());
        assert!(overview["state"].is_null());
        assert!(t.selected.is_null());
        assert!(t.binding.is_null());
        assert!(t.selection_epoch > epoch);
        assert!(t.ingress_fence().is_err());
    }

    #[test]
    fn vanishing_sibling_preserves_selected_state_and_roster() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        t.connected = true;
        t.bodies = json!([{"body":"h_pip"},{"body":"h_dot"}]);
        t.state = json!({"body":"h_pip"});
        t.binding = json!({"body":"h_pip"});
        t.wire(&json!({"method":"body.vanished","params":{"body":"h_dot"}}));
        assert_eq!(t.bodies, json!([{"body":"h_pip"}]));
        assert_eq!(t.state["body"], "h_pip");
        t.wire(&json!({"method":"body.vanished","params":{"body":"h_pip"}}));
        assert_eq!(t.bodies, json!([]));
        assert!(t.state.is_null());
        assert!(t.binding.is_null());
        assert!(t.overview().unwrap()["status"]["busy"].is_null());
    }

    #[test]
    fn coglets_array_and_intentions_track_steering_trouble_and_s8_hygiene() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        let corr = "11111111111111111111111111111111";
        let p1 = json!({
            "goal": "Build a birch cabin",
            "active": {
                "correlation": corr,
                "intent": "Build a birch cabin",
                "active_request": "Build a birch cabin",
                "rounds": 1,
                "model_errors": 0,
                "validation_errors": [{"code":"invalid_plan","reason":"Decision: unknown field `foo`"}],
                "flight": {"id":"f1","op":"mc.place","args_json":"{\"x\":10,\"y\":64,\"z\":5,\"block\":\"minecraft:birch_planks\"}"},
                "queue": [{"op":"mc.goto","args_json":"{\"x\":12,\"y\":64,\"z\":5}"}],
                "receipts": ["{\"op\":\"mc.fill_area\",\"args_json\":\"{\\\"block\\\":\\\"minecraft:birch_planks\\\"}\",\"prompt_summary\":\"[summary] mc.fill_area -> done/filled completed=18 changed=18\",\"outcome\":{\"result\":{\"status\":\"done\"}}}"],
                "build_plan": {"kind":"blueprint_plan","verify":{"total":40,"correct":18,"done":false,"missing":[],"wrong":[],"unknown":[{"x":1,"y":2,"z":3}]}},
            },
            "settled": null,
            "surprises": ["block_changed:unknown cell"],
            "learned": [{"id":"arch","title":"Birch Arch","steps":[1,2]}],
            "recent_requests": ["Build a birch cabin"],
        });
        let j1 = json!({
            "status":"committed",
            "record_hash":"abc123",
            "usage":{"compute":50000,"wall_time_us":12000,"host_bytes":4096},
            "events":[{"source":crate::guests::USER,"kind":"user.request","seq":1,"correlation_id":corr,"payload":{"intent":"Build a birch cabin"}}],
            "actions":[
                {"capability":"product.thought","correlation_id":corr,"args":{"goal_title":"Build a 5x5 birch cabin","text":"Framing walls; 18/40 blocks verified"}},
                {"capability":"product.report","correlation_id":corr,"args":{"mission":corr,"intent":"Build a birch cabin","status":"working","rounds":1,"receipts":1,"progress":{"done":2,"total":6,"unit":"steps","phase":"building"}}}
            ],
            "output_files":{"/data/minecraft-product.json":hex::encode(p1.to_string())},
        });
        t.committed(&j1).unwrap();
        let snap = t.snapshot();
        let cogs = snap["coglets"].as_array().unwrap();
        assert_eq!(cogs.len(), 7);
        for c in cogs {
            let h = c["health"].as_str().unwrap();
            assert!(h == "healthy" || (h == "projected" && c["available"] == true));
            assert_eq!(c["errors"], 0);
        }
        let pip = &snap["deck"]["pip_state"];
        assert_eq!(pip["busy"], true);
        assert_eq!(pip["goal"], "Build a 5x5 birch cabin");
        assert_eq!(pip["progress"]["blocks_verified"], 18);
        assert_eq!(pip["progress"]["blocks_total"], 40);
        assert_eq!(pip["trouble"]["level"], "retrying");
        assert!(!snap["deck"].to_string().to_lowercase().contains("unknown"));
        assert!(
            !snap["coglets"]
                .to_string()
                .to_lowercase()
                .contains("unknown")
        );

        // Steer transition
        let p2 = json!({
            "goal": "Build a birch cabin\nAlso do this (keep all earlier unfinished work): add a porch",
            "active": {
                "correlation": corr,
                "intent": "Build a birch cabin\nAlso do this (keep all earlier unfinished work): add a porch",
                "active_request": "Build a birch cabin\nAlso do this (keep all earlier unfinished work): add a porch",
                "rounds": 2,
                "model_errors": 0,
                "validation_errors": [],
                "flight": null,
                "queue": [],
                "receipts": [],
                "last_reply": "Target block is unknown and not observed yet.",
            },
            "settled": null,
        });
        let j2 = json!({
            "status":"committed",
            "events":[{"source":crate::guests::USER,"kind":"user.steer","seq":2,"correlation_id":corr,"payload":{"text":"also add a porch"}}],
            "actions":[
                {"capability":"product.thought","correlation_id":corr,"args":{"goal_title":"Build birch cabin with unknown porch","text":"Querying not observed support cells first."}},
                {"capability":"face.say","correlation_id":corr,"args":{"text":"Target block is unknown and not observed yet."}}
            ],
            "output_files":{"/data/minecraft-product.json":hex::encode(p2.to_string())},
        });
        t.committed(&j2).unwrap();
        let ov2 = t.overview().unwrap();
        let deck = &ov2["deck"];
        assert!(!deck.to_string().to_lowercase().contains("unknown"));
        assert!(!deck.to_string().to_lowercase().contains("not observed"));
        assert!(
            !ov2["coglets"]
                .to_string()
                .to_lowercase()
                .contains("unknown")
        );
        assert!(
            deck["pip_state"]["why"]
                .as_str()
                .unwrap()
                .contains("Refined active goal")
        );
        assert_eq!(deck["intentions"].as_array().unwrap().len(), 1);
    }
}
