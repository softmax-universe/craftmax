//! Trusted-local, authenticated receiver composition. No remote listener and no
//! reserved-event injection: DeviceHandler owns inbox append/wake and step custody.
use super::*;
use coglet_proto::{
    authority::{Authority, Grant, RetainedGrant, RetainedScope, Scope},
    signing,
    transport::{OperationHandler, RequestContext},
};
use coglet_runtime::{DeviceConfig, DeviceHandler, TargetPin, digest};
use iroh::SecretKey;
use std::{
    os::unix::fs::OpenOptionsExt,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const METHODS: [&str; 3] = ["hub.inbox", "manage.pause", "manage.step"];
fn now() -> Option<u64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
}
fn private_dir(path: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(path).map_err(|e| e.to_string())?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))
        .map_err(|e| e.to_string())
}
fn key(root: &Path, name: &str, fresh: bool) -> Result<SecretKey> {
    let path = root.join(format!("{name}.key"));
    if fresh {
        let mut bytes = [0; 32];
        std::fs::File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut bytes))
            .map_err(|e| e.to_string())?;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| e.to_string())?;
    }
    let bytes: [u8; 32] = std::fs::read(path)
        .map_err(|e| e.to_string())?
        .try_into()
        .map_err(|_| "invalid local key")?;
    Ok(SecretKey::from_bytes(&bytes))
}
fn signed(key: &SecretKey, purpose: &str, statement: Value) -> Result<Value> {
    let signature = hex::encode(
        key.sign(&signing::preimage(purpose, &statement).map_err(|e| e.to_string())?)
            .to_bytes(),
    );
    Ok(json!({"statement":statement,"signer":key.public().to_string(),"signature":signature}))
}
// The retained journal is append-only. Index each record once, including on
// reopen, so old duplicate inbox receipts still resolve without rescanning it.
#[derive(Default)]
struct JournalIndex {
    cursor: usize,
    steps: BTreeMap<u64, usize>,
}
impl JournalIndex {
    fn find<'a>(&mut self, records: &'a [Value], step: u64) -> Result<&'a Value> {
        if records.len() < self.cursor {
            return Err("guest journal moved backwards".into());
        }
        for (offset, record) in records.iter().enumerate().skip(self.cursor) {
            let id = record["step"].as_u64().ok_or("journal step absent")?;
            self.steps.entry(id).or_insert(offset);
        }
        self.cursor = records.len();
        self.steps
            .get(&step)
            .and_then(|i| records.get(*i))
            .ok_or_else(|| "committed step missing".into())
    }
}

const GRANT_TTL: u64 = 86_400;
const RENEW_BEFORE: u64 = 3_600;

// This in-process host is the local operator for these exact three methods.
// Renew all intersecting rows in one SQLite transaction; never reset the WAL,
// enroll a missing peer, broaden a scope, or resurrect an explicit revocation.
fn renew_authority(
    path: &Path,
    hub: iroh::EndpointId,
    device: iroh::EndpointId,
    target: &str,
    guest_key: &SecretKey,
    unix: u64,
) -> Result<(u64, u64, u64)> {
    use rusqlite::params;
    let mut db = rusqlite::Connection::open(path).map_err(|e| e.to_string())?;
    db.busy_timeout(Duration::from_secs(5))
        .map_err(|e| e.to_string())?;
    let mut tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let read = || -> rusqlite::Result<(String, bool)> {
        tx.query_row("SELECT signed,active FROM proto_delegations WHERE hub=?1 AND device=?2 AND coglet=?3 AND purpose='delegation'",
                     params![hub.to_string(),device.to_string(),target], |r| Ok((r.get(0)?,r.get(1)?)))
    };
    let (proof, active) = read().map_err(|e| e.to_string())?;
    if !active {
        return Err("local delegation revoked".into());
    }
    let proof: Value = serde_json::from_str(&proof).map_err(|e| e.to_string())?;
    let methods =
        signing::delegation_methods(&proof, &target[7..], None).map_err(|e| e.to_string())?;
    if methods != METHODS
        || proof["statement"]["hub"] != hub.to_string()
        || proof["statement"]["device"] != device.to_string()
        || proof["statement"]["coglet"] != target
    {
        return Err("local delegation binding changed".into());
    }
    let dg = proof["statement"]["generation"]
        .as_u64()
        .ok_or("delegation generation")?;
    let mut expiry = proof["statement"]["expires"]
        .as_u64()
        .ok_or("delegation expiry")?;
    let mut gg = None;
    let mut rows = Vec::new();
    for method in METHODS {
        let row: (String,String,String,String) = tx.query_row(
            "SELECT g.generation,g.expires,s.generation,s.expires FROM proto_grants g JOIN proto_peers p ON p.peer=g.peer JOIN proto_scopes s ON s.peer=g.peer AND s.method=g.method AND s.target=g.target WHERE g.peer=?1 AND g.target=?2 AND g.method=?3 AND s.actor=?4 AND s.ticket=''",
            params![hub.to_string(),target,method,guests::USER], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).map_err(|e| e.to_string())?;
        let generation = row.0.parse::<u64>().map_err(|e| e.to_string())?;
        let ge = row.1.parse::<u64>().map_err(|e| e.to_string())?;
        let se = row.3.parse::<u64>().map_err(|e| e.to_string())?;
        if ge == 0 || se == 0 || row.0 != row.2 || gg.is_some_and(|n| n != generation) {
            return Err("local grants revoked or generations differ".into());
        }
        gg = Some(generation);
        expiry = expiry.min(ge).min(se);
        rows.push(RetainedGrant {
            grant: Grant {
                method: method.into(),
                target: Some(target.into()),
                generation,
                expires: ge,
            },
            scopes: vec![RetainedScope {
                scope: Scope {
                    actor: guests::USER.into(),
                    ticket: None,
                },
                generation: row.2.parse::<u64>().map_err(|e| e.to_string())?,
                expires: se,
            }],
        });
    }
    let gg = gg.ok_or("local grants absent")?;
    if expiry > unix.saturating_add(RENEW_BEFORE) {
        return Ok((gg, dg, expiry));
    }
    let next_gg = gg.checked_add(1).ok_or("grant generation overflow")?;
    let next_dg = dg.checked_add(1).ok_or("delegation generation overflow")?;
    let expires = unix.checked_add(GRANT_TTL).ok_or("time overflow")?;
    let delegation = signed(
        guest_key,
        "delegation",
        json!({"purpose":"delegation","hub":hub.to_string(),"device":device.to_string(),"coglet":target,"generation":next_dg,"expires":expires,"methods":METHODS}),
    )?;
    Authority::renew_retained_receiver_in(
        &mut tx,
        hub,
        device,
        hub,
        target,
        &proof,
        &delegation,
        &rows,
        || Some(unix),
    )
    .map_err(|e| format!("local receiver renewal refused: {e}"))?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok((next_gg, next_dg, expires))
}

struct Receiver {
    handler: DeviceHandler,
    renew_at: u64,
    journal: JournalIndex,
    target: String,
    hub: iroh::EndpointId,
    device: iroh::EndpointId,
}
pub struct Host {
    runtime: tokio::runtime::Runtime,
    receivers: BTreeMap<String, Receiver>,
    clock: Arc<dyn Fn() -> Option<u64> + Send + Sync>,
}
// A reopened coworld guest replays its retained voxel/skill state on the first step; this
// must outlast that cold step on a loaded runner. The Node host still bounds the whole event.
const EVENT_DEADLINE_MS: u64 = 30_000;

impl Host {
    pub fn new() -> Result<Self> {
        Ok(Self {
            runtime: tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?,
            receivers: BTreeMap::new(),
            clock: Arc::new(now),
        })
    }
    pub fn provision(&mut self, root: &Path, name: &str, fresh: bool) -> Result<()> {
        let fresh = fresh || (name == "skills" && !root.join("skills-receiver").exists());
        let unix = (self.clock)().ok_or("trusted time absent")?;
        if self.receivers.get(name).is_some_and(|r| unix < r.renew_at) {
            return Ok(());
        }
        // Drop the old handler before replacing generation pins. Host requests
        // are serialized; no guest execution is in flight here.
        self.receivers.remove(name);
        let root = root.join(format!("{name}-receiver"));
        if fresh {
            private_dir(&root)?;
        } else if !root.is_dir() {
            return Err("managed guest deployment missing; no implicit bootstrap".into());
        }
        let hub_key = key(&root, "hub", fresh)?;
        let device_key = key(&root, "device", fresh)?;
        let guest_key = key(&root, "guest", fresh)?;
        let hub = hub_key.public();
        let device = device_key.public();
        let target = format!("coglet:{}", guest_key.public());
        let (mut setup, _) = guests::setup(name)?;
        setup["manifest"]["id"] = json!(target);
        if name == "face" {
            setup["initial_files"]["/code/face/identity.json"] = json!(hex::encode(
                serde_json::to_vec(&json!({"coglet":target})).map_err(|e| e.to_string())?
            ));
        }
        setup["initial_files"]["/code/manifest.json"] = json!(hex::encode(
            serde_json::to_vec(&setup["manifest"]).map_err(|e| e.to_string())?
        ));
        // Explicit finite catalog/grants derived from the pinned guest manifest,
        // never supplied by input JSON. This host does not dispatch these effects.
        let manifest = &setup["manifest"];
        let mut operations = manifest["subscriptions"]
            .as_array()
            .ok_or("subscriptions")?
            .clone();
        operations.extend(
            manifest["required_capabilities"]
                .as_array()
                .ok_or("capabilities")?
                .clone(),
        );
        let grants = json!({"coglet":target,"operations":operations,"resources":manifest["exclusive_outputs"]});
        let catalog = json!([{"name":"craftmax.local","events":manifest["subscriptions"],"reads":[],"actions":manifest["required_capabilities"],"exclusive":manifest["exclusive_outputs"]}]);
        let wal = root
            .join("wal")
            .join(digest(target.as_bytes()))
            .join("state.wal");
        if !fresh && !wal.is_file() {
            return Err("managed guest WAL missing; no implicit initialization".into());
        }
        let authority_path = root.join("authority.sqlite");
        if !fresh && !authority_path.is_file() {
            return Err("guest authority missing".into());
        }
        let authority = Authority::open(&authority_path).map_err(|e| e.to_string())?;
        if fresh {
            let expires = unix.checked_add(GRANT_TTL).ok_or("time overflow")?;
            let method_grants: Vec<_> = METHODS
                .iter()
                .map(|m| Grant {
                    method: (*m).into(),
                    target: Some(target.clone()),
                    expires,
                    generation: 1,
                })
                .collect();
            authority
                .open_window(Duration::from_secs(30))
                .map_err(|e| e.to_string())?;
            let invite = authority
                .issue_invite(hub, Duration::from_secs(30), method_grants.clone())
                .map_err(|e| e.to_string())?;
            authority
                .enroll(hub, Some(&invite))
                .map_err(|e| e.to_string())?;
            for grant in &method_grants {
                authority
                    .provision_scope(
                        hub,
                        &Scope {
                            actor: guests::USER.into(),
                            ticket: None,
                        },
                        grant,
                    )
                    .map_err(|e| e.to_string())?;
            }
            let delegation = signed(
                &guest_key,
                "delegation",
                json!({"purpose":"delegation","hub":hub.to_string(),"device":device.to_string(),"coglet":target,"generation":1,"expires":expires,"methods":METHODS}),
            )?;
            authority
                .accept_delegation(hub, device, &target, &delegation, || Some(unix))
                .map_err(|e| e.to_string())?;
            private_dir(wal.parent().ok_or("WAL parent")?)?;
            let files: BTreeMap<String, String> = setup["initial_files"]
                .as_object()
                .ok_or("code files")?
                .iter()
                .map(|(p, v)| {
                    Ok((
                        p.strip_prefix("/code/")
                            .ok_or("non-code bootstrap file")?
                            .to_owned(),
                        v.as_str().ok_or("file bytes")?.to_owned(),
                    ))
                })
                .collect::<Result<_>>()?;
            let revision =
                coglet_proto::manage_patch::code_tree_hash(&files).map_err(|e| e.to_string())?;
            let mut patch = json!({"revision":revision,"generation":1,"files":files.iter().map(|(path,bytes)| json!({"path":path,"bytes":bytes})).collect::<Vec<_>>(),"signature":"0".repeat(128)});
            let preimage = coglet_proto::manage_patch::Patch::from_value(patch.clone())
                .and_then(|p| p.preimage(&hub.to_string(), &target))
                .map_err(|e| e.to_string())?;
            patch["signature"] = json!(hex::encode(hub_key.sign(&preimage).to_bytes()));
            RuntimeService::open(&wal, &setup, 128)?.managed_install(&json!({"live_commit":revision,"initial":revision,"patch":patch,"router":hub.to_string(),"target":target,"delegation":delegation}), "ffffffffffffffffffffffffffffffff")?;
            let mut kill = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(root.join("kill.json"))
                .map_err(|e| e.to_string())?;
            kill.write_all(br#"{"latched":false}"#)
                .and_then(|_| kill.sync_all())
                .map_err(|e| e.to_string())?;
        }
        // Fence a post-inbox/pre-step crash rather than executing the retained
        // wake as if it belonged to a new caller. Never recreate missing files.
        if !fresh {
            let store = coglet_runtime::DurableStore::open_completed(&wal)?;
            let state = store.state().ok_or("managed guest state absent")?;
            if state["receiver"]["pending"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
            {
                return Err("recovered receiver operation needs explicit reconciliation".into());
            }
            drop(store);
            let service = RuntimeService::open(&wal, &setup, 128)?;
            if service.queued() != 0 {
                return Err("recovered pending inbox needs explicit reconciliation".into());
            }
        }
        let (grant_generation, delegation_generation, expires) =
            renew_authority(&authority_path, hub, device, &target, &guest_key, unix)?;
        let pin: TargetPin = serde_json::from_value(json!({"grant_generation":grant_generation,"delegation_generation":delegation_generation,"native_schedule":{"trace_id":"0123456789abcdef0123456789abcdef","seed":7,"runtime_bytes":33554432,"stack_bytes":65536}})).map_err(|e| e.to_string())?;
        let _guard = self.runtime.enter();
        let handler = DeviceHandler::new(
            DeviceConfig {
                hub,
                device,
                wal_root: root.join("wal"),
                quarantine: root.join("quarantine"),
                catalog,
                grants,
                kill_switch: Some(root.join("kill.json")),
                targets: BTreeMap::from([(target.clone(), pin)]),
                adapter: None,
                profile: None,
            },
            authority,
            root.join("unused-validator"),
            self.clock.clone(),
        )?;
        self.receivers.insert(
            name.into(),
            Receiver {
                handler,
                renew_at: expires.saturating_sub(RENEW_BEFORE),
                journal: JournalIndex::default(),
                target,
                hub,
                device,
            },
        );
        Ok(())
    }
    pub fn skills_index(&mut self, root: &Path) -> Result<coglet_memory::index::Index> {
        self.provision(root, "skills", false)?;
        let receiver = self
            .receivers
            .get("skills")
            .ok_or("skills receiver missing")?;
        // Reopened receivers load their service lazily. Pause opens the existing
        // WAL without appending a guest inbox event (or rerunning bootstrap).
        if receiver.handler.share_service(&receiver.target).is_none() {
            let request = json!({"method":"manage.pause","target":receiver.target,
                "correlation_id":"0123456789abcdef0123456789abcdef","timeout_ms":EVENT_DEADLINE_MS,
                "params":{},"context":{"actor":guests::USER}});
            let context = RequestContext {
                peer: receiver.hub,
                local: receiver.device,
                deadline: tokio::time::Instant::now() + Duration::from_millis(EVENT_DEADLINE_MS),
                invocation: Arc::new(()),
            };
            let reply = self
                .runtime
                .block_on(receiver.handler.handle(context, request));
            if reply["type"] != "reply" || reply["result"]["state"] != "applied" {
                return Err(format!("skills reopen failed: {reply}"));
            }
        }
        let service = receiver
            .handler
            .share_service(&receiver.target)
            .ok_or("skills service absent")?;
        let locked = service.lock().map_err(|_| "skills service poisoned")?;
        // Only committed output is authoritative. Never derive admission state
        // from pending input, candidates, or a host projection.
        for record in locked.records().iter().rev() {
            if record["status"] != "committed" {
                continue;
            }
            if let Some(encoded) = record["output_files"]["/data/memory-state.json"].as_str() {
                let bytes = hex::decode(encoded).map_err(|e| e.to_string())?;
                let state: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                return coglet_memory::index::Index::decode(
                    state["index"]
                        .as_str()
                        .ok_or("skills index absent")?
                        .as_bytes(),
                )
                .map_err(|e| format!("skills index invalid: {e:?}"));
            }
        }
        coglet_memory::index::Index::build(1, vec![])
            .map_err(|e| format!("empty skills index: {e:?}"))
    }
    pub fn event(&mut self, root: &Path, name: &str, event: Value) -> Result<Value> {
        self.provision(root, name, false)?;
        let receiver = self.receivers.get_mut(name).ok_or("receiver missing")?;
        let identity = digest(&coglet_runtime::cbor(&event)?);
        let request = |method: &str, params: Value| {
            let mut request = json!({"method":method,"target":receiver.target,"correlation_id":&digest(format!("{method}:{identity}").as_bytes())[..32],"timeout_ms":EVENT_DEADLINE_MS,"params":params});
            if method != "hub.inbox" {
                request["context"] = json!({"actor":guests::USER});
            }
            request
        };
        let context = || RequestContext {
            peer: receiver.hub,
            local: receiver.device,
            deadline: tokio::time::Instant::now() + Duration::from_millis(EVENT_DEADLINE_MS),
            invocation: Arc::new(()),
        };
        let call = |req: Value| -> Result<Value> {
            coglet_runtime::validate("hub-request", &req)
                .map_err(|e| format!("local receiver request invalid: {e}; {req}"))?;
            let method = req["method"].clone();
            let result = self
                .runtime
                .block_on(receiver.handler.handle(context(), req));
            if result["type"] != "reply" {
                return Err(format!(
                    "authenticated receiver refused {}: {result}",
                    method
                ));
            }
            Ok(result["result"].clone())
        };
        let pause = call(request("manage.pause", json!({})))?;
        if pause["state"] != "applied" {
            return Err(format!("guest pause not applied: {pause}"));
        }
        let before = receiver
            .handler
            .share_service(&receiver.target)
            .map(|s| {
                s.lock()
                    .map(|l| l.records().len())
                    .map_err(|_| "guest service poisoned")
            })
            .transpose()?
            .unwrap_or(0);
        let inbox = call(request(
            "hub.inbox",
            json!({"actor":guests::USER,"message":{"id":&identity[..32],"sender":event["source"],"event":event}}),
        ))?;
        if inbox["state"] != "applied" {
            return Err(format!("guest inbox not applied: {inbox}"));
        }
        let result = call(request("manage.step", json!({})))?;
        if result["receipt"]["state"] != "applied" {
            let diagnostic = receiver
                .handler
                .share_service(&receiver.target)
                .and_then(|s| {
                    let locked = s.lock().ok()?;
                    locked.records().last().map(
                        |r| json!({"status":r["status"],"failure":r["failure"],"usage":r["usage"]}),
                    )
                });
            return Err(format!(
                "guest step not applied: {result}; journal={diagnostic:?}"
            ));
        }
        let service = receiver
            .handler
            .share_service(&receiver.target)
            .ok_or("guest service absent")?;
        let locked = service.lock().map_err(|_| "guest service poisoned")?;
        let step = result["step"].as_u64().ok_or("guest step absent")?;
        let journal = receiver.journal.find(locked.records(), step)?;
        if journal["status"] != "committed" {
            return Err("guest journal not committed".into());
        }
        let replay = locked.records().len() == before;
        // Read only the terminal reply emitted by this committed coworld step.
        // The inbox row id is derived from the complete admitted event.
        let memory_reply = if name == "coworld" {
            let encoded = journal["output_files"]["/data/coworld-memory.json"]
                .as_str()
                .ok_or("coworld committed state absent")?;
            let bytes = hex::decode(encoded).map_err(|e| e.to_string())?;
            let state: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
            state["replies"]
                .as_array()
                .and_then(|rows| rows.iter().find(|row| row["inbox_id"] == &identity[..32]))
                .cloned()
                .ok_or("coworld terminal reply absent")?
        } else {
            Value::Null
        };
        Ok(
            json!({"guest":name,"revision":REVISION,"replayed":replay,"memory_reply":memory_reply,"committed":{"journal":{"status":journal["status"],"record_hash":journal["record_hash"],"actions":if replay { json!([]) } else { journal["actions"].clone() },"timers":if replay { json!([]) } else { journal["timers"].clone() },"llm_requests":if replay { json!([]) } else { journal["llm_requests"].clone() },"usage":journal["usage"]}}}),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn event(seq: u64) -> Value {
        json!({"source":guests::USER,"kind":"face.say","seq":seq,"logical_time":seq,"correlation_id":format!("{seq:032x}"),"payload":{"text":"native inbox test"}})
    }
    #[test]
    fn journal_cursor_visits_only_new_records_and_resolves_old_receipts() {
        let mut index = JournalIndex::default();
        let mut records: Vec<Value> = (0..120)
            .map(|step| json!({"step":step,"status":"committed"}))
            .collect();
        assert_eq!(index.find(&records, 119).unwrap()["step"], 119);
        assert_eq!(index.cursor, 120);
        // A historical row is deliberately unreadable: a full rescan fails.
        records[0] = Value::Null;
        records.push(json!({"step":120}));
        assert_eq!(index.find(&records, 120).unwrap()["step"], 120);
        assert_eq!(index.find(&records, 1).unwrap()["step"], 1);
        assert_eq!(index.cursor, 121);
        assert!(index.find(&records[..100], 1).is_err());
    }

    #[test]
    fn expired_receivers_renew_on_open_and_live_refresh_without_losing_state() {
        use std::sync::atomic::{AtomicU64, Ordering};
        let clock = Arc::new(AtomicU64::new(now().unwrap()));
        let root = tempfile::tempdir().unwrap();
        for name in ["face", "memory", "skills", "coworld"] {
            let mut host = Host::new().unwrap();
            let c = clock.clone();
            host.clock = Arc::new(move || Some(c.load(Ordering::SeqCst)));
            host.provision(root.path(), name, true).unwrap();
            let target = host.receivers[name].target.clone();
            if name == "face" {
                host.event(root.path(), name, event(1)).unwrap();
            }
            // Force expiry while the process remains open.
            clock.fetch_add(GRANT_TTL + 1, Ordering::SeqCst);
            host.provision(root.path(), name, false).unwrap();
            assert_eq!(
                host.receivers[name].handler.config().targets[&target].grant_generation,
                2
            );
            if name == "face" {
                host.event(root.path(), name, event(2)).unwrap();
            }
            drop(host);
            // Reopen another day later, recovering the exact same installation.
            clock.fetch_add(GRANT_TTL + 1, Ordering::SeqCst);
            let mut host = Host::new().unwrap();
            let c = clock.clone();
            host.clock = Arc::new(move || Some(c.load(Ordering::SeqCst)));
            host.provision(root.path(), name, false).unwrap();
            assert_eq!(host.receivers[name].target, target);
            assert_eq!(
                host.receivers[name].handler.config().targets[&target].grant_generation,
                3
            );
            if name == "face" {
                host.event(root.path(), name, event(3)).unwrap();
            }
            let db = root
                .path()
                .join(format!("{name}-receiver/authority.sqlite"));
            let authority = Authority::open(&db).unwrap();
            authority
                .revoke_delegation(host.receivers[name].hub, &target)
                .unwrap();
            clock.fetch_add(GRANT_TTL + 1, Ordering::SeqCst);
            assert!(
                host.provision(root.path(), name, false)
                    .unwrap_err()
                    .contains("revoked")
            );
        }
    }

    #[test]
    fn renewal_refuses_revoked_grants_and_missing_clock_without_partial_writes() {
        use std::sync::atomic::{AtomicU64, Ordering};
        let clock = Arc::new(AtomicU64::new(now().unwrap()));
        let root = tempfile::tempdir().unwrap();
        let mut host = Host::new().unwrap();
        let c = clock.clone();
        host.clock = Arc::new(move || Some(c.load(Ordering::SeqCst)));
        host.provision(root.path(), "face", true).unwrap();
        let receiver = &host.receivers["face"];
        let target = receiver.target.clone();
        let hub = receiver.hub;
        let db = root.path().join("face-receiver/authority.sqlite");
        // Refuse unavailable time even while the live handler is cached.
        host.clock = Arc::new(|| None);
        assert!(
            host.provision(root.path(), "face", false)
                .unwrap_err()
                .contains("trusted time")
        );
        let c = clock.clone();
        host.clock = Arc::new(move || Some(c.load(Ordering::SeqCst)));
        // Revoke the last selected method: earlier rows must not be renewed.
        let mut db = rusqlite::Connection::open(db).unwrap();
        let tx = db
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .unwrap();
        Authority::revoke_grant_in(&tx, hub, "manage.step", Some(&target), 2).unwrap();
        tx.commit().unwrap();
        let snapshot = |db: &rusqlite::Connection| -> Vec<(String, String, String)> {
            db.prepare("SELECT method,expires,generation FROM proto_grants ORDER BY method")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap()
        };
        let before = snapshot(&db);
        let delegation: String = db
            .query_row("SELECT signed FROM proto_delegations", [], |r| r.get(0))
            .unwrap();
        clock.fetch_add(GRANT_TTL + 1, Ordering::SeqCst);
        assert!(host.provision(root.path(), "face", false).is_err());
        assert_eq!(snapshot(&db), before);
        assert_eq!(
            db.query_row::<String, _, _>("SELECT signed FROM proto_delegations", [], |r| r.get(0))
                .unwrap(),
            delegation
        );
        assert!(!host.receivers.contains_key("face"));
    }

    #[test]
    fn authenticated_face_repeats_reopen_and_kill_fence() {
        let root = tempfile::tempdir().unwrap();
        {
            let mut host = Host::new().unwrap();
            host.provision(root.path(), "face", true).unwrap();
            // The configured shared-room Face sleeps until a trusted presence
            // update establishes a nearby human. Keep speech/replay assertions
            // on subsequent events rather than bypassing that room policy.
            let mut presence = event(1);
            presence["kind"] = json!("face.presence");
            presence["payload"] = json!({"near":[{"name":"Steve","dist":8}]});
            host.event(root.path(), "face", presence).unwrap();
            let first = host.event(root.path(), "face", event(2)).unwrap();
            assert_eq!(
                first["committed"]["journal"]["actions"][0]["capability"],
                "speech.speak_chunk"
            );
            assert_eq!(
                host.event(root.path(), "face", event(2)).unwrap()["replayed"],
                true
            );
            assert_eq!(
                host.event(root.path(), "face", event(3)).unwrap()["replayed"],
                false
            );
        }
        let mut host = Host::new().unwrap();
        let replay = host.event(root.path(), "face", event(2)).unwrap();
        assert_eq!(replay["replayed"], true);
        assert_eq!(replay["committed"]["journal"]["actions"], json!([]));
        std::fs::write(
            root.path().join("face-receiver/kill.json"),
            br#"{"latched":true}"#,
        )
        .unwrap();
        assert!(host.event(root.path(), "face", event(4)).is_err());
    }
    #[test]
    fn admitted_unexecuted_inbox_is_not_rebound_after_restart() {
        let root = tempfile::tempdir().unwrap();
        {
            let mut host = Host::new().unwrap();
            host.provision(root.path(), "face", true).unwrap();
            let receiver = host.receivers.get("face").unwrap();
            let request = json!({"method":"hub.inbox","target":receiver.target,"correlation_id":"11111111111111111111111111111111","timeout_ms":5000,"params":{"actor":guests::USER,"message":{"id":"22222222222222222222222222222222","sender":guests::USER,"event":event(1)}}});
            let context = RequestContext {
                peer: receiver.hub,
                local: receiver.device,
                deadline: tokio::time::Instant::now() + Duration::from_secs(5),
                invocation: Arc::new(()),
            };
            let reply = host
                .runtime
                .block_on(receiver.handler.handle(context, request));
            assert_eq!(reply["result"]["state"], "applied", "{reply}");
        }
        let mut reopened = Host::new().unwrap();
        let error = reopened.event(root.path(), "face", event(2)).unwrap_err();
        assert!(error.contains("explicit reconciliation"), "{error}");
    }
}
