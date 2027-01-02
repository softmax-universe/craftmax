//! Minecraft inspection projection. Durable history is never execution authority.
use crate::Result;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{Arc, Mutex},
};

pub(crate) type Shared = Arc<Mutex<Telemetry>>;
pub(crate) struct Telemetry {
    db: Connection,
    pub session: Value,
    pub workspace: Value,
    pub connected: bool,
    pub bodies: Value,
    pub state: Value,
    pub product: Value,
    pub binding: Value,
    pub factory_path: Option<std::path::PathBuf>,
    pub selected: Value,
    states: std::collections::BTreeMap<String, Value>,
    pub selection_epoch: u64,
    pub undo: crate::creative_undo::Ledger,
    panels: Value,
    /// Latest Face presence snapshot and pairing; never part of the `sequence` stream.
    pub presence: Value,
    pub face_pairing: Value,
    sequence: u64,
    voice_attempts: std::collections::BTreeSet<String>,
    pub habits: crate::habits::Habits,
}
impl Telemetry {
    pub fn open(root: &Path) -> Result<Shared> {
        let db = Connection::open(root.join("inspection.sqlite")).map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
            CREATE TABLE IF NOT EXISTS chat(id TEXT PRIMARY KEY, role TEXT NOT NULL, text TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS trace(seq INTEGER PRIMARY KEY AUTOINCREMENT, entry TEXT NOT NULL);")
            .map_err(|e| e.to_string())?;
        Ok(Arc::new(Mutex::new(Self {
            db,
            session: Value::Null,
            workspace: Value::Null,
            connected: false,
            bodies: Value::Null,
            state: Value::Null,
            product: Value::Null,
            binding: Value::Null,
            factory_path: None,
            selected: Value::Null,
            states: Default::default(),
            selection_epoch: 0,
            undo: Default::default(),
            panels: json!({"memory":[],"build-plan":[],"spend":[],"chat":[],"voice.hud":[]}),
            presence: Value::Null,
            face_pairing: Value::Null,
            sequence: 0,
            voice_attempts: Default::default(),
            habits: Default::default(),
        })))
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
    /// Host-authored reply for a turn whose guest can no longer speak for itself.
    pub(crate) fn notice(&mut self, id: &str, text: &str) -> Result<Value> {
        self.chat(id, "cogent", text)?;
        Ok(self.retain("chat", json!({"id":id,"role":"cogent","text":text})))
    }
    // Rebuild inspection from verified native commits, including a commit whose
    // projection was interrupted by process loss. Never feed recovered outboxes
    // to the execution pump, and never restore a prior connection's binding.
    pub fn recover(&mut self, records: &[Value]) -> Result<()> {
        self.db
            .execute_batch("BEGIN IMMEDIATE; DELETE FROM chat;")
            .map_err(|e| e.to_string())?;
        self.product = Value::Null;
        let result = records
            .iter()
            .filter(|r| r["status"] == "committed")
            .try_for_each(|r| self.project(r));
        match result {
            Ok(()) => self.db.execute_batch("COMMIT").map_err(|e| e.to_string()),
            Err(e) => {
                let _ = self.db.execute_batch("ROLLBACK");
                Err(e)
            }
        }
    }
    /// Project a live commit. Recovery calls `project` alone: the trace is durable
    /// and must not gain the same refusal again on every restart.
    pub fn committed(&mut self, journal: &Value) -> Result<()> {
        self.project(journal)?;
        // Diagnostics never fail the owner (ENGINEERING.md R5).
        if let Err(error) = self.trace_refusals(journal) {
            eprintln!("refusal trace not saved: {error}");
        }
        Ok(())
    }
    // Only the report carries why the guest refused a turn; keep it where episode
    // evidence is read (`/api/trace`).
    fn trace_refusals(&self, journal: &Value) -> Result<()> {
        if journal["status"] != "committed" {
            return Ok(());
        }
        for a in journal["actions"].as_array().into_iter().flatten() {
            let args = &a["args"];
            if a["capability"] == "product.report" && args["status"] == "refused" {
                let entry = json!({"kind":"refusal","id":a["id"],"mission":args["mission"],"reason":args["reason"]});
                self.db
                    .execute("INSERT INTO trace(entry) VALUES(?1)", [entry.to_string()])
                    .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }
    fn project(&mut self, journal: &Value) -> Result<()> {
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
            if a["capability"] == "product.report" {
                let terminal = matches!(
                    a["args"]["status"].as_str(),
                    Some("done" | "answered" | "cancelled")
                );
                self.undo.set_terminal(&a["args"]["mission"], terminal);
            }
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
        if wire["method"] == "body.stopped" {
            let body = &wire["params"]["body"];
            if *body == self.selected {
                self.selection_epoch += 1;
                if self.binding["body"] == *body {
                    self.undo.set_terminal(&self.binding["turn"], true);
                }
            }
            if let Some(epoch) = wire["params"]["data"]["stop_epoch"].as_str() {
                if let Some(state) = body.as_str().and_then(|id| self.states.get_mut(id)) {
                    state["data"]["owner"]["stop_epoch"] = json!(epoch);
                }
                if self.state["body"] == *body {
                    self.state["data"]["owner"]["stop_epoch"] = json!(epoch);
                }
            }
        }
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
            if self.selected == wire["params"]["body"]
                && wire["params"]["data"]["capabilities"]["creative"] != true
                && crate::creative_undo::creative(self, &self.selected)
            {
                self.selection_epoch += 1;
            }
            if let Some(bodies) = self.bodies.as_array_mut() {
                bodies.retain(|b| b["body"] != wire["params"]["body"]);
                bodies.push(wire["params"].clone());
            } else {
                // Appearance establishes only this body, not an exhaustive roster.
                self.bodies = json!([wire["params"].clone()]);
            }
        }
        if matches!(
            wire["method"].as_str(),
            Some("body.gone" | "body.vanished" | "body.departed")
        ) {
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
    /// Whether the latest state of this helper, selected or not, names `player` as owner.
    pub(crate) fn owned_by(&self, body: &str, player: &str) -> bool {
        let state = if self.state["body"] == body {
            Some(&self.state)
        } else {
            self.states.get(body)
        };
        state.is_some_and(|s| s["data"]["owner"]["player"] == player)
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
        self.workspace = Value::Null;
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
            // HUD is current presentation, not a transcript. Retain clears too,
            // so reconnect cannot resurrect a superseded partial/final subtitle.
            if panel == "voice.hud" {
                rows.clear();
            }
            rows.push(frame.clone());
            if rows.len() > 128 {
                rows.remove(0);
            }
        }
        frame
    }
    pub fn workspace(&self) -> Value {
        let mut value = self.workspace.clone();
        if !value.is_object() {
            return Value::Null;
        }
        let world = &self.state["data"]["world_id"];
        value["owner"] = self.state["data"]["owner"]["player"].clone();
        value["world"] = world.clone();
        value["observed"] =
            json!({"world":world,"version":value["version"],"session":self.session});
        value
    }
    pub fn publish_undo(&mut self, events: &tokio::sync::broadcast::Sender<Value>) {
        let data = json!({"creative_undo":self.undo_view()});
        let _ = events.send(self.retain("creative.undo", data));
    }
    pub fn publish_undo_if_report(
        &mut self,
        events: &tokio::sync::broadcast::Sender<Value>,
        journal: &Value,
    ) {
        let report = journal["actions"].as_array();
        if report.is_some_and(|a| a.iter().any(|a| a["capability"] == "product.report")) {
            self.publish_undo(events);
        }
    }
    pub fn undo_view(&self) -> Value {
        if crate::creative_undo::eligible(self) {
            self.undo
                .summary(&crate::creative_undo::scope(self, &self.selected))
        } else {
            Value::Null
        }
    }
    fn presence_view(&self) -> Value {
        if self.presence.is_null() {
            json!({"face_present":false})
        } else {
            self.presence.clone()
        }
    }
    pub fn cogent_chat_text(&self, id: &str) -> Result<Option<String>> {
        use rusqlite::OptionalExtension;
        self.db
            .query_row(
                "SELECT text FROM chat WHERE id = ?1 AND role = 'cogent' LIMIT 1",
                [id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())
    }
    pub fn snapshot(&self) -> Value {
        json!({"revision":crate::REVISION,"pid":std::process::id(),"mode":"resident",
            "creative_undo":self.undo_view(),"sequence":self.sequence,"presence":self.presence_view(),"panels":self.panels,"retention":{"per_panel":128,"scope":"daemon_process"},"overview":self.overview().ok()})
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
        self.trace_call(
            phase,
            id,
            op,
            status,
            source,
            receipt,
            &Value::Null,
            &Value::Null,
        )
    }
    /// Like `trace`, but also records the target `body` and call `args` so the
    /// observer can tell distinct calls (e.g. different `mc.query` targets) from
    /// true repeats. Oversized args are omitted rather than bloating the trace.
    #[allow(clippy::too_many_arguments)]
    pub fn trace_call(
        &mut self,
        phase: &str,
        id: &Value,
        op: &Value,
        status: Value,
        source: &str,
        receipt: Value,
        body: &Value,
        args: &Value,
    ) -> Result<()> {
        let mut entry = json!({"kind":"action","phase":phase,"id":id,"op":op,"status":status,"source":source,"receipt":receipt});
        if !body.is_null() {
            entry["body"] = body.clone();
        }
        if !args.is_null() && args.to_string().len() <= 4096 {
            entry["args"] = args.clone();
        }
        self.db
            .execute("INSERT INTO trace(entry) VALUES(?1)", [entry.to_string()])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    /// Durable habit decision record, so `/api/trace` shows hits next to actions.
    pub fn habit_trace(&mut self, entry: Value) -> Result<()> {
        let mut entry = entry;
        entry["kind"] = json!("habit");
        self.db
            .execute("INSERT INTO trace(entry) VALUES(?1)", [entry.to_string()])
            .map_err(|e| e.to_string())?;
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
        Ok(json!({"entries":entries,"habits":self.habits.summary()}))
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
        let builds = memory_builds(&self.product);
        Ok(
            json!({"workspace":self.workspace(),"creative_undo":self.undo_view(),"server_session":self.session,"status":{"connected":self.connected,
            "body":self.selected,"mode":"coglet",
            "runtime_ready":!self.product.is_null(),
            "busy":if self.product.is_null(){Value::Null}else{json!(!active.is_null())}},
            "state":if self.connected {self.state.clone()}else{Value::Null},
            "bodies":if self.connected {self.bodies.clone()}else{Value::Null},"chat":chat,
            "selected_body":if self.connected {self.selected.clone()}else{Value::Null},
            "memory":{"world":{"builds":builds}},
            "native":{"factory":{"tasks":self.factory_tasks()}},
            "habits":self.habits.summary(),"presence":self.presence_view(),"face_pairing":self.face_pairing}),
        )
    }
}

/// Session build memory for the overview. A turn that ends without an active or
/// settled job (bounded, uncertain, cancelled) still leaves the product's
/// session-level build history, so read that instead of only the job's copy.
fn memory_builds(product: &Value) -> Value {
    let mut out: Vec<Value> = ["active", "settled"]
        .iter()
        .find_map(|k| product[*k]["memory_context"]["world"]["builds"].as_array())
        .cloned()
        .unwrap_or_default();
    let mut add = |b: Value| {
        if !out.contains(&b) {
            out.push(b);
        }
    };
    for b in product["builds"].as_array().into_iter().flatten() {
        add(b.clone());
    }
    for b in product["recent_builds"].as_array().into_iter().flatten() {
        add(
            json!({"goal":b["goal"],"bounds":b["bounds"],"floor_y":b["floor_y"],"materials":b["materials"]}),
        );
    }
    if out.is_empty() {
        return Value::Null;
    }
    let skip = out.len().saturating_sub(24);
    Value::Array(out.split_off(skip))
}

#[cfg(test)]
#[path = "telemetry_departure_tests.rs"]
mod departure_tests;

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
    fn hud_snapshot_retains_only_latest_envelope_including_clear() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        assert_eq!(t.snapshot()["panels"]["voice.hud"], json!([]));
        for state in ["partial", "final", "clear"] {
            let frame = t.retain(
                "voice.hud",
                json!({"body":"h_pip","state":state,
                "text":if state == "clear" {""} else {"build here"},
                "turn":"voice-turn","scope":"daemon_ui"}),
            );
            assert_eq!(t.snapshot()["panels"]["voice.hud"], json!([frame]));
        }
        assert_eq!(t.snapshot()["sequence"], 3);
        drop(t);
        drop(shared);
        // Presentation is process-local, never a durable transcript or admission.
        let reopened = Telemetry::open(root.path()).unwrap();
        let t = reopened.lock().unwrap();
        assert_eq!(t.snapshot()["panels"]["voice.hud"], json!([]));
        assert_eq!(t.snapshot()["sequence"], 0);
    }

    #[test]
    fn overview_keeps_session_builds_when_no_job_is_active_or_settled() {
        // Regression for #989: a bounded/uncertain turn drops both jobs, but the
        // session still remembers builds; the overview must not report none.
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        t.product = json!({"active":null,"settled":null,"builds":[{"materials":["minecraft:cobblestone"]}],
            "recent_builds":[{"goal":"cottage","bounds":{"min":{"x":1}},"floor_y":69,"materials":["minecraft:oak_planks"],"correlation":"c"}]});
        let builds = t.overview().unwrap()["memory"]["world"]["builds"].clone();
        assert_eq!(builds.as_array().unwrap().len(), 2);
        assert_eq!(builds[1]["goal"], "cottage");
        assert!(builds[1].get("correlation").is_none());
        t.product = json!({"active":null,"settled":null});
        assert!(t.overview().unwrap()["memory"]["world"]["builds"].is_null());
    }

    #[test]
    fn overview_keeps_confirmed_builds_after_job_is_dropped_by_a_terminal_status() {
        // A bounded/refused/uncertain job is neither active nor settled, but its
        // interrupted `mc.fill_area` changes stay in the state-level build memory.
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        let build =
            json!({"source":"confirmed_block_changes","materials":["minecraft:oak_planks"]});
        t.product = json!({"active":null,"settled":null,"builds":[build.clone()]});
        let overview = t.overview().unwrap();
        assert_eq!(overview["memory"]["world"]["builds"], json!([build]));
        t.product = json!({"active":null,"settled":null,"builds":[]});
        assert_eq!(
            t.overview().unwrap()["memory"]["world"]["builds"],
            Value::Null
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

    // behavior: feedback.refusal-reason-trace
    #[test]
    fn refused_report_reason_reaches_the_trace_once() {
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        let journal = json!({"status":"committed","actions":[
            {"id":"p","capability":"product.report","args":{"mission":"m","status":"planning"}},
            {"id":"r","capability":"product.report","args":{"mission":"m","status":"refused","reason":"skill query: args_json is not JSON"}}]});
        t.committed(&journal).unwrap();
        // Restart replays history; the durable row must not be duplicated.
        t.recover(std::slice::from_ref(&journal)).unwrap();
        assert_eq!(
            t.traces().unwrap()["entries"],
            json!([{"seq":1,"kind":"refusal","id":"r","mission":"m","reason":"skill query: args_json is not JSON"}])
        );
    }

    #[test]
    fn trace_records_body_and_args_so_distinct_queries_are_not_spin() {
        // #1127: traces without args made every mc.query look identical, so the
        // observer's mc-query-spin gate failed legitimate distinct queries.
        let root = tempfile::tempdir().unwrap();
        let shared = Telemetry::open(root.path()).unwrap();
        let mut t = shared.lock().unwrap();
        for (i, what) in ["blocks", "inventory"].iter().enumerate() {
            let id = json!(format!("q{i}"));
            let (body, args) = (json!("h_pip"), json!({"what": what}));
            t.trace_call(
                "dispatch-attempt",
                &id,
                &json!("mc.query"),
                Value::Null,
                "daemon",
                Value::Null,
                &body,
                &args,
            )
            .unwrap();
            t.trace_call(
                "result",
                &id,
                &json!("mc.query"),
                json!("done"),
                "adapter",
                json!({}),
                &body,
                &args,
            )
            .unwrap();
        }
        t.trace(
            "dispatch-attempt",
            &json!("legacy"),
            &json!("mc.stop"),
            Value::Null,
            "daemon",
            Value::Null,
        )
        .unwrap();
        let entries = t.traces().unwrap()["entries"].clone();
        let entries = entries.as_array().unwrap();
        assert_eq!(entries[0]["args"], json!({"what": "blocks"}));
        assert_eq!(entries[1]["args"], json!({"what": "blocks"}));
        assert_eq!(entries[2]["args"], json!({"what": "inventory"}));
        assert_eq!(entries[0]["body"], "h_pip");
        assert!(entries[4].get("args").is_none() && entries[4].get("body").is_none());
        let huge = json!({"blob": "x".repeat(5000)});
        t.trace_call(
            "dispatch-attempt",
            &json!("big"),
            &json!("mc.query"),
            Value::Null,
            "daemon",
            Value::Null,
            &json!("h_pip"),
            &huge,
        )
        .unwrap();
        assert!(t.traces().unwrap()["entries"][5].get("args").is_none());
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
}
