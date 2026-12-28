//! Mutation admission after the runtime's own `mc.stop`, against a scripted
//! game. Wire/fixture evidence only: no physical Minecraft qualification.
#![cfg(any(target_os = "linux", target_os = "macos"))]
#[allow(dead_code)] // this binary scripts its own game
mod support;

use craftmax_minecraft_body_surface::{Adapter, Server, peer};
use serde_json::{Value, json};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::net::UnixListener;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::time::Duration;
use support::{BODY, C, config};
use tungstenite::Message;

/// The game answers only when the test says so.
fn game(dir: &Path) -> (Server, Receiver<Value>, Sender<Value>) {
    let parent = dir.join("game");
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&parent)
        .unwrap();
    let path = parent.join("s");
    let listener = UnixListener::bind(&path).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    let (requests, seen) = channel();
    let (answer, answers) = channel::<Value>();
    std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        let control = stream.try_clone().unwrap();
        let mut ws = tungstenite::accept(stream).unwrap();
        let Ok(Message::Text(text)) = ws.read() else {
            return;
        };
        let hello: Value = serde_json::from_str(&text).unwrap();
        let reply = json!({"jsonrpc":"2.0","id":hello["id"],"result":{"version":"0.1",
            "server":"fake","limits":{}}});
        ws.send(Message::text(reply.to_string())).unwrap();
        let appeared = json!({"jsonrpc":"2.0","method":"body.appeared","params":{
            "seq":1,"at":1,"body":BODY,"data":{
            "owner":{"player":"p_1","data_class":"adult","online":true},
            "capabilities":{"ops":["mc.dig","mc.stop"]}}}});
        ws.send(Message::text(appeared.to_string())).unwrap();
        control
            .set_read_timeout(Some(Duration::from_millis(10)))
            .unwrap();
        loop {
            match answers.try_recv() {
                Ok(answer) => ws.send(Message::text(answer.to_string())).unwrap(),
                Err(TryRecvError::Disconnected) => break,
                Err(TryRecvError::Empty) => {}
            }
            match ws.read() {
                Ok(Message::Text(text)) => {
                    let _ = requests.send(serde_json::from_str(&text).unwrap());
                }
                Ok(_) => {}
                Err(tungstenite::Error::Io(e))
                    if matches!(
                        e.kind(),
                        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                    ) => {}
                Err(_) => break,
            }
        }
    });
    let server = Server {
        url: format!("ws+unix://{}", path.display()),
        token: None,
        peer_uid: None,
        peer_pid: Some(std::process::id()),
    };
    (server, seen, answer)
}

struct Link {
    peer: peer::Peer,
    seen: Receiver<Value>,
    answer: Sender<Value>,
    actions: u32,
}

/// An action the game holds: the runtime's id and the game's request id.
struct Sent {
    id: String,
    wire: Value,
}

impl Link {
    /// Send after ordinary spacing; returns the id and the admission answer.
    fn act(&mut self, op: &str) -> (String, Value) {
        std::thread::sleep(Duration::from_millis(150));
        self.actions += 1;
        let id = format!("{:032x}", self.actions);
        let args = match op {
            "mc.dig" => json!({"x":4,"y":78,"z":0}),
            _ => json!({}),
        };
        self.peer.act(C, &id, op, &args).unwrap();
        loop {
            let frame = self.peer.receive_frame().unwrap();
            if frame["type"] == "accept" && frame["body"]["id"] == id.as_str() {
                return (id, frame["body"].clone());
            }
        }
    }

    fn admitted(&mut self, op: &str) -> Sent {
        let (id, accept) = self.act(op);
        assert_eq!(accept["accepted"], true, "{op}: {accept}");
        let request = self.seen.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(request["method"], op);
        Sent {
            id,
            wire: request["id"].clone(),
        }
    }

    fn refused_dig(&mut self, why: &str) {
        let (_, accept) = self.act("mc.dig");
        assert_eq!(accept["accepted"], false, "{accept}");
        assert!(accept["error"].to_string().contains(why), "{accept}");
    }

    /// Answer a held action; returns its `mc.result` and outcome status.
    fn answer(&mut self, sent: &Sent, mut reply: Value) -> (Value, Value) {
        reply["jsonrpc"] = json!("2.0");
        reply["id"] = sent.wire.clone();
        self.answer.send(reply).unwrap();
        let id = sent.id.as_str();
        let result = self.peer.event("mc.result", |p| p["id"] == id).unwrap();
        let outcome = self
            .peer
            .event("action.outcome", |p| p["id"] == id)
            .unwrap();
        (result, outcome["status"].clone())
    }
}

fn receipt(status: &str) -> Value {
    json!({"result":{"status":status,"code":"","note":"","evidence":{}}})
}

fn scenario(test: impl FnOnce(&mut Link)) {
    let dir = tempfile::tempdir().unwrap();
    let (server, seen, answer) = game(dir.path());
    let config = config(dir.path(), server);
    let listener = peer::listen(&config.socket).unwrap();
    let socket = config.socket.clone();
    let adapter = Adapter::open(config).unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::spawn(move || adapter.run(&socket, &flag));
    let mut peer = peer::Peer::accept(&listener).unwrap();
    peer.event("mc.body_appeared", |_| true).unwrap();
    let mut link = Link {
        peer,
        seen,
        answer,
        actions: 0,
    };
    test(&mut link);
    // Held open until here: the adapter's final safety stop needs no answer.
    stop.store(true, Ordering::SeqCst);
    thread.join().unwrap().unwrap();
}

// behavior: safety.body-explicit-stop-admission
#[test]
fn confirmed_stop_admits_new_work_before_the_old_receipt() {
    scenario(|link| {
        let old = link.admitted("mc.dig");
        link.refused_dig("paced");
        let halt = link.admitted("mc.stop");
        assert_eq!(link.answer(&halt, receipt("done")).1, "succeeded");
        let new = link.admitted("mc.dig");
        // The late receipt is reported as sent and releases nothing newer.
        let (result, outcome) = link.answer(&old, receipt("cancelled"));
        assert_eq!(result["status"], "cancelled");
        assert_eq!(outcome, "cancelled");
        link.refused_dig("paced");
        link.answer(&new, receipt("done"));
        link.admitted("mc.dig");
    });
}

#[test]
fn unconfirmed_stop_releases_nothing() {
    let answers = [
        receipt("rejected"),
        receipt("failed"),
        json!({"result":{"status":"rejected","code":"killed"}}),
        json!({"result":{}}),
        json!({"result":"done"}),
        json!({"error":{"code":-32603,"message":"no"}}),
    ];
    scenario(|link| {
        let old = link.admitted("mc.dig");
        for answer in answers {
            let halt = link.admitted("mc.stop");
            assert_ne!(link.answer(&halt, answer).1, "succeeded");
            link.refused_dig("paced");
        }
        link.answer(&old, receipt("done"));
        link.admitted("mc.dig");
    });
}

#[test]
fn older_stop_answer_keeps_newer_work_pending() {
    scenario(|link| {
        let old = link.admitted("mc.dig");
        let halt = link.admitted("mc.stop");
        link.answer(&old, receipt("done"));
        let new = link.admitted("mc.dig");
        link.answer(&halt, receipt("done"));
        link.refused_dig("paced");
        link.answer(&new, receipt("done"));
        link.admitted("mc.dig");
    });
}

// behavior: safety.body-explicit-stop-late-receipt
#[test]
fn stopped_actions_late_failure_does_not_add_a_surprise() {
    scenario(|link| {
        for _ in 0..2 {
            let dig = link.admitted("mc.dig");
            link.answer(&dig, receipt("failed"));
        }
        let old = link.admitted("mc.dig");
        let halt = link.admitted("mc.stop");
        link.answer(&halt, receipt("done"));
        let (result, outcome) = link.answer(&old, receipt("failed"));
        assert_eq!(result["status"], "failed");
        assert_eq!(outcome, "failed");
        // Two prior surprises survive; the stopped action's late failure is
        // reported but must not become a third surprise and block this dig.
        let new = link.admitted("mc.dig");
        link.answer(&new, receipt("failed"));
        link.refused_dig("stall_detected");
    });
}

#[test]
fn confirmed_stop_keeps_the_surprise_count() {
    scenario(|link| {
        for _ in 0..3 {
            let dig = link.admitted("mc.dig");
            link.answer(&dig, receipt("failed"));
        }
        let halt = link.admitted("mc.stop");
        link.answer(&halt, receipt("done"));
        link.refused_dig("stall_detected");
    });
}
