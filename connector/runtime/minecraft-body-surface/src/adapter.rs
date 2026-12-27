//! The serialized control loop: SDK surface north, game thread south.

use crate::southbound::Southbound;
use crate::{Config, GameBackend, RESULT_EVENT, catalog};
use coglet_surface_rust::transport::SocketConnection;
use coglet_surface_rust::{self as sdk, Backend, KillSwitch, Surface};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const START: u64 = 1_000;
const PENDING_PIN: &str = "binding.sha256.tmp";

/// EOF, or the reset an AF_UNIX peer leaves when it closes with data unread.
/// The SDK reports both only as text.
fn runtime_closed(error: &str) -> bool {
    error == "closed: EOF"
        || [libc::ECONNRESET, libc::EPIPE]
            .iter()
            .any(|&code| error == std::io::Error::from_raw_os_error(code).to_string())
}

/// Bind supervisor policy to the ledger: a changed configuration must not
/// reassign retained receipts to another coglet, body or server.
/// The pin is published only once the ledger exists, so a published pin without
/// a ledger means the ledger was lost. Returns true while publication is due.
fn pin_binding(config: &Config) -> Result<bool, String> {
    let state = &config.state;
    // Version 1 receipts and its operator kill are not read here, so opening
    // over them would forget both.
    for name in ["killed", "receipts.sqlite"] {
        match std::fs::symlink_metadata(state.join(name)) {
            Ok(_) => {
                return Err("version 1 state is not migrated: use a new state directory".into());
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.to_string()),
        }
    }
    match std::fs::DirBuilder::new().mode(0o700).create(state) {
        Ok(()) => (),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => (),
        Err(e) => return Err(e.to_string()),
    }
    let meta = std::fs::symlink_metadata(state).map_err(|e| e.to_string())?;
    // SAFETY: geteuid has no preconditions.
    if !meta.is_dir() || meta.uid() != unsafe { libc::geteuid() } || meta.mode() & 0o777 != 0o700 {
        return Err("state must be an owned 0700 directory".into());
    }
    let binding = serde_json::json!([
        config.surface,
        config.coglet,
        config.body,
        config.server.url,
        config.operations,
        config.events
    ]);
    let pin = hex::encode(Sha256::digest(binding.to_string()));
    let path = state.join("binding.sha256");
    match std::fs::read_to_string(&path) {
        Ok(old) if old == pin && state.join("ledger.log").exists() => Ok(false),
        Ok(old) if old == pin => {
            Err("unavailable: ledger lost; reconcile and provision a new surface identity".into())
        }
        Ok(_) => Err("binding changed: reconcile and rotate the surface identity".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let partial = state.join(PENDING_PIN);
            if state.join("ledger.log").exists() {
                // Only a first open interrupted before publication may finish.
                return match std::fs::read_to_string(&partial) {
                    Ok(old) if old == pin => Ok(true),
                    _ => Err("missing binding custody".into()),
                };
            }
            let write = || -> std::io::Result<()> {
                let mut file = std::fs::OpenOptions::new()
                    .write(true)
                    .create(true)
                    .truncate(true)
                    .mode(0o600)
                    .open(&partial)?;
                file.write_all(pin.as_bytes())?;
                file.sync_all()?;
                std::fs::File::open(state)?.sync_all()
            };
            write().map(|()| true).map_err(|e| e.to_string())
        }
        Err(e) => Err(e.to_string()),
    }
}

fn open(config: &Config) -> Result<(Surface, Arc<GameBackend>), String> {
    let pending = pin_binding(config)?;
    let opened = open_pinned(config)?;
    if pending {
        // Renamed into place: an interrupted write never leaves a partial pin.
        let state = &config.state;
        std::fs::rename(state.join(PENDING_PIN), state.join("binding.sha256"))
            .and_then(|()| std::fs::File::open(state)?.sync_all())
            .map_err(|e| e.to_string())?;
    }
    Ok(opened)
}

fn open_pinned(config: &Config) -> Result<(Surface, Arc<GameBackend>), String> {
    let mut operations: Vec<String> = config
        .operations
        .iter()
        .chain(&config.events)
        .cloned()
        .collect();
    operations.push(RESULT_EVENT.into());
    operations.sort();
    operations.dedup();
    let backend = Arc::new(
        GameBackend::new(&config.body, operations.clone())
            .with_min_interval(config.min_interval_ms),
    );
    let mut surface = sdk::Config::new(&config.surface);
    surface.bound_coglets = vec![config.coglet.clone()];
    surface.versions = vec!["0.2".into()];
    surface.extension_catalog = Some(catalog()?);
    surface.runtime_uid = Some(config.runtime_uid);
    surface.runtime_pid = config.runtime_pid;
    surface.start_clock = START;
    surface.grants = vec![sdk::GrantSpec {
        coglet: config.coglet.clone(),
        operations,
        resources: Vec::new(),
        expires: START.saturating_add(config.grant_us),
    }];
    let surface = Surface::open(surface, &config.state, backend.clone())?;
    backend.set_kill_switch(surface.kill_switch());
    Ok((surface, backend))
}

/// Explicit local operator reset of the latch, while no adapter is running.
pub fn reset(config: &Config) -> Result<(), String> {
    open(config)?.0.reset_kill()
}

/// Create the ledger and binding pin without dialing anything. Refuses existing
/// custody, so it can never reassign receipts or clear a latch.
pub fn provision(config: &Config) -> Result<(), String> {
    let has = |name| config.state.join(name).exists();
    if has("binding.sha256") || has("ledger.log") && !has(PENDING_PIN) {
        return Err("state is already provisioned".into());
    }
    open(config).map(drop)
}

/// One authenticated runtime session. Never reconnects or replays.
pub struct Adapter {
    config: Config,
    surface: Surface,
    backend: Arc<GameBackend>,
}

impl Adapter {
    pub fn open(config: Config) -> Result<Self, String> {
        let (surface, backend) = open(&config)?;
        Ok(Self {
            config,
            surface,
            backend,
        })
    }

    /// Usable from any thread, independently of the control loop.
    pub fn kill_switch(&self) -> KillSwitch {
        self.surface.kill_switch()
    }

    pub fn run(self, socket: &Path, stop: &AtomicBool) -> Result<(), String> {
        self.run_reporting(socket, stop, |_| {})
    }

    /// `run`, telling `report` whenever readiness changes: negotiated, body
    /// route present, grant unexpired and not latched.
    pub fn run_reporting(
        self,
        socket: &Path,
        stop: &AtomicBool,
        mut report: impl FnMut(bool),
    ) -> Result<(), String> {
        // Dial the game first: the runtime link allows only 3 s of silence.
        let game = Southbound::connect(&self.config.server, self.backend.clone())?;
        if self.surface.kill_switch().is_latched() {
            // A latched restart had no game link to stop through at open.
            self.backend.stop_all();
        }
        let started = Instant::now();
        let now = || START + started.elapsed().as_micros() as u64;
        let expires = START.saturating_add(self.config.grant_us);
        self.backend
            .grant_until(started + Duration::from_micros(self.config.grant_us));
        let kill = self.surface.kill_switch();
        let mut ready = false;
        let mut link =
            SocketConnection::connect(socket, self.config.runtime_uid, self.surface, START)?;
        let mut announced = false;
        let mut result = Ok(());
        while !stop.load(Ordering::SeqCst) {
            self.backend.beat(Some(Instant::now()));
            if let Err(e) = link.poll(now()) {
                // The peer closing during a requested stop is not a failure.
                // Nor is it once negotiated: that is how a session ends.
                if !stop.load(Ordering::SeqCst) && !(announced && runtime_closed(&e)) {
                    result = Err(e);
                }
                break;
            }
            if !announced && link.peer().is_negotiated() {
                self.backend.announce();
                announced = true;
            }
            let next = announced
                && self.backend.has_route()
                && !self.backend.is_lost()
                && !kill.is_latched()
                && now() < expires;
            if next != ready {
                ready = next;
                report(ready);
            }
            if self.backend.is_lost() {
                // Publish the failed outcomes before closing the runtime link.
                let _ = link.poll(now());
                result = Err("game connection lost".into());
                break;
            }
        }
        self.backend.beat(None);
        let closed = link.disconnect(now());
        drop(game);
        result.and(closed)
    }
}
