//! The adapter against the real `coglet-runtime` `SurfaceListener` at 0.2.
#![cfg(any(target_os = "linux", target_os = "macos"))]
mod support;

use coglet_runtime::socket::SurfaceListener;
use coglet_runtime::{ContractProfile, DurableStore, RuntimeService, SurfaceBinding};
use craftmax_minecraft_body_surface::{Adapter, CATALOG, PIN, catalog, peer, reset};
use serde_json::{Value, json};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use support::{APPROVED, C, S, STATE, config, game};

const ACTION: &str = "4444444444444444444444444444444a";

/// A durable runtime that dispatches one action once the adapter is granted.
fn runtime(wal: &Path, op: &str, args: Value) -> Arc<Mutex<RuntimeService>> {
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
    setup["initial_actions"] = json!([{"coglet":C,"id":ACTION,"capability":op,"args":args,
        "deadline":50_000_000,"correlation_id":"5".repeat(32)}]);
    setup["initial_effect_ids"]["actions"] = json!([ACTION]);
    Arc::new(Mutex::new(
        RuntimeService::open_with_catalog(wal, &setup, 128, catalog().unwrap()).unwrap(),
    ))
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
fn catalog_is_pinned_and_covers_every_game_operation() {
    catalog().unwrap();
    let mut altered = CATALOG.to_vec();
    altered.push(b' ');
    assert!(
        coglet_runtime::TrustedExtensionCatalog::from_pinned_bytes_with_profile(
            &altered,
            PIN.trim(),
            ContractProfile::Surface02
        )
        .is_err()
    );
    let ops = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../spec/v0.1/ops");
    let catalog = catalog().unwrap();
    for entry in std::fs::read_dir(ops).unwrap() {
        let file = entry.unwrap().file_name().into_string().unwrap();
        let name = file.strip_suffix(".json").unwrap();
        if name.starts_with("mc.") {
            assert_eq!(catalog.extension_direction(name), Some("action"), "{name}");
        }
    }
}

#[test]
fn runtime_exchanges_actions_events_and_exact_decimals() {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    let service = runtime(
        &dir.path().join("runtime.wal"),
        "mc.dig",
        json!({"x":4,"y":78,"z":0}),
    );
    let binding = SurfaceBinding::new(S.into(), vec![C.into()]).unwrap();
    let listener = SurfaceListener::bind(&config.socket, config.runtime_uid, binding)
        .unwrap()
        .with_service(service)
        .unwrap();
    let runtime = std::thread::spawn(move || listener.serve_one());
    let socket = config.socket.clone();
    let adapter = Adapter::open(config).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let adapter = std::thread::spawn(move || adapter.run(&socket, &flag));
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(20)).unwrap(),
        "mc.dig"
    );
    wait("durable outcome and state", || {
        let state = state(dir.path());
        state["dispatches"][ACTION]["outcome"]["status"] == "succeeded"
            && !events(&state, "mc.state").is_empty()
    });
    let state = state(dir.path());
    assert_eq!(events(&state, "mc.state")[0]["data"], STATE);
    assert!(!events(&state, "mc.body_appeared").is_empty());
    assert_eq!(events(&state, "mc.result")[0]["status"], "done");
    stop.store(true, Ordering::SeqCst);
    adapter.join().unwrap().unwrap();
    let _ = runtime.join().unwrap();
    // Disconnect reaches the game as a physical stop.
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(5)).unwrap(),
        "mc.stop"
    );
}

#[test]
fn kill_latches_stops_the_body_and_cancels_in_flight_work() {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), "mc.goto");
    let config = config(dir.path(), server);
    let service = runtime(
        &dir.path().join("runtime.wal"),
        "mc.goto",
        json!({"x":4,"y":78,"z":0}),
    );
    let binding = SurfaceBinding::new(S.into(), vec![C.into()]).unwrap();
    let listener = SurfaceListener::bind(&config.socket, config.runtime_uid, binding)
        .unwrap()
        .with_service(service)
        .unwrap();
    let runtime = std::thread::spawn(move || listener.serve_one());
    let socket = config.socket.clone();
    let adapter = Adapter::open(config.clone()).unwrap();
    let kill = adapter.kill_switch();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let adapter = std::thread::spawn(move || adapter.run(&socket, &flag));
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(20)).unwrap(),
        "mc.goto"
    );
    assert!(kill.trigger("test"));
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(5)).unwrap(),
        "mc.stop"
    );
    wait("cancelled outcome", || {
        state(dir.path())["dispatches"][ACTION]["outcome"]["status"] == "cancelled"
    });
    stop.store(true, Ordering::SeqCst);
    adapter.join().unwrap().unwrap();
    let _ = runtime.join().unwrap();
    assert!(
        Adapter::open(config.clone())
            .unwrap()
            .kill_switch()
            .is_latched()
    );
    reset(&config).unwrap();
    assert!(!Adapter::open(config).unwrap().kill_switch().is_latched());
}

#[test]
fn wrong_runtime_pid_is_refused_before_hello() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let mut config = config(dir.path(), server);
    config.runtime_pid = Some(std::process::id() + 1);
    let listener = peer::listen(&config.socket).unwrap();
    let socket = config.socket.clone();
    let error = Adapter::open(config)
        .unwrap()
        .run(&socket, &AtomicBool::new(false))
        .unwrap_err();
    assert!(error.contains("runtime PID mismatch"), "{error}");
    let mut received = Vec::new();
    std::io::Read::read_to_end(&mut listener.accept().unwrap().0, &mut received).unwrap();
    assert!(received.is_empty());
}

#[test]
fn text_authority_admits_only_reviewed_lines() {
    for (text, allowed) in [(APPROVED, true), ("meet me at www.example.com", false)] {
        let dir = tempfile::tempdir().unwrap();
        let (server, seen) = game(dir.path(), "");
        let actions = [("mc.reply".to_owned(), json!({ "text": text }))];
        let result = peer::drive(config(dir.path(), server), &actions);
        let sent: Vec<String> = seen.try_iter().collect();
        assert_eq!(sent.contains(&"mc.reply".to_owned()), allowed, "{sent:?}");
        match result {
            Ok(outcomes) => {
                assert!(allowed);
                assert_eq!(outcomes[0]["outcome"]["status"], "succeeded");
            }
            Err(error) => {
                assert!(!allowed, "{error}");
                assert!(error.contains("text_suppressed"), "{error}");
            }
        }
    }
}
