//! Trusted-local, authenticated receiver composition. No remote listener and no
//! reserved-event injection: DeviceHandler owns inbox append/wake and step custody.
use super::*;
use coglet_proto::{
    authority::{Authority, Grant, Scope},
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
struct Receiver {
    handler: DeviceHandler,
    target: String,
    hub: iroh::EndpointId,
    device: iroh::EndpointId,
}
pub struct Host {
    runtime: tokio::runtime::Runtime,
    receivers: BTreeMap<String, Receiver>,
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
        })
    }
    pub fn provision(&mut self, root: &Path, name: &str, fresh: bool) -> Result<()> {
        if self.receivers.contains_key(name) {
            return Ok(());
        }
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
            let expires = now()
                .ok_or("trusted time absent")?
                .checked_add(86400)
                .ok_or("time overflow")?;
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
                .accept_delegation(hub, device, &target, &delegation, now)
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
        let pin: TargetPin = serde_json::from_value(json!({"grant_generation":1,"delegation_generation":1,"native_schedule":{"trace_id":"0123456789abcdef0123456789abcdef","seed":7,"runtime_bytes":33554432,"stack_bytes":65536}})).map_err(|e| e.to_string())?;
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
            Arc::new(now),
        )?;
        self.receivers.insert(
            name.into(),
            Receiver {
                handler,
                target,
                hub,
                device,
            },
        );
        Ok(())
    }
    pub fn event(&mut self, root: &Path, name: &str, event: Value) -> Result<Value> {
        self.provision(root, name, false)?;
        let receiver = self.receivers.get(name).ok_or("receiver missing")?;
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
        let journal = locked
            .records()
            .iter()
            .find(|r| r["step"] == step)
            .ok_or("committed step missing")?;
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
