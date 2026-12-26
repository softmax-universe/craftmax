//! A minimal Surface 0.2 runtime peer for acceptance drivers and image tests.
//! It is not a runtime: it grants nothing and keeps no durable state.

use crate::{Adapter, Config};
use coglet_surface_rust::codec::to_profile;
use coglet_surface_rust::transport::{read_frame, write_frame};
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

fn send(stream: &Mutex<UnixStream>, kind: &str, body: Value) -> Result<(), String> {
    let value = to_profile(&json!({"type": kind, "body": body}))?;
    let raw = coglet_types::encode_profile(&value)?;
    let mut stream = stream.lock().map_err(|_| "peer poisoned")?;
    write_frame(&mut *stream, &raw).map_err(|e| e.to_string())
}

fn receive(stream: &mut UnixStream) -> Result<Value, String> {
    let raw = read_frame(stream)
        .map_err(|e| e.to_string())?
        .ok_or("adapter EOF")?;
    coglet_types::decode_profile(&raw)?
        .deserialized()
        .map_err(|e| e.to_string())
}

/// Listen on a private socket and accept one adapter.
pub fn listen(path: &Path) -> Result<UnixListener, String> {
    let parent = path.parent().ok_or("socket has no parent")?;
    match std::fs::DirBuilder::new().mode(0o700).create(parent) {
        Ok(()) => (),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
        Err(e) => return Err(e.to_string()),
    }
    let listener = UnixListener::bind(path).map_err(|e| e.to_string())?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
        .map_err(|e| e.to_string())?;
    Ok(listener)
}

/// The runtime end of one negotiated link. Health is sent from its own thread.
pub struct Peer {
    reader: UnixStream,
    writer: Arc<Mutex<UnixStream>>,
    pub epoch: u64,
    pub clock: u64,
    at: Instant,
}

impl Peer {
    pub fn accept(listener: &UnixListener) -> Result<Self, String> {
        let (mut reader, _) = listener.accept().map_err(|e| e.to_string())?;
        reader
            .set_read_timeout(Some(Duration::from_secs(10)))
            .map_err(|e| e.to_string())?;
        let writer = Arc::new(Mutex::new(reader.try_clone().map_err(|e| e.to_string())?));
        let hello = receive(&mut reader)?;
        if hello["type"] != "hello" {
            return Err("expected hello".into());
        }
        let clock = hello["body"]["clock"].as_u64().unwrap_or_default();
        send(
            &writer,
            "hello_reply",
            json!({"selection": {"version": "0.2"}, "correlation_id": hello["body"]["correlation_id"]}),
        )?;
        let at = Instant::now();
        let health = writer.clone();
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let body = json!({"state": "ready", "clock": clock + at.elapsed().as_micros() as u64,
                    "pending": 0, "correlation_id": "0".repeat(32)});
                if send(&health, "health", body).is_err() {
                    break;
                }
            }
        });
        let mut peer = Self {
            reader,
            writer,
            epoch: 0,
            clock,
            at,
        };
        while peer.epoch == 0 {
            peer.receive_frame()?;
        }
        Ok(peer)
    }

    pub fn receive_frame(&mut self) -> Result<Value, String> {
        let message = receive(&mut self.reader)?;
        if message["type"] == "grants" {
            self.epoch = message["body"]["epoch"].as_u64().unwrap_or_default();
        }
        Ok(message)
    }

    /// The adapter clock, as the runtime translates it.
    pub fn now(&self) -> u64 {
        self.clock + self.at.elapsed().as_micros() as u64
    }

    pub fn act(&mut self, coglet: &str, id: &str, op: &str, args: &Value) -> Result<(), String> {
        let action = json!({"id": id, "coglet": coglet, "capability": op, "args": args,
            "deadline": self.now() + 30_000_000, "correlation_id": id});
        send(
            &self.writer,
            "act",
            json!({"grant_epoch": self.epoch, "action": action}),
        )
    }

    /// Read until an event of `kind` satisfies `done`; returns its payload.
    pub fn event(&mut self, kind: &str, done: impl Fn(&Value) -> bool) -> Result<Value, String> {
        let end = Instant::now() + Duration::from_secs(40);
        while Instant::now() < end {
            let message = self.receive_frame()?;
            let body = &message["body"];
            if message["type"] == "kill" {
                return Err(format!("surface killed: {}", body["reason"]));
            }
            if message["type"] == "accept" && body["accepted"] == false {
                return Err(format!("action refused: {}", body["error"]));
            }
            if message["type"] == "event" && body["kind"] == kind && done(&body["payload"]) {
                return Ok(body["payload"].clone());
            }
        }
        Err(format!("timed out waiting for {kind}"))
    }
}

/// `craftmax-surface-peer SOCKET`: JSON lines on stdin are sent, every received message is
/// printed. For tests written in another language.
pub fn relay(path: &Path) -> Result<(), String> {
    let listener = listen(path)?;
    let (mut reader, _) = listener.accept().map_err(|e| e.to_string())?;
    let writer = Mutex::new(reader.try_clone().map_err(|e| e.to_string())?);
    std::thread::spawn(move || {
        while let Ok(message) = receive(&mut reader) {
            println!("{message}");
        }
        std::process::exit(0);
    });
    for line in io::stdin().lock().lines() {
        let line = line.map_err(|e| e.to_string())?;
        let message: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
        let kind = message["type"].as_str().ok_or("message without type")?;
        send(&writer, kind, message["body"].clone())?;
    }
    let _ = io::stdout().flush();
    Ok(())
}

/// `drive`: run the real adapter against this peer and perform `actions` in
/// order, each after the previous outcome. Used by live-world acceptance.
pub fn drive(config: Config, actions: &[(String, Value)]) -> Result<Vec<Value>, String> {
    let listener = listen(&config.socket)?;
    let socket = config.socket.clone();
    let coglet = config.coglet.clone();
    let adapter = Adapter::open(config)?;
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let thread = std::thread::spawn(move || {
        let result = adapter.run(&socket, &flag);
        if result.is_err() {
            // Unblocks `accept` when the adapter failed before connecting.
            let _ = UnixStream::connect(&socket);
        }
        result
    });
    let outcomes = (|| {
        let mut peer = Peer::accept(&listener)?;
        peer.event("mc.body_appeared", |_| true)?;
        let mut outcomes = Vec::new();
        for (index, (op, args)) in actions.iter().enumerate() {
            // Stay clear of the adapter's action pacing.
            if index > 0 {
                std::thread::sleep(Duration::from_millis(100));
            }
            let id = format!("{:032x}", index + 1);
            peer.act(&coglet, &id, op, args)?;
            let result = peer.event(crate::RESULT_EVENT, |p| p["id"] == id.as_str())?;
            let outcome = peer.event("action.outcome", |p| p["id"] == id.as_str())?;
            outcomes.push(json!({"op": op, "outcome": outcome, "result": result}));
        }
        stop.store(true, std::sync::atomic::Ordering::SeqCst);
        Ok::<_, String>(outcomes)
    })();
    stop.store(true, std::sync::atomic::Ordering::SeqCst);
    let adapter = thread.join().map_err(|_| "adapter panicked")?;
    match (outcomes, adapter) {
        (Ok(outcomes), Ok(())) => Ok(outcomes),
        (Err(peer), Err(adapter)) => Err(format!("{adapter} (peer: {peer})")),
        (Err(error), _) | (_, Err(error)) => Err(error),
    }
}
