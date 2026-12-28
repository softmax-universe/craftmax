//! Wire/fixture evidence only: no physical Minecraft qualification.
#![cfg(any(target_os = "linux", target_os = "macos"))]
mod support;

use craftmax_minecraft_body_surface::{Adapter, peer};
use serde_json::json;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use support::{C, config, game};

#[test]
fn explicit_stop_reaches_game_during_ordinary_action_spacing() {
    let dir = tempfile::tempdir().unwrap();
    // Authenticated Unix game peer holds goto until shutdown, but answers stop.
    let (server, seen) = game(dir.path(), "mc.goto");
    let mut config = config(dir.path(), server);
    config.min_interval_ms = 60_000;
    let listener = peer::listen(&config.socket).unwrap();
    let socket = config.socket.clone();
    let adapter = Adapter::open(config).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::spawn(move || adapter.run(&socket, &flag));
    let result = (|| -> Result<(), String> {
        let mut peer = peer::Peer::accept(&listener)?;
        peer.event("mc.body_appeared", |_| true)?;
        let goto = "1".repeat(32);
        let halt = "2".repeat(32);
        let next = "3".repeat(32);
        let target = json!({"x":4,"y":78,"z":0});
        peer.act(C, &goto, "mc.goto", &target)?;
        assert_eq!(
            seen.recv_timeout(Duration::from_secs(5)).unwrap(),
            "mc.goto"
        );
        // No sleep or cancellation: this is an explicit runtime action.
        peer.act(C, &halt, "mc.stop", &json!({}))?;
        let receipt = peer.event("mc.result", |p| p["id"] == halt)?;
        assert_eq!(receipt["op"], "mc.stop");
        assert_eq!(receipt["status"], "done");
        assert_eq!(receipt["code"], "stopped");
        assert_eq!(
            seen.recv_timeout(Duration::from_secs(5)).unwrap(),
            "mc.stop"
        );
        let outcome = peer.event("action.outcome", |p| p["id"] == halt)?;
        assert_eq!(outcome["status"], "succeeded");

        peer.act(C, &next, "mc.goto", &target)?;
        loop {
            let frame = peer.receive_frame()?;
            if frame["type"] == "accept" && frame["body"]["id"] == next {
                assert_eq!(frame["body"]["accepted"], false);
                assert!(
                    frame["body"]["error"].to_string().contains("paced"),
                    "{frame}"
                );
                break;
            }
        }
        // Replay the accepted stop ID: the SDK ledger must not send it twice.
        peer.act(C, &halt, "mc.stop", &json!({}))?;
        assert!(seen.recv_timeout(Duration::from_millis(200)).is_err());
        Ok(())
    })();
    stop.store(true, Ordering::SeqCst);
    thread.join().unwrap().unwrap();
    result.unwrap();
}
