//! Thin trusted-local embedding transport for the pinned generic Factory.
//! Policy is provisioned once; inputs enter the immutable inbox and results are
//! read only after the compiled guest's normal DB/WAL commit.
use super::*;
use coglet_db::{Grants, Pins};
use coglet_runtime::{
    database::{DatabaseStep, Deployment},
    digest,
};

pub const REPLY_SOURCE: &str =
    "coglet:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
impl Companion {
    pub fn capability(&mut self, request: Value, reply: bool) -> Result<Value> {
        let (trace, now, before) = self.runtime.database_application_inbox(
            &self.db,
            &self.deployment.manifest,
            &self.deployment.code,
        )?;
        let source = if reply {
            REPLY_SOURCE
        } else {
            &self.config.source
        };
        let kind = if reply { "llm.reply" } else { "factory.ticket" };
        let correlation = if reply {
            request["request_id"]
                .as_str()
                .ok_or("missing request id")?
                .to_owned()
        } else {
            request["ticket"]
                .as_str()
                .ok_or("missing ticket")?
                .to_owned()
        };
        coglet_runtime::validate("correlation-id", &json!(correlation))?;
        let payload = if reply {
            request
        } else {
            json!({"capability":request.to_string()})
        };
        let id = digest(&serde_json::to_vec(&(source, kind, &payload)).map_err(|e| e.to_string())?)
            [..32]
            .to_owned();
        let mut inbox = before
            .as_ref()
            .map(|s| {
                hex::decode(s).and_then(|b| {
                    String::from_utf8(b).map_err(|_| hex::FromHexError::InvalidStringLength)
                })
            })
            .transpose()
            .map_err(|e| e.to_string())?
            .unwrap_or_default();
        let mut count = 0u64;
        let mut seq = 0u64;
        for line in inbox.lines() {
            count += 1;
            let message: Value = serde_json::from_str(line).map_err(|e| e.to_string())?;
            if message["id"] == id {
                return Err("capability already admitted; explicit reconciliation required".into());
            }
            if message["event"]["source"] == source {
                seq = seq.max(
                    message["event"]["seq"]
                        .as_u64()
                        .ok_or("invalid inbox seq")?,
                );
            }
        }
        if count >= 1024 {
            return Err("Factory inbox full".into());
        }
        seq = seq.checked_add(1).ok_or("sequence overflow")?;
        let event = json!({"source":source,"seq":seq,"logical_time":now,"kind":kind,
            "correlation_id":correlation,"payload":payload});
        inbox.push_str(&json!({"index":count,"id":id,"sender":source,"event":event}).to_string());
        inbox.push('\n');
        if inbox.len() > 1_048_576 {
            return Err("Factory inbox full".into());
        }
        self.runtime.seal_boundary(&trace, now, &[json!({"actor":self.config.inbox_actor,
            "audit_id":id,"ticket":null,"method":"hub.inbox","target":self.deployment.manifest["id"],
            "path":"/data/inbox.jsonl","before":before,"after":hex::encode(inbox.as_bytes())})])?;
        let next = json!(&digest(format!("capability:{id}").as_bytes())[..32]);
        self.runtime.start_segment(&next)?;
        let wasm = hex::decode(
            self.deployment
                .code
                .get("/code/bin/step.wasm")
                .ok_or("missing code")?,
        )
        .map_err(|e| e.to_string())?;
        let mut records = Vec::new();
        for _ in 0..32 {
            if self.runtime.queued() == 0 {
                break;
            }
            let (schema_version, schema_hash) = self.db.schema_pin()?;
            let pins = Pins {
                code_hash: digest(&wasm),
                schema_version,
                schema_hash,
                catalog_hash: self.catalog.digest()?,
                grants: Grants {
                    read: true,
                    write: true,
                },
                intent_kinds: Default::default(),
            };
            let context = json!({"trace_id":next,"logical_time":now,"seed":7,
                "budgets":self.deployment.manifest["budgets"],"grants":self.config.grants,"boundary":[]});
            let result = self
                .runtime
                .run_next_database(
                    &context,
                    DatabaseStep {
                        engine: &Wamr::interpreter().allow_db(),
                        code: &wasm,
                        deployment: Deployment {
                            manifest: &self.deployment.manifest,
                            grants: &self.config.grants,
                            pins,
                        },
                        db: &mut self.db,
                        catalog: &self.catalog,
                        runtime_bytes: 32 * 1024 * 1024,
                        stack_bytes: 65536,
                        gate: None,
                    },
                )?
                .ok_or("missing capability step")?;
            if result["journal"]["status"] != "committed" {
                return Err(format!(
                    "Factory capability did not commit: {}",
                    result["journal"]["failure"]
                ));
            }
            // Return only the committed effects needed by the embedding. The
            // full journal includes input/output files (including Wasm); it
            // remains in the WAL, not duplicated into a bounded JSONL reply.
            let journal = &result["journal"];
            records.push(json!({
                "status": journal["status"],
                "record_hash": journal["record_hash"],
                "llm_requests": journal["llm_requests"],
                "logs": journal["logs"],
            }));
        }
        if self.runtime.queued() != 0 || records.is_empty() {
            return Err("capability step bound exceeded".into());
        }
        self.runtime.verify_database_application(
            &self.db,
            &self.deployment.manifest,
            &self.deployment.code,
        )?;
        self.db.dispatch_fence()?;
        // Read-only projection of committed application data. No host writes or synthesis.
        let c = rusqlite::Connection::open_with_flags(
            self.db.path(),
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .map_err(|e| e.to_string())?;
        let slot: String = c
            .query_row(
                "SELECT data_json FROM objects WHERE id='factory-capability-slot'",
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let slot: Value = serde_json::from_str(&slot).map_err(|e| e.to_string())?;
        Ok(json!({"records":records,"slot":slot}))
    }
}
