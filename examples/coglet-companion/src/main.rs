//! Trusted-local stdin/stdout embedding. Not a daemon protocol or remote authority.
use coglet_db::{Catalog, Database};
use coglet_engine_wamr::Wamr;
use coglet_hub::build::operator::{FactoryDeployment, LocalFactoryGuest};
use coglet_runtime::RuntimeService;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, io::{self, BufRead, Write}, path::{Path, PathBuf}};

mod catalog;
const REVISION: &str = "ec14f14f32c92c58e2412e94c305baea4963e6d8";
type Result<T> = std::result::Result<T, String>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    revision: String,
    setup: Value,
    source: String,
    inbox_actor: String,
    grants: Vec<String>,
}
struct Companion {
    runtime: RuntimeService,
    db: Database,
    catalog: Catalog,
    deployment: FactoryDeployment,
    config: Config,
}
impl Companion {
    fn open(root: &Path) -> Result<Self> {
        let config: Config = serde_json::from_slice(&std::fs::read(root.join("deployment.json")).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        if config.revision != REVISION { return Err("source revision mismatch".into()); }
        let catalog = catalog::approved()?;
        let manifest = config.setup["manifest"].clone();
        let owner = manifest["id"].as_str().ok_or("missing owner")?;
        let files: BTreeMap<String,String> = serde_json::from_value(config.setup["initial_files"].clone()).map_err(|e| e.to_string())?;
        let deployment = FactoryDeployment { manifest: manifest.clone(), code: files.into_iter().filter(|(p,_)| p.starts_with("/code/")).collect(), source: config.source.clone() };
        let mut runtime = RuntimeService::open(&root.join("runtime.wal"), &config.setup, 4)?;
        let mut db = Database::open(&root.canonicalize().map_err(|e| e.to_string())?, owner)?;
        runtime.recover_database(&mut db)?;
        runtime.verify_database_application(&db, &deployment.manifest, &deployment.code)?;
        db.check_factory_ticket_source(&config.source)?;
        Ok(Self { runtime, db, catalog, deployment, config })
    }
    fn command(&mut self, ticket: &str, command: &Value) -> Result<Value> {
        LocalFactoryGuest {
            runtime: &mut self.runtime, db: &mut self.db,
            engine: &Wamr::interpreter().allow_db(), catalog: &self.catalog,
            deployment: &self.deployment, grants: &self.config.grants,
            inbox_actor: &self.config.inbox_actor,
            runtime_bytes: 32 * 1024 * 1024, stack_bytes: 65_536,
        }.command(ticket, command).map_err(|e| e.to_string())
    }
}
#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
enum Request {
    #[serde(rename = "boot")]
    Boot { id: Value },
    #[serde(rename = "reopen")]
    Reopen { id: Value },
    #[serde(rename = "command")]
    Command { id: Value, ticket: String, command: Value },
}
fn run(root: PathBuf) -> Result<()> {
    let mut companion = None;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    loop {
        // Enforce the line limit before allocating unbounded input.
        let mut raw = Vec::new();
        let n = input.by_ref().take(32_769).read_until(b'\n', &mut raw).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        if n > 32_768 { return Err("request exceeds 32768 bytes".into()); }
        let parsed: std::result::Result<Request,_> = serde_json::from_slice(&raw);
        let id = serde_json::from_slice::<Value>(&raw).ok().and_then(|v| v.get("id").cloned()).unwrap_or(Value::Null);
        let result = (|| match parsed.map_err(|e| e.to_string())? {
            Request::Boot { id: _ } => {
                if companion.is_some() { return Err("already booted".into()); }
                companion = Some(Companion::open(&root)?);
                Ok(json!({"revision":REVISION,"state":"ready"}))
            },
            Request::Reopen { id: _ } => {
                companion.take();
                companion = Some(Companion::open(&root)?);
                Ok(json!({"revision":REVISION,"state":"ready"}))
            },
            Request::Command { id: _, ticket, command } => companion.as_mut().ok_or("not booted")?.command(&ticket,&command),
        })();
        let response = match result { Ok(value) => json!({"id":id,"ok":true,"result":value}), Err(error) => json!({"id":id,"ok":false,"error":error}) };
        serde_json::to_writer(&mut output,&response).map_err(|e| e.to_string())?;
        output.write_all(b"\n").and_then(|_| output.flush()).map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn main() {
    let result = std::env::args_os().nth(1).ok_or("usage: craftmax-coglet-companion STATE_ROOT".to_string()).and_then(|root| run(root.into()));
    if let Err(error) = result { eprintln!("{error}"); std::process::exit(1); }
}
