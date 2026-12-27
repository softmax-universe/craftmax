//! The adapter against the real `coglet-runtime` `SurfaceListener` at 0.2.
#![cfg(any(target_os = "linux", target_os = "macos"))]
mod support;

use coglet_runtime::socket::SurfaceListener;
use coglet_runtime::{ContractProfile, DurableStore, RuntimeService, SurfaceBinding};
use coglet_surface_rust::KillSwitch;
use craftmax_minecraft_body_surface::{
    Adapter, CATALOG, Config, PIN, catalog, peer, provision, reset,
};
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

// behavior: safety.body-kill-latch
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
fn an_empty_latch_file_from_the_service_wrapper_latches_the_adapter() {
    use std::os::unix::fs::OpenOptionsExt;
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    assert!(
        !Adapter::open(config.clone())
            .unwrap()
            .kill_switch()
            .is_latched()
    );
    // What `latch_kill` in ops/image/service.py leaves behind.
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(config.state.join("kill.latch"))
        .unwrap();
    assert!(Adapter::open(config).unwrap().kill_switch().is_latched());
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

// behavior: safety.body-reply-lines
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

/// Run the adapter against the real runtime with one `mc.goto` in flight.
fn goto_under_fault(
    mode: &'static str,
    after: impl FnOnce(&KillSwitch),
) -> (tempfile::TempDir, Config, Vec<String>, Result<(), String>) {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), mode);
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
    let adapter = std::thread::spawn(move || adapter.run(&socket, &AtomicBool::new(false)));
    let mut methods = vec![seen.recv_timeout(Duration::from_secs(20)).unwrap()];
    after(&kill);
    while methods.last().is_none_or(|m| m != "closed") {
        methods.push(seen.recv_timeout(Duration::from_secs(10)).unwrap());
    }
    let result = adapter.join().unwrap();
    let _ = runtime.join().unwrap();
    (dir, config, methods, result)
}

// behavior: safety.body-stop-confirmed
#[test]
fn unconfirmed_stop_drops_the_game_link() {
    for mode in ["stop-refused", "stop-silent"] {
        let (_dir, config, methods, result) = goto_under_fault(mode, |kill| {
            kill.trigger("test");
        });
        assert_eq!(methods, ["mc.goto", "mc.stop", "closed"], "{mode}");
        assert_eq!(result.unwrap_err(), "game connection lost", "{mode}");
        assert!(Adapter::open(config).unwrap().kill_switch().is_latched());
    }
}

#[test]
fn game_loss_and_sequence_gaps_fail_admitted_work() {
    for mode in ["close", "gap"] {
        let (dir, _config, _methods, result) = goto_under_fault(mode, |_| {});
        assert_eq!(result.unwrap_err(), "game connection lost", "{mode}");
        let outcome = state(dir.path())["dispatches"][ACTION]["outcome"]["status"].clone();
        assert_eq!(outcome, "failed", "{mode}");
    }
}

// behavior: safety.body-stop-confirmed
#[test]
fn a_kill_reported_by_the_game_keeps_the_adapter_connected() {
    let dir = tempfile::tempdir().unwrap();
    let wal = dir.path().join("runtime.wal");
    // The kill, then a latched restart while the game still has the body killed.
    for (run, mode, sent) in [
        ("first", "killed", &["mc.goto", "mc.stop"][..]),
        ("restart", "killed-body", &["mc.stop"][..]),
    ] {
        // The same game address: the ledger is bound to it.
        let _ = std::fs::remove_dir_all(dir.path().join("game"));
        let _ = std::fs::remove_dir_all(dir.path().join("sock"));
        let (server, seen) = game(dir.path(), mode);
        let config = config(dir.path(), server);
        let service = runtime(&wal, "mc.goto", json!({"x":4,"y":78,"z":0}));
        let binding = SurfaceBinding::new(S.into(), vec![C.into()]).unwrap();
        let listener = SurfaceListener::bind(&config.socket, config.runtime_uid, binding)
            .unwrap()
            .with_service(service)
            .unwrap();
        let runtime = std::thread::spawn(move || listener.serve_one());
        let socket = config.socket.clone();
        let adapter = Adapter::open(config.clone()).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let adapter = std::thread::spawn(move || adapter.run(&socket, &flag));
        for method in sent {
            assert_eq!(seen.recv_timeout(Duration::from_secs(20)).unwrap(), *method);
        }
        wait("the runtime sees the kill", || {
            state(dir.path())["dispatches"][ACTION]["outcome"]["status"] == "cancelled"
        });
        // Longer than the stop confirmation bound: the link stays open.
        assert!(seen.recv_timeout(Duration::from_secs(3)).is_err(), "{run}");
        assert!(!adapter.is_finished(), "{run}");
        stop.store(true, Ordering::SeqCst);
        adapter.join().unwrap().unwrap();
        let _ = runtime.join().unwrap();
        assert!(config.state.join("kill.latch").is_file());
    }
}

#[test]
fn an_interrupted_binding_write_does_not_block_later_starts() {
    use std::os::unix::fs::DirBuilderExt;
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&config.state)
        .unwrap();
    std::fs::write(config.state.join("binding.sha256.tmp"), "").unwrap();
    Adapter::open(config.clone()).unwrap();
    Adapter::open(config).unwrap();
}

#[test]
fn version_1_state_is_refused() {
    use std::os::unix::fs::DirBuilderExt;
    for name in ["killed", "receipts.sqlite"] {
        let dir = tempfile::tempdir().unwrap();
        let (server, _seen) = game(dir.path(), "");
        let config = config(dir.path(), server);
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&config.state)
            .unwrap();
        std::fs::write(config.state.join(name), "").unwrap();
        let refused = "version 1 state is not migrated: use a new state directory";
        assert_eq!(provision(&config).unwrap_err(), refused);
        assert_eq!(Adapter::open(config.clone()).err().unwrap(), refused);
        assert!(!config.state.join("binding.sha256").exists());
    }
}

#[test]
fn a_rejected_first_configuration_can_be_corrected() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    let mut bad = config.clone();
    bad.operations = vec!["mc.unknown".into()];
    assert!(provision(&bad).is_err());
    provision(&config).unwrap();
}

/// An empty ledger would let a retried action run again.
#[test]
fn a_lost_ledger_fails_closed() {
    // Alone, and with the SDK's identity file, which its own guard needs.
    for lost in [&["ledger.log"][..], &["ledger.log", "identity"]] {
        let dir = tempfile::tempdir().unwrap();
        let (server, _seen) = game(dir.path(), "");
        let config = config(dir.path(), server);
        provision(&config).unwrap();
        for name in lost {
            std::fs::remove_file(config.state.join(name)).unwrap();
        }
        let refused = Adapter::open(config.clone()).err().unwrap();
        assert!(refused.contains("ledger lost"), "{refused}");
        assert!(provision(&config).is_err());
        assert!(!config.state.join("ledger.log").exists());
    }
}

#[test]
fn a_provision_interrupted_before_the_pin_can_be_finished() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    provision(&config).unwrap();
    let pin = config.state.join("binding.sha256");
    std::fs::rename(&pin, config.state.join("binding.sha256.tmp")).unwrap();
    provision(&config).unwrap();
    assert!(pin.is_file());
}

#[test]
fn oversized_receipts_fail_with_a_marker() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "large");
    let config = config(dir.path(), server);
    let actions = [("mc.dig".to_owned(), json!({"x":4,"y":78,"z":0}))];
    let outcomes = peer::drive(config, &actions).unwrap();
    assert_eq!(outcomes[0]["result"]["code"], "receipt_too_large");
    assert_eq!(outcomes[0]["outcome"]["status"], "failed");
}

#[test]
fn an_adapter_without_extensions_gets_a_plain_hello() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "legacy");
    let actions = [("mc.dig".to_owned(), json!({"x":4,"y":78,"z":0}))];
    let outcomes = peer::drive(config(dir.path(), server), &actions).unwrap();
    assert_eq!(outcomes[0]["outcome"]["status"], "succeeded");
}

#[test]
fn a_receipt_near_the_frame_limit_reaches_the_runtime() {
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "near-limit");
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
    wait("durable large result", || {
        dir.path().join("runtime.wal").exists() && {
            let state = state(dir.path());
            state["dispatches"][ACTION]["outcome"]["status"] == "succeeded"
                && events(&state, "mc.result")
                    .iter()
                    .any(|r| r["data"].as_str().is_some_and(|d| d.len() > 260_000))
        }
    });
    stop.store(true, Ordering::SeqCst);
    adapter.join().unwrap().unwrap();
    let _ = runtime.join().unwrap();
}

#[test]
fn a_fourth_identical_failing_mutation_is_not_sent() {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), "surprise");
    let mut config = config(dir.path(), server);
    config.min_interval_ms = 0;
    let dig = ("mc.dig".to_owned(), json!({"x":4,"y":78,"z":0}));
    let error = peer::drive(config, &vec![dig; 4]).unwrap_err();
    assert!(error.contains("stall_detected"), "{error}");
    assert_eq!(seen.try_iter().filter(|m| m == "mc.dig").count(), 3);
}

#[test]
fn actions_closer_than_the_interval_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), "paced");
    let mut config = config(dir.path(), server);
    config.min_interval_ms = 20_000;
    let dig = ("mc.dig".to_owned(), json!({"x":4,"y":78,"z":0}));
    let error = peer::drive(config, &vec![dig; 2]).unwrap_err();
    assert!(error.contains("paced"), "{error}");
    assert_eq!(seen.try_iter().filter(|m| m == "mc.dig").count(), 1);
}

#[test]
fn a_stalled_control_loop_drops_the_game_link() {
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
    let result = adapter.run_reporting(&socket, &AtomicBool::new(false), |ready| {
        if ready {
            std::thread::sleep(Duration::from_secs(1));
        }
    });
    let _ = runtime.join().unwrap();
    assert_eq!(result.unwrap_err(), "game connection lost");
    while seen.recv_timeout(Duration::from_secs(5)).unwrap() != "closed" {}
}
