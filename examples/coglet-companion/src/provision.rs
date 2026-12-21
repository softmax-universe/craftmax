//! Explicit, fresh-only trusted-local bootstrap. No live DB mutation or upgrade.
use super::*;
use coglet_db::{
    CodeRange, CompatibilityFloor, Grants, Migration, OperatorApproval, Pins, RecoveryBundle,
    RestoreVerifier,
};
use coglet_runtime::{
    cbor,
    database::{DatabaseStep, Deployment},
    digest,
};
use std::fs;

struct BootstrapApproval(String);
impl OperatorApproval for BootstrapApproval {
    fn verify_migration(
        &mut self,
        migration: &Migration,
        claimed: &str,
        proof: &[u8],
    ) -> Result<()> {
        if claimed == self.0 && migration.digest()? == self.0 && proof == self.0.as_bytes() {
            Ok(())
        } else {
            Err("bootstrap migration approval mismatch".into())
        }
    }
}
struct EmptyHistory {
    owner: String,
    catalog: String,
}
impl RestoreVerifier for EmptyHistory {
    fn verify_replay_and_references(&mut self, owner: &str, bundle: &RecoveryBundle) -> Result<()> {
        // Before a runtime is created there are no records to replay or refs to
        // resolve. Refuse use as a verifier for ANY subsequent state.
        if owner == self.owner
            && bundle.journal_head == digest(b"")
            && bundle.catalog_hash == self.catalog
            && bundle.decisions.is_empty()
            && bundle.blobs.is_empty()
        {
            Ok(())
        } else {
            Err("bootstrap verifier refuses nonempty history".into())
        }
    }
}
const HISTORY: &str = "CREATE TABLE IF NOT EXISTS schema_migrations(version BIGINT PRIMARY KEY NOT NULL, applied_at BIGINT NOT NULL, migration_hash TEXT NOT NULL);";
fn sql() -> Result<&'static str> {
    coglet_factory::SCHEMA_SQL
        .split_once("CREATE TABLE schema_migrations")
        .map(|(s, _)| s.trim())
        .ok_or("pinned Factory schema changed".into())
}
fn target_schema(root: &Path, owner: &str) -> Result<String> {
    let probe = tempfile::tempdir_in(root).map_err(|e| e.to_string())?;
    let db = Database::open(
        &probe.path().canonicalize().map_err(|e| e.to_string())?,
        owner,
    )?;
    let path = db.path().to_owned();
    drop(db);
    rusqlite::Connection::open(path)
        .and_then(|c| {
            c.execute_batch(&format!(
                "{}\n{HISTORY}\nPRAGMA user_version=1;",
                sql().map_err(|_| rusqlite::Error::InvalidQuery)?
            ))
        })
        .map_err(|e| e.to_string())?;
    Ok(Database::open(
        &probe.path().canonicalize().map_err(|e| e.to_string())?,
        owner,
    )?
    .schema_pin()?
    .1)
}
pub fn initialize(root: &Path) -> Result<Value> {
    initialize_fresh(root, initialize_created)
}

fn initialize_fresh(root: &Path, provision: impl FnOnce(&Path) -> Result<Value>) -> Result<Value> {
    // Only clean up a directory we created; existing state is never adopted or reset.
    fs::create_dir(root).map_err(|e| format!("fresh state directory required: {e}"))?;
    match provision(root) {
        Ok(value) => Ok(value),
        Err(error) => {
            fs::remove_dir_all(root).map_err(|cleanup| {
                format!(
                    "{error}; failed to remove partial state at {}: {cleanup}",
                    root.display()
                )
            })?;
            Err(error)
        }
    }
}

fn initialize_created(root: &Path) -> Result<Value> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(root, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    }
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let original = include_bytes!("../.build/factory.wasm").to_vec();
    let code = crate::normalize::canonicalize(&original)?;
    let catalog = catalog::approved()?;
    let catalog_hash = catalog.digest()?;
    let owner = format!("coglet:{}", digest(&code));
    let source = format!(
        "coglet:{}",
        digest(b"craftmax trusted-local Factory ticket source")
    );
    let grants = vec!["db.read".into(), "db.write".into(), "llm.complete".into()];
    let manifest = json!({"version":"1.1","id":owner,"subscriptions":[],
        "required_capabilities":["db.read","db.write","llm.complete"],"exclusive_outputs":[],
        "budgets":{"compute_mode":coglet_engine_wamr::COMPUTE_MODE,"compute":2_000_000_000u64,
        "memory_pages":256,"host_bytes":4_000_000,"wall_time_us":60_000_000,"max_events":1},
        "database":{"schema_min":1,"schema_max":1,"catalog_hash":catalog_hash}});
    let provenance = json!({"version":"0.1","source_commit":REVISION,
        "recipe_sha256":digest(b"cargo build --locked --release --target wasm32-wasip1; --max-memory=16777216; strip=symbols"),
        "policy_sha256":digest(b"trusted-local Factory bootstrap; no dispatch"),
        "original_sha256":digest(&original),"rewritten_sha256":digest(&code),
        "transform_sha256":digest(include_bytes!("normalize.rs"))});
    let trace = &digest(b"craftmax Factory initial segment")[..32];
    let setup = json!({"manifest":manifest,
        "initial_files":{"/code/bin/step.wasm":hex::encode(&code),"/code/build/provenance.cbor":hex::encode(cbor(&provenance)?)},
        "initial_effect_ids":{"actions":[],"timers":[],"llm_requests":[]},
        "initial_inbox_wakes":[],"initial_timers":[],"initial_llm_requests":[],"initial_actions":[],
        "inputs":{"trace_id":trace}});
    let mut db = Database::open(&root, &owner)?;
    let (from_version, from_schema_hash) = db.schema_pin()?;
    let range = CodeRange {
        code_hash: digest(&code),
        min: 1,
        max: 1,
    };
    let migration = Migration {owner:owner.clone(),from_version,from_schema_hash,
        to_version:1,to_schema_hash:target_schema(&root,&owner)?,sql:sql()?.into(),
        compatibility:CompatibilityFloor {previous:range.clone(),current:range},
        recovery_plan:"Bootstrap only. Retain empty recovery archive; never restore over external effects. No external dispatch is enabled.".into()};
    let approval = migration.digest()?;
    let bundle = RecoveryBundle {
        journal_head: digest(b""),
        catalog_hash: catalog_hash.clone(),
        decisions: vec![],
        blobs: BTreeMap::new(),
    };
    db.migrate(
        &migration,
        approval.as_bytes(),
        &mut BootstrapApproval(approval.clone()),
        &root.join("bootstrap-backup"),
        &root.join("bootstrap-trial"),
        &bundle,
        &mut EmptyHistory {
            owner: owner.clone(),
            catalog: catalog_hash.clone(),
        },
    )?;
    // Explicit initial source policy is immutable for this companion. This is
    // trusted host provisioning before runtime creation, not guest SQL authority.
    rusqlite::Connection::open(db.path())
        .and_then(|c| {
            c.execute(
                "INSERT INTO objects VALUES('factory-ticket-authority','policy','active',?1,1,0,0)",
                [serde_json::to_string(&vec![&source]).unwrap()],
            )
        })
        .map_err(|e| e.to_string())?;
    let target: Value = serde_json::from_str(include_str!("../minecraft-target.json"))
        .map_err(|e| e.to_string())?;
    let policy = json!({"owner":source,"reply_sender":capability::REPLY_SOURCE,"model":"minecraft-factory","target":target});
    // The generic Database ABI bounds every text cell, including reads.
    // SQLite itself would accept an unreadable policy and fail only at first use.
    if policy.to_string().len() > 65536 {
        return Err("Minecraft Factory policy exceeds Database text-cell limit".into());
    }
    rusqlite::Connection::open(db.path())
        .and_then(|c| {
            c.execute(
        "INSERT INTO objects VALUES('factory-capability-policy','policy','active',?1,1,0,0)",
        [policy.to_string()])
        })
        .map_err(|e| e.to_string())?;
    let mut runtime = RuntimeService::open(&root.join("runtime.wal"), &setup, 4)?;
    runtime.enqueue(json!({"source":source,"kind":"factory.inspect","seq":0,"logical_time":0,"payload":{"id":"factory-ticket-authority"},"correlation_id":"00000000000000000000000000000000"}))?;
    let (schema_version, schema_hash) = db.schema_pin()?;
    let context = json!({"trace_id":trace,"logical_time":0,"seed":7,"budgets":manifest["budgets"],"grants":grants,"boundary":[]});
    let result = runtime
        .run_next_database(
            &context,
            DatabaseStep {
                engine: &Wamr::interpreter().allow_db(),
                code: &code,
                deployment: Deployment {
                    manifest: &manifest,
                    grants: &grants,
                    pins: Pins {
                        code_hash: digest(&code),
                        schema_version,
                        schema_hash,
                        catalog_hash,
                        grants: Grants {
                            read: true,
                            write: true,
                        },
                        intent_kinds: Default::default(),
                    },
                },
                db: &mut db,
                catalog: &catalog,
                runtime_bytes: 32 * 1024 * 1024,
                stack_bytes: 65536,
                gate: None,
            },
        )?
        .ok_or("initial Factory step missing")?;
    if result["journal"]["status"] != "committed" {
        return Err(format!("initial Factory step did not commit: {result}"));
    }
    let config = Config {
        revision: REVISION.into(),
        setup,
        source,
        inbox_actor: format!("hub:{}", digest(b"craftmax trusted-local companion")),
        grants,
    };
    let deployment = FactoryDeployment {
        manifest,
        code: serde_json::from_value(config.setup["initial_files"].clone())
            .map_err(|e| e.to_string())?,
        source: config.source.clone(),
    };
    runtime.verify_database_application(&db, &deployment.manifest, &deployment.code)?;
    let raw = serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(root.join("deployment.json"))
        .map_err(|e| e.to_string())?;
    file.write_all(&raw)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    fs::File::open(&root)
        .and_then(|f| f.sync_all())
        .map_err(|e| e.to_string())?;
    guests::initialize(&root)?;
    Ok(
        json!({"state":"initialized","revision":REVISION,"owner":owner,"migration_digest":approval,"wasm_sha256":digest(&code),"initial_step":"committed"}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_init_removes_partial_state_and_can_retry() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("state");
        let error = initialize_fresh(&root, |created| {
            fs::create_dir(created.join("guests")).unwrap();
            fs::write(created.join("deployment.json"), b"partial").unwrap();
            fs::write(created.join("guests/fast.wal"), b"partial").unwrap();
            Err("fast guest did not commit: deadline_exceeded".into())
        })
        .unwrap_err();
        assert!(error.contains("deadline_exceeded"));
        assert!(!root.exists());
        assert_eq!(initialize(&root).unwrap()["state"], "initialized");
        drop(Companion::open(&root).unwrap());
        let (setup, _) = guests::setup("fast").unwrap();
        assert_eq!(setup["manifest"]["budgets"]["wall_time_us"], 1_000_000);
        let runtime = RuntimeService::open(&root.join("guests/fast.wal"), &setup, 4).unwrap();
        assert_eq!(runtime.records().len(), 1);
        assert_eq!(runtime.records()[0]["status"], "committed");
    }

    #[test]
    fn expanded_target_policy_provisions_and_reads_through_database_abi() {
        use coglet_db::{Admission, Cell, Mode};
        use std::time::{Duration, Instant};

        let target: Value = serde_json::from_str(include_str!("../minecraft-target.json")).unwrap();
        let query = &target["primitives"]["mc.query"]["args_schema"];
        for mode in ["heightmap", "can_reach", "structure", "voxel_projection"] {
            assert!(
                query["properties"]["what"]["enum"]
                    .as_array()
                    .unwrap()
                    .contains(&json!(mode))
            );
        }
        assert!(
            !target["primitives"]["mc.clear_area"]["args_schema"]["required"]
                .as_array()
                .unwrap()
                .contains(&json!("floor_y"))
        );
        for field in ["sky", "hazards", "oxygen"] {
            assert!(
                target["state_schema"]["properties"]["perception"]["properties"]
                    .get(field)
                    .is_some()
            );
        }
        assert!(target["state_schema"]["properties"].get("near").is_some());
        assert!(
            target["state_schema"]["properties"]["owner"]["properties"]["snapshot"]["properties"]
                .get("under_feet")
                .is_some()
        );

        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("state");
        assert_eq!(initialize(&root).unwrap()["state"], "initialized");
        let mut companion = Companion::open(&root).unwrap();
        let (schema_version, schema_hash) = companion.db.schema_pin().unwrap();
        let wasm = hex::decode(&companion.deployment.code["/code/bin/step.wasm"]).unwrap();
        let code_hash = digest(&wasm);
        let admission = Admission {
            pins: Pins {
                code_hash: code_hash.clone(),
                schema_version,
                schema_hash,
                catalog_hash: companion.catalog.digest().unwrap(),
                grants: Grants {
                    read: true,
                    write: false,
                },
                intent_kinds: Default::default(),
            },
            schema_min: schema_version,
            schema_max: schema_version,
            deadline: Instant::now() + Duration::from_secs(5),
        };
        let mut unit = companion
            .db
            .admit(&companion.catalog, &code_hash, admission)
            .unwrap();
        let page = unit
            .statement(
                "objects_get",
                Mode::Read,
                &[Cell::Text("factory-capability-policy".into())],
                1,
                65536,
            )
            .unwrap();
        let policy = page.rows[0]
            .iter()
            .find_map(|cell| match cell {
                Cell::Text(text) => serde_json::from_str::<Value>(text)
                    .ok()
                    .filter(|value| value.get("target").is_some())
                    .map(|value| (text, value)),
                _ => None,
            })
            .expect("full policy returned through Cell::Text");
        assert!(policy.0.len() > 4096);
        assert!(policy.0.len() <= 65536);
        assert_eq!(policy.1["target"], target);
    }

    #[test]
    fn existing_state_is_never_removed_or_provisioned() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("keep"), b"existing").unwrap();
        let error = initialize_fresh(root.path(), |_| panic!("must not provision existing state"))
            .unwrap_err();
        assert!(error.contains("fresh state directory required"));
        assert_eq!(fs::read(root.path().join("keep")).unwrap(), b"existing");
    }
}
