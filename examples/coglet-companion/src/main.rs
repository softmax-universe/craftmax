//! Trusted-local JSONL and opt-in loopback daemon embedding.
use coglet_db::{Catalog, Database};
use coglet_engine_wamr::Wamr;
use coglet_hub::build::operator::{FactoryDeployment, LocalFactoryGuest};
use coglet_runtime::RuntimeService;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
};

mod capability;
mod catalog;
mod creative_restore;
mod creative_undo;
mod daemon;
mod fabric;
mod flight;
mod gate;
mod guest_engine;
mod guests;
mod habits;
mod inbox;
mod mailbox;
mod normalize;
mod observation;
mod product_loop;
mod provision;
mod rcon;
mod skill_factory;
mod skill_memory;
mod skill_runner;
mod skills;
mod telemetry;
mod voice;
const REVISION: &str = "7ee2761c94652744543405727af7e1c6558879d1";
type Result<T> = std::result::Result<T, String>;

#[derive(serde::Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    revision: String,
    setup: Value,
    source: String,
    inbox_actor: String,
    grants: Vec<String>,
}
struct Companion {
    guest_host: inbox::Host,
    event_host: guests::Host,
    runtime: RuntimeService,
    db: Database,
    catalog: Catalog,
    deployment: FactoryDeployment,
    config: Config,
}
impl Companion {
    fn open(root: &Path) -> Result<Self> {
        let config: Config = serde_json::from_slice(
            &std::fs::read(root.join("deployment.json")).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        if config.revision != REVISION {
            return Err("source revision mismatch".into());
        }
        let catalog = catalog::approved()?;
        let expected_code = normalize::canonicalize(include_bytes!("../.build/factory.wasm"))?;
        if config.grants != ["db.read", "db.write", "llm.complete"]
            || config.source
                != format!(
                    "coglet:{}",
                    coglet_runtime::digest(b"craftmax trusted-local Factory ticket source")
                )
            || config.inbox_actor
                != format!(
                    "hub:{}",
                    coglet_runtime::digest(b"craftmax trusted-local companion")
                )
            || config.setup["manifest"]["id"]
                != format!("coglet:{}", coglet_runtime::digest(&expected_code))
            || config.setup["manifest"]["database"]["catalog_hash"] != catalog.digest()?
            || config.setup["initial_files"]["/code/bin/step.wasm"] != hex::encode(&expected_code)
        {
            return Err("deployment differs from pinned Factory bootstrap".into());
        }
        let manifest = config.setup["manifest"].clone();
        let owner = manifest["id"].as_str().ok_or("missing owner")?;
        let files: BTreeMap<String, String> =
            serde_json::from_value(config.setup["initial_files"].clone())
                .map_err(|e| e.to_string())?;
        let deployment = FactoryDeployment {
            manifest: manifest.clone(),
            code: files
                .into_iter()
                .filter(|(p, _)| p.starts_with("/code/"))
                .collect(),
            source: config.source.clone(),
        };
        // RuntimeService::open can create a new journal: restart must never do so.
        if !root.join("runtime.wal").is_file() {
            return Err("existing runtime WAL required".into());
        }
        let mut db =
            Database::open_existing(&root.canonicalize().map_err(|e| e.to_string())?, owner)?;
        let mut runtime = RuntimeService::open(&root.join("runtime.wal"), &config.setup, 4)?;
        runtime.recover_database(&mut db, None)?;
        runtime.verify_database_application(&db, &deployment.manifest, &deployment.code)?;
        verify_complete_history(&runtime, &db)?;
        db.check_factory_ticket_source(&config.source)?;
        let mut guest_host = inbox::Host::new()?;
        guest_host.provision(&root.join("guests"), "skills", false)?;
        Ok(Self {
            guest_host,
            event_host: guests::Host::default(),
            runtime,
            db,
            catalog,
            deployment,
            config,
        })
    }
    fn command(&mut self, ticket: &str, command: &Value) -> Result<Value> {
        LocalFactoryGuest {
            runtime: &mut self.runtime,
            db: &mut self.db,
            engine: &Wamr::interpreter().allow_db(),
            catalog: &self.catalog,
            deployment: &self.deployment,
            grants: &self.config.grants,
            inbox_actor: &self.config.inbox_actor,
            runtime_bytes: 32 * 1024 * 1024,
            stack_bytes: 65_536,
        }
        .command(ticket, command)
        .map_err(|e| e.to_string())
    }
}
// The pinned runtime verifies WAL -> DB bindings, not the reverse. A valid
// older WAL must not alias a new command to a retained sequence/receipt. Under
// Database's held owner lease, compare the complete published marker set with
// the public runtime history after normal recovery. This is a read-only audit
// of the pinned private schema, never a write/adoption/repair path.
fn verify_complete_history(runtime: &RuntimeService, db: &Database) -> Result<()> {
    let connection = rusqlite::Connection::open_with_flags(
        db.path(),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|e| e.to_string())?;
    let mut statement = connection
        .prepare("SELECT record_hash FROM _coglet_markers WHERE coglet=?1 AND published=1")
        .map_err(|e| e.to_string())?;
    let markers: std::collections::BTreeSet<String> = statement
        .query_map([db.owner()], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<std::result::Result<_, _>>()
        .map_err(|e| e.to_string())?;
    let records: std::collections::BTreeSet<String> = runtime
        .records()
        .iter()
        .filter(|record| record["status"] == "committed" && record.get("db_after").is_some())
        .map(|record| {
            record["record_hash"]
                .as_str()
                .map(str::to_owned)
                .ok_or_else(|| "database record hash missing".to_string())
        })
        .collect::<Result<_>>()?;
    if records.is_empty() || records != markers {
        return Err("incomplete DB/WAL history; restore the matching pair".into());
    }
    db.dispatch_fence()
}

#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
enum Request {
    #[serde(rename = "gate.admit")]
    GateAdmit {
        id: Value,
        recipe: Value,
        prediction: Option<coglet_hub::gate::prediction::TryPrediction>,
    },
    #[serde(rename = "gate.score")]
    GateScore {
        id: Value,
        prediction: coglet_hub::gate::prediction::TryPrediction,
        trace: Vec<coglet_hub::gate::statements::TraceStep>,
    },
    #[serde(rename = "capability")]
    Capability {
        #[serde(rename = "id")]
        _id: Value,
        request: Value,
        reply: bool,
    },
    #[serde(rename = "voice.realtime_session")]
    VoiceSession {
        #[serde(rename = "id")]
        _id: Value,
        #[serde(default)]
        context: voice::Context,
    },
    #[serde(rename = "voice.clean_transcript")]
    VoiceClean {
        #[serde(rename = "id")]
        _id: Value,
        raw: String,
        #[serde(default)]
        context: voice::Context,
    },
    #[serde(rename = "event")]
    Event {
        #[serde(rename = "id")]
        _id: Value,
        guest: String,
        event: Value,
    },
    #[serde(rename = "boot")]
    Boot {
        #[serde(rename = "id")]
        _id: Value,
    },
    #[serde(rename = "reset_product")]
    ResetProduct {
        #[serde(rename = "id")]
        _id: Value,
    },
    #[serde(rename = "reopen")]
    Reopen {
        #[serde(rename = "id")]
        _id: Value,
    },
    #[serde(rename = "command")]
    Command {
        #[serde(rename = "id")]
        _id: Value,
        ticket: String,
        command: Value,
    },
}
struct Embedding {
    root: PathBuf,
    companion: Option<Companion>,
    voice: Option<voice::Voice>,
    voice_only: bool,
}
impl Embedding {
    fn new(root: PathBuf) -> Self {
        let voice_only = root == Path::new("--voice");
        Self {
            root,
            companion: None,
            voice: None,
            voice_only,
        }
    }
    fn handle(&mut self, request: Request) -> Result<Value> {
        if self.voice_only
            && !matches!(
                &request,
                Request::VoiceSession { .. } | Request::VoiceClean { .. }
            )
        {
            return Err("voice-only companion".into());
        }
        match request {
            Request::GateAdmit {
                id: _,
                recipe,
                prediction,
            } => gate::admit(recipe, prediction),
            Request::GateScore {
                id: _,
                prediction,
                trace,
            } => Ok(
                json!({"verdict": coglet_hub::gate::prediction::score_live_try(&prediction, &trace)}),
            ),
            Request::Capability {
                _id: _,
                request,
                reply,
            } => {
                let result = self
                    .companion
                    .as_mut()
                    .ok_or("not booted")?
                    .capability(request, reply);
                if result.is_err() {
                    self.companion.take();
                }
                result
            }
            Request::VoiceSession { _id: _, context } => self
                .voice
                .get_or_insert_with(voice::Voice::new)
                .realtime_session(context),
            Request::VoiceClean {
                _id: _,
                raw,
                context,
            } => Ok(self
                .voice
                .get_or_insert_with(voice::Voice::new)
                .clean(&raw, context)),
            Request::Event {
                _id: _,
                guest,
                event,
            } => {
                // Skills admission is recoverable and must precede the fatal
                // native-event boundary, while holding the same owner lock.
                let event = if guest == "skills" {
                    if event["kind"] != "memory.command"
                        || event["source"] != guests::USER
                        || event["payload"]["command"]["op"] != "write"
                    {
                        return Err(
                            "skills inbox admits only bound writes; queries are host-local".into(),
                        );
                    }
                    let owner = self.companion.as_mut().ok_or("not booted")?;
                    let index = owner.guest_host.skills_index(&self.root.join("guests"))?;
                    let mut event = event;
                    event["payload"] = skill_memory::preflight(&index, event["payload"].clone())?;
                    let mut store = skills::Store::open()?;
                    skill_memory::validate_projection(&index, &event["payload"], &mut store)?;
                    event
                } else {
                    event
                };
                let owner = self.companion.as_mut().ok_or("not booted")?;
                // Keep validation inside the result boundary: an invalid inbox
                // kind/source must drop the owner just like a native step error.
                let result = (|| {
                    if matches!(guest.as_str(), "face" | "memory" | "skills" | "coworld") {
                        let expected = match (guest.as_str(), event["kind"].as_str()) {
                            ("face", Some("face.say" | "face.presence" | "face.human_turn"))
                            | ("memory" | "skills" | "coworld", Some("memory.command")) => {
                                guests::USER
                            }
                            _ => return Err("unbound guest inbox kind".into()),
                        };
                        if event["source"] != expected {
                            return Err("inbox source differs from pinned binding".into());
                        }
                        owner
                            .guest_host
                            .event(&self.root.join("guests"), &guest, event)
                    } else {
                        owner.event_host.event(&self.root, &guest, event)
                    }
                })();
                if result.is_err() {
                    self.companion.take();
                }
                result
            }
            Request::Boot { _id: _ } => {
                if self.companion.is_some() {
                    return Err("already booted".into());
                }
                self.companion = Some(Companion::open(&self.root)?);
                Ok(
                    json!({"revision":REVISION,"state":"ready", "coworld":true, "product_base":coglet_runtime::digest(&guests::setup("product")?.1)}),
                )
            }
            Request::ResetProduct { _id: _ } => {
                let owner = self.companion.as_mut().ok_or("not booted")?;
                owner.event_host.reset_product(&self.root)?;
                Ok(
                    json!({"revision":REVISION,"state":"ready", "coworld":true, "product_base":coglet_runtime::digest(&guests::setup("product")?.1)}),
                )
            }
            Request::Reopen { _id: _ } => {
                self.companion.take();
                self.companion = Some(Companion::open(&self.root)?);
                Ok(
                    json!({"revision":REVISION,"state":"ready", "coworld":true, "product_base":coglet_runtime::digest(&guests::setup("product")?.1)}),
                )
            }
            Request::Command {
                _id: _,
                ticket,
                command,
            } => {
                let result = self
                    .companion
                    .as_mut()
                    .ok_or("not booted")?
                    .command(&ticket, &command);
                // A denied/uncertain step cannot silently keep dispatching.
                // Explicit reopen reconciles DB/WAL before admitting more work.
                if result.is_err() {
                    self.companion.take();
                }
                result
            }
        }
    }
}

fn run(root: PathBuf) -> Result<()> {
    let mut embedding = Embedding::new(root);
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    loop {
        // Enforce the line limit before allocating unbounded input.
        let mut raw = Vec::new();
        let n = input
            .by_ref()
            .take(32_769)
            .read_until(b'\n', &mut raw)
            .map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        if n > 32_768 {
            return Err("request exceeds 32768 bytes".into());
        }
        let parsed: std::result::Result<Request, _> = serde_json::from_slice(&raw);
        let id = serde_json::from_slice::<Value>(&raw)
            .ok()
            .and_then(|v| v.get("id").cloned())
            .unwrap_or(Value::Null);
        let result = parsed
            .map_err(|e| e.to_string())
            .and_then(|request| embedding.handle(request));
        let response = match result {
            Ok(value) => json!({"id":id,"ok":true,"result":value}),
            Err(error) => json!({"id":id,"ok":false,"error":error}),
        };
        serde_json::to_writer(&mut output, &response).map_err(|e| e.to_string())?;
        output
            .write_all(b"\n")
            .and_then(|_| output.flush())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let result = if args.first().is_some_and(|arg| arg == "--daemon") {
        daemon::run(&args[1..])
    } else if args.len() == 1 && args[0] == "--flight-primitives" {
        flight::run()
    } else if args.len() == 3 && args[0] == "--init" && args[1] == "--approve-bootstrap" {
        provision::initialize(Path::new(&args[2])).and_then(|value| {
            println!(
                "{}",
                serde_json::to_string(&value).map_err(|e| e.to_string())?
            );
            Ok(())
        })
    } else if args.len() == 1 {
        run(PathBuf::from(&args[0]))
    } else {
        Err("usage: craftmax-coglet-companion STATE_ROOT | --init --approve-bootstrap NEW_STATE_ROOT".into())
    };
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
