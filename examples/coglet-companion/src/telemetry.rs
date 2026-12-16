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
    pub connected: bool,
    pub bodies: Value,
    pub state: Value,
    pub product: Value,
    pub binding: Value,
    pub factory_path: Option<std::path::PathBuf>,
}
impl Telemetry {
    pub fn open(root: &Path) -> Result<Shared> {
        let db = Connection::open(root.join("inspection.sqlite")).map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS chat(id TEXT PRIMARY KEY, role TEXT NOT NULL, text TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS trace(seq INTEGER PRIMARY KEY AUTOINCREMENT, entry TEXT NOT NULL);")
            .map_err(|e| e.to_string())?;
        Ok(Arc::new(Mutex::new(Self {
            db,
            session: Value::Null,
            connected: false,
            bodies: Value::Null,
            state: Value::Null,
            product: Value::Null,
            binding: Value::Null,
            factory_path: None,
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
    pub fn committed(&mut self, journal: &Value) -> Result<()> {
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
        Ok(())
    }
    pub fn action_authorized(&self, action: &Value) -> bool {
        let owner = &self.state["data"]["owner"];
        self.connected
            && self.binding["turn"] == self.product["active"]["correlation"]
            && self.binding["body"].is_string()
            && self.binding["body"] == self.state["body"]
            && self.binding["session"] == self.session
            && self.product["active"]["flight"]["id"] == *action
            && owner["online"] != false
            && ["player", "stop_epoch", "presence_epoch", "delegation_epoch"]
                .iter()
                .all(|k| owner[k] == self.binding["owner"][k])
    }
    pub fn wire(&mut self, wire: &Value) {
        if wire["method"] == "mc.state" {
            self.state = wire["params"].clone();
            // A state is authenticated by this connection, but cannot establish a roster.
        }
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
        Ok(
            json!({"server_session":self.session,"status":{"connected":self.connected,
            "busy":if self.product.is_null(){Value::Null}else{json!(!active.is_null())}},
            "state":if self.connected {self.state.clone()}else{Value::Null},
            "bodies":if self.connected {self.bodies.clone()}else{Value::Null},"chat":chat,
            "memory":{"world":{"builds":memory.map(|m|m["world"]["builds"].clone()).unwrap_or(Value::Null)}},
            "native":{"factory":{"tasks":self.factory_tasks()}}}),
        )
    }
}
