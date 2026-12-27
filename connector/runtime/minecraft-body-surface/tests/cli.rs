//! The shipped binary: `serve` against `peer`, then SIGUSR1 and SIGTERM.
#![cfg(any(target_os = "linux", target_os = "macos"))]
mod support;

use craftmax_minecraft_body_surface::Config;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};
use support::{config, game};

const BIN: &str = env!("CARGO_BIN_EXE_craftmax-minecraft-body-surface");
const PEER: &str = env!("CARGO_BIN_EXE_craftmax-surface-peer");

/// `serve` with a negotiated session against the test peer.
struct Session {
    _dir: tempfile::TempDir,
    config: Config,
    peer: Child,
    stdin: ChildStdin,
    messages: Receiver<Value>,
    adapter: Child,
    seen: Receiver<String>,
}

fn wait(messages: &Receiver<Value>, kind: &str) -> Value {
    loop {
        let message = messages.recv_timeout(Duration::from_secs(10)).unwrap();
        if message["type"] == kind {
            break message["body"].clone();
        }
    }
}

fn session() -> Session {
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

    let mut runtime = config.clone();
    // The supervisor pins the peer process.
    runtime.runtime_pid = Some(peer.id());
    let path = write_config(dir.path(), &runtime);
    let adapter = Command::new(BIN).arg("serve").arg(&path).spawn().unwrap();

    let hello = wait(&messages, "hello");
    let mut stdin = peer.stdin.take().unwrap();
    writeln!(
        stdin,
        "{}",
        json!({"type":"hello_reply","body":{"selection":{"version":"0.2"},
            "correlation_id":hello["correlation_id"]}})
    )
    .unwrap();
    wait(&messages, "grants");
    Session {
        _dir: dir,
        config,
        peer,
        stdin,
        messages,
        adapter,
        seen,
    }
}

#[test]
fn operator_signal_latches_and_deployment_stop_exits_cleanly() {
    let Session {
        _dir,
        config,
        mut peer,
        stdin,
        messages,
        mut adapter,
        seen,
    } = session();
    // SAFETY: signalling our own unreaped child.
    unsafe { libc::kill(adapter.id() as libc::pid_t, libc::SIGUSR1) };
    assert_eq!(
        wait(&messages, "kill")["reason"],
        "local operator off-switch"
    );
    assert_eq!(
        seen.recv_timeout(Duration::from_secs(5)).unwrap(),
        "mc.stop"
    );
    assert_eq!(wait(&messages, "health")["state"], "stopped");
    // SAFETY: as above.
    unsafe { libc::kill(adapter.id() as libc::pid_t, libc::SIGTERM) };
    assert!(adapter.wait().unwrap().success());
    assert!(config.state.join("kill.latch").is_file());
    drop(stdin);
    let _ = peer.kill();
    let _ = peer.wait();
}

#[test]
fn the_runtime_closing_a_session_is_a_clean_exit() {
    let mut session = session();
    session.peer.kill().unwrap();
    session.peer.wait().unwrap();
    assert!(session.adapter.wait().unwrap().success());
    assert!(!session.config.state.join("kill.latch").exists());
}

#[test]
fn a_kill_during_a_failing_startup_still_latches() {
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::DirBuilderExt;
    let dir = tempfile::tempdir().unwrap();
    let (server, _seen) = game(dir.path(), "");
    let config = config(dir.path(), server);
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&config.state)
        .unwrap();
    // A FIFO as the binding pin holds startup until the test lets it fail.
    let pin = config.state.join("binding.sha256");
    let name = std::ffi::CString::new(pin.as_os_str().as_bytes()).unwrap();
    // SAFETY: a valid NUL-terminated path.
    assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
    let path = write_config(dir.path(), &config);
    let mut adapter = Command::new(BIN)
        .arg("serve")
        .arg(&path)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut status = String::new();
    BufReader::new(adapter.stdout.take().unwrap())
        .read_line(&mut status)
        .unwrap();
    // SAFETY: signalling our own unreaped child.
    unsafe { libc::kill(adapter.id() as libc::pid_t, libc::SIGUSR1) };
    std::thread::sleep(Duration::from_millis(100));
    std::fs::write(&pin, "another binding").unwrap();
    assert!(!adapter.wait().unwrap().success());
    assert!(config.state.join("kill.latch").is_file());
}

fn write_config(dir: &Path, config: &Config) -> PathBuf {
    let path = dir.join("config.json");
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)
        .unwrap()
        .write_all(serde_json::to_string(config).unwrap().as_bytes())
        .unwrap();
    path
}
