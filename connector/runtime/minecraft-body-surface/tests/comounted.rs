//! Release gate: the Minecraft body surface and `coglet-mcp-surface` mounted
//! together on one `coglet-runtime`, one `SurfaceListener` per surface.
//!
//! `coglet-mcp-surface` reaches servers over https only, so the mock MCP server
//! speaks TLS with a CA made for this run. The platform verifier reads it from
//! `SSL_CERT_FILE`, which only Linux honours, so the test runs itself again in
//! a child process that has the variable set.
#![cfg(target_os = "linux")]
mod support;

use coglet_mcp_surface::{McpBackend, config::Config as McpConfig, schema, surface_config};
use coglet_runtime::socket::SurfaceListener;
use coglet_runtime::{DurableStore, RuntimeService, SurfaceBinding, TrustedExtensionCatalog};
use coglet_surface_rust::Surface;
use coglet_surface_rust::backend::Backend;
use coglet_surface_rust::transport::SocketConnection;
use craftmax_minecraft_body_surface::{Adapter, catalog};
use rcgen::{BasicConstraints, CertificateParams, DnType, IsCa, Issuer, KeyPair};
use rustls::pki_types::{PrivateKeyDer, PrivatePkcs8KeyDer};
use rustls::{ServerConfig, ServerConnection, Stream};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use support::{APPROVED, C, S, STATE, config, game};

const MCP_SURFACE: &str =
    "surface:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const CHILD_DIR: &str = "CRAFTMAX_COMOUNT_DIR";
const TEST: &str = "minecraft_and_mcp_surfaces_share_one_runtime";

/// What the mock MCP server saw, and whether it may answer a held call.
#[derive(Default)]
struct Mcp {
    calls: Mutex<Vec<String>>,
    release: AtomicBool,
}

/// An MCP Streamable HTTP server over TLS. Writes its CA to `ca`.
#[allow(deprecated)] // the `ring` provider, as in the adapter
fn mcp_server(ca: &Path, state: Arc<Mcp>) -> String {
    let ca_key = KeyPair::generate().unwrap();
    let mut ca_params = CertificateParams::new(Vec::<String>::new()).unwrap();
    ca_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    ca_params
        .distinguished_name
        .push(DnType::CommonName, "comounted test CA");
    std::fs::write(ca, ca_params.self_signed(&ca_key).unwrap().pem()).unwrap();
    let issuer = Issuer::new(ca_params, ca_key);
    let key = KeyPair::generate().unwrap();
    let cert = CertificateParams::new(vec!["127.0.0.1".to_owned()])
        .unwrap()
        .signed_by(&key, &issuer)
        .unwrap();
    let tls = Arc::new(
        ServerConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(
                vec![cert.der().clone()],
                PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(key.serialize_der())),
            )
            .unwrap(),
    );
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("https://{}/mcp", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for socket in listener.incoming() {
            let (tls, state) = (tls.clone(), state.clone());
            std::thread::spawn(move || {
                let mut socket = socket.unwrap();
                let mut connection = ServerConnection::new(tls).unwrap();
                answer(&state, &mut Stream::new(&mut connection, &mut socket));
                connection.send_close_notify();
                let _ = connection.complete_io(&mut socket);
            });
        }
    });
    url
}

fn answer(state: &Mcp, stream: &mut (impl Read + Write)) {
    let mut reader = BufReader::new(stream);
    let mut length = 0;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let line = line.trim().to_ascii_lowercase();
        if line.is_empty() {
            break;
        }
        if let Some(n) = line.strip_prefix("content-length: ") {
            length = n.parse().unwrap();
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    let message: Value = serde_json::from_slice(&body).unwrap();
    let result = match message["method"].as_str().unwrap() {
        "initialize" => Some(json!({})),
        "tools/list" => {
            let tools = ["echo", "peek", "drift"]
                .map(|name| json!({"name": name, "inputSchema": {"type": "object"}}));
            Some(json!({ "tools": tools }))
        }
        "tools/call" => {
            let text = message["params"]["arguments"]["text"]
                .as_str()
                .unwrap()
                .to_owned();
            state.calls.lock().unwrap().push(text.clone());
            if text == "held" {
                wait("release", || state.release.load(Ordering::SeqCst));
            }
            Some(json!({"content": [{"type": "text", "text": text}]}))
        }
        _ => None,
    };
    let (status, reply) = match result {
        Some(result) => (
            "200 OK",
            json!({"jsonrpc": "2.0", "id": message["id"], "result": result}).to_string(),
        ),
        None => ("202 Accepted", String::new()),
    };
    let stream = reader.into_inner();
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{reply}",
        reply.len()
    );
    let _ = stream.flush();
}

fn private(path: &Path, bytes: &[u8]) {
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
        .unwrap()
        .write_all(bytes)
        .unwrap();
}

/// Two accounts, and pins for `echo` and for a `drift` schema the server no
/// longer serves. `peek` has no pin.
fn mcp_config(dir: &Path, url: &str) -> McpConfig {
    let digest = schema::digest(&json!({"type": "object"}));
    let pin = |tool: &str, digest: &str| {
        json!({"server": "mock", "tool": tool, "schema_sha256": digest,
            "effect": "read", "approval": "none"})
    };
    let pins = dir.join("pins.json");
    let manifest = json!({"pins": [pin("echo", &digest), pin("drift", &"0".repeat(64))]});
    private(&pins, manifest.to_string().as_bytes());
    let account = |id: &str| {
        let file = dir.join(format!("token-{id}"));
        private(&file, format!("tok-{id}-0123456789").as_bytes());
        json!({"id": id, "label": id, "bearer_file": file})
    };
    serde_json::from_value(json!({"servers": [{"server": "mock", "pins": pins,
        "transport": {"kind": "remote_http", "url": url},
        "accounts": [account("a"), account("b")]}]}))
    .unwrap()
}

fn id(n: usize) -> String {
    format!("{n:032x}")
}

fn action(n: usize, capability: &str, args: Value) -> Value {
    json!({"coglet": C, "id": id(n), "capability": capability, "args": args,
        "deadline": 50_000_000, "correlation_id": id(n + 100)})
}

fn call(n: usize, tool: &str, account: &str, text: &str) -> Value {
    let args = json!({"server": "mock", "tool": tool, "account": account,
        "args_json": json!({"text": text}).to_string()});
    action(n, "mcp.call", args)
}

/// One runtime that knows both surfaces' catalogs and dispatches `actions`.
fn runtime(wal: &Path, actions: &[Value]) -> Arc<Mutex<RuntimeService>> {
    let mut setup: Value =
        serde_json::from_str(include_str!("../../guest-fixture/abi-setup.json")).unwrap();
    for key in ["operation", "inputs", "guest_script"] {
        setup.as_object_mut().unwrap().remove(key);
    }
    setup["contract_profile"] = json!("surface-0.2");
    setup["manifest"]["id"] = json!(C);
    setup["manifest"]["subscriptions"] = json!([
        "mc.body_appeared",
        "mc.state",
        "mc.result",
        "action.outcome"
    ]);
    setup["initial_actions"] = json!(actions);
    setup["initial_effect_ids"]["actions"] =
        json!(actions.iter().map(|a| a["id"].clone()).collect::<Vec<_>>());
    let both = TrustedExtensionCatalog::compose(vec![
        catalog().unwrap(),
        coglet_mcp_surface::catalog().unwrap(),
    ])
    .unwrap();
    Arc::new(Mutex::new(
        RuntimeService::open_with_catalog(wal, &setup, 128, both).unwrap(),
    ))
}

fn listen(
    socket: &Path,
    uid: u32,
    surface: &str,
    service: Arc<Mutex<RuntimeService>>,
) -> std::thread::JoinHandle<Result<(), String>> {
    let binding = SurfaceBinding::new(surface.into(), vec![C.into()]).unwrap();
    let listener = SurfaceListener::bind(socket, uid, binding)
        .unwrap()
        .with_service(service)
        .unwrap();
    std::thread::spawn(move || listener.serve_one())
}

fn state(dir: &Path) -> Value {
    let copy = dir.join("snapshot.wal");
    std::fs::copy(dir.join("runtime.wal"), &copy).unwrap();
    DurableStore::open(&copy).unwrap().state().unwrap().clone()
}

fn events<'a>(state: &'a Value, kind: &str) -> Vec<&'a Value> {
    state["private_events"]
        .as_object()
        .unwrap()
        .values()
        .filter(|e| e["event"]["kind"] == kind)
        .map(|e| &e["event"]["payload"])
        .collect()
}

fn wait(what: &str, mut done: impl FnMut() -> bool) {
    let end = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < end, "timed out: {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn minecraft_and_mcp_surfaces_share_one_runtime() {
    if let Some(dir) = std::env::var_os(CHILD_DIR) {
        return co_mounted(Path::new(&dir));
    }
    let dir = tempfile::tempdir().unwrap();
    let output = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", TEST, "--nocapture"])
        .env(CHILD_DIR, dir.path())
        .env("SSL_CERT_FILE", dir.path().join("ca.pem"))
        .env_remove("SSL_CERT_DIR")
        .output()
        .unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && stdout.contains("1 passed"),
        "{stdout}\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn co_mounted(dir: &Path) {
    let mcp = Arc::new(Mcp::default());
    let url = mcp_server(&dir.join("ca.pem"), mcp.clone());
    // The game completes everything but `mc.reply`, which stays in flight.
    let (server, seen) = game(dir, "mc.reply");
    let mut body = config(dir, server);
    body.min_interval_ms = 0;
    let uid = body.runtime_uid;

    let at = json!({"x": 4, "y": 78, "z": 0});
    let service = runtime(
        &dir.join("runtime.wal"),
        &[
            action(1, "mc.dig", at.clone()),
            action(2, "mc.goto", at),
            action(3, "mc.reply", json!({ "text": APPROVED })),
            call(4, "echo", "a", "held"),
            call(5, "echo", "b", "quick"),
            call(6, "peek", "b", "unpinned"),
            call(7, "drift", "b", "drifted"),
        ],
    );
    let body_runtime = listen(&body.socket, uid, S, service.clone());
    let mcp_socket = dir.join("mcp-sock/control");
    let mcp_runtime = listen(&mcp_socket, uid, MCP_SURFACE, service);
    let stop = Arc::new(AtomicBool::new(false));

    // What `coglet-mcp-surface`'s own `main` does.
    let backend = McpBackend::new(mcp_config(dir, &url), None).unwrap();
    let surface = Surface::open(
        surface_config(MCP_SURFACE, C, 100_000_000).unwrap(),
        &dir.join("mcp-state"),
        backend.clone(),
    )
    .unwrap();
    let mcp_kill = surface.kill_switch();
    wait("MCP discovery", || {
        let listed = backend
            .read("mcp.catalog", &json!({"limit": 64}), 0)
            .unwrap();
        listed.value["tools"][0]["accounts"] == json!(["a", "b"])
    });
    let flag = stop.clone();
    let mcp_adapter = std::thread::spawn(move || {
        SocketConnection::connect(&mcp_socket, uid, surface, 0)
            .and_then(|mut link| link.serve(|| flag.load(Ordering::SeqCst)))
    });

    let socket = body.socket.clone();
    let adapter = Adapter::open(body).unwrap();
    let body_kill = adapter.kill_switch();
    let flag = stop.clone();
    let body_adapter = std::thread::spawn(move || adapter.run(&socket, &flag));

    for method in ["mc.dig", "mc.goto", "mc.reply"] {
        match seen.recv_timeout(Duration::from_secs(20)) {
            Ok(sent) => assert_eq!(sent, method),
            Err(e) => {
                stop.store(true, Ordering::SeqCst);
                let state = state(dir);
                panic!(
                    "{method}: {e}; body {:?}; {:#}",
                    body_adapter.join(),
                    state["dispatches"]
                );
            }
        }
    }
    let finished = |state: &Value, n| state["dispatches"][id(n)]["outcome"].is_object();
    let refused = |state: &Value, n| state["dispatches"][id(n)]["accept"]["accepted"] == false;
    wait("body and MCP results while other work is in flight", || {
        let state = state(dir);
        finished(&state, 1)
            && finished(&state, 2)
            && finished(&state, 5)
            && refused(&state, 6)
            && refused(&state, 7)
            && mcp.calls.lock().unwrap().len() == 2
            && !events(&state, "mc.state").is_empty()
    });
    let before = state(dir);
    assert!(!events(&before, "mc.body_appeared").is_empty());
    assert_eq!(events(&before, "mc.state")[0]["data"], STATE);
    for n in [1, 2, 5] {
        let dispatch = &before["dispatches"][id(n)];
        assert_eq!(dispatch["accept"]["accepted"], true, "{n}: {dispatch:#}");
        assert_eq!(
            dispatch["outcome"]["status"], "succeeded",
            "{n}: {dispatch:#}"
        );
    }
    let result = &before["dispatches"][id(5)]["outcome"]["result"];
    assert!(result["result_json"].as_str().unwrap().contains("quick"));
    for n in [6, 7] {
        let code = &before["dispatches"][id(n)]["accept"]["error"]["code"];
        assert_eq!(code, "permission_denied", "{n}");
    }
    assert!(!finished(&before, 3) && !finished(&before, 4));

    // The off-switch stops the body and leaves the MCP call running.
    assert!(body_kill.trigger("test"));
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(5)).unwrap(),
        "mc.stop"
    );
    wait("cancelled body action", || {
        state(dir)["dispatches"][id(3)]["outcome"]["status"] == "cancelled"
    });
    assert!(!finished(&state(dir), 4));
    assert!(!mcp_kill.is_latched());
    mcp.release.store(true, Ordering::SeqCst);
    wait("MCP result after the body kill", || {
        state(dir)["dispatches"][id(4)]["outcome"]["status"] == "succeeded"
    });
    // Only the pinned calls reached the server.
    let mut calls = mcp.calls.lock().unwrap().clone();
    calls.sort();
    assert_eq!(calls, ["held", "quick"]);

    stop.store(true, Ordering::SeqCst);
    body_adapter.join().unwrap().unwrap();
    mcp_adapter.join().unwrap().unwrap();
    backend.close();
    body_runtime.join().unwrap().unwrap();
    mcp_runtime.join().unwrap().unwrap();
    // Disconnect reaches the game as one more stop, then the link closes.
    let mut rest = Vec::new();
    while rest.last().is_none_or(|m| m != "closed") {
        rest.push(seen.recv_timeout(Duration::from_secs(5)).unwrap());
    }
    assert!(
        rest.iter().all(|m| m == "mc.stop" || m == "closed"),
        "{rest:?}"
    );
}
