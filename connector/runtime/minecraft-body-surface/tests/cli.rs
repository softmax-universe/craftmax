//! The shipped binary: `serve` against `peer`, then SIGUSR1 and SIGTERM.
#![cfg(any(target_os = "linux", target_os = "macos"))]
mod support;

use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::process::{Command, Stdio};
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};
use support::{config, game};

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-minecraft-body-surface");
const PEER: &str = env!("CARGO_BIN_EXE_craftmax-surface-peer");

#[test]
fn operator_signal_latches_and_deployment_stop_exits_cleanly() {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    let mut peer = Command::new(PEER)
        .arg(&config.socket)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let end = Instant::now() + Duration::from_secs(10);
    while !config.socket.exists() {
        assert!(Instant::now() < end);
        std::thread::sleep(Duration::from_millis(10));
    }
    let (lines, messages) = channel();
    let stdout = BufReader::new(peer.stdout.take().unwrap());
    std::thread::spawn(move || {
        for line in stdout.lines().map_while(Result::ok) {
            let _ = lines.send(serde_json::from_str::<Value>(&line).unwrap());
        }
    });
    let wait = |kind: &str| loop {
        let message = messages.recv_timeout(Duration::from_secs(10)).unwrap();
        if message["type"] == kind {
            break message["body"].clone();
        }
    };

    let mut runtime = config.clone();
    // The supervisor pins the peer process.
    runtime.runtime_pid = Some(peer.id());
    let path = dir.path().join("config.json");
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)
        .unwrap()
        .write_all(serde_json::to_string(&runtime).unwrap().as_bytes())
        .unwrap();
    let mut adapter = Command::new(BIN).arg("serve").arg(&path).spawn().unwrap();

    let hello = wait("hello");
    let mut stdin = peer.stdin.take().unwrap();
    writeln!(
        stdin,
        "{}",
        json!({"type":"hello_reply","body":{"selection":{"version":"0.2"},
            "correlation_id":hello["correlation_id"]}})
    )
    .unwrap();
    wait("grants");
    // SAFETY: signalling our own unreaped child.
    unsafe { libc::kill(adapter.id() as libc::pid_t, libc::SIGUSR1) };
    assert_eq!(wait("kill")["reason"], "local operator off-switch");
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(5)).unwrap(),
        "mc.stop"
    );
    assert_eq!(wait("health")["state"], "stopped");
    // SAFETY: as above.
    unsafe { libc::kill(adapter.id() as libc::pid_t, libc::SIGTERM) };
    assert!(adapter.wait().unwrap().success());
    assert!(config.state.join("kill.latch").is_file());
    drop(stdin);
    let _ = peer.kill();
    let _ = peer.wait();
}
