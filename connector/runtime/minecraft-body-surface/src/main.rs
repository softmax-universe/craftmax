use coglet_surface_rust::store::latch;
use craftmax_minecraft_body_surface::{Adapter, Config, peer, provision, reset};
use serde_json::{Value, json};
use signal_hook::consts::{SIGINT, SIGTERM, SIGUSR1};
use std::io::Write;
use std::os::unix::fs::MetadataExt;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

const OFF_SWITCH: &str = "local operator off-switch";

const USAGE: &str = "usage: craftmax-minecraft-body-surface serve CONFIG | provision CONFIG \
                     | reset CONFIG | drive (stdin: {config, actions})";

/// The configuration names secrets and authority: owned, mode 0600.
fn load(path: &str) -> Result<Config, String> {
    let meta = std::fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    // SAFETY: geteuid has no preconditions.
    if !meta.is_file() || meta.uid() != unsafe { libc::geteuid() } || meta.mode() & 0o777 != 0o600 {
        return Err("configuration must be an owned 0600 file".into());
    }
    let raw = std::fs::read(path).map_err(|e| e.to_string())?;
    // Never echo parser detail: it can quote a token.
    serde_json::from_slice(&raw).map_err(|_| "invalid configuration".into())
}

/// Status lines for a supervisor; a closed stdout is not a failure.
fn status(ready: bool) {
    let state = if ready { "connected" } else { "not_ready" };
    let _ = writeln!(std::io::stdout(), "{}", json!({"status": state}));
}

fn serve(config: Config) -> Result<(), String> {
    // Registered first: a SIGUSR1 during startup stays pending instead of
    // killing the process before it can latch.
    let killed = Arc::new(AtomicBool::new(false));
    signal_hook::flag::register(SIGUSR1, killed.clone()).map_err(|e| e.to_string())?;
    let signals = signal_hook::iterator::Signals::new([SIGUSR1]).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    for signal in [SIGINT, SIGTERM] {
        signal_hook::flag::register(signal, stop.clone()).map_err(|e| e.to_string())?;
    }
    // The first line says signals are handled: a supervisor may forward them.
    status(false);
    let state = config.state.clone();
    let result = session(config, signals, &killed, &stop);
    // Startup may fail, or the session may end, before the signal thread runs.
    if killed.load(Ordering::SeqCst) {
        latch(&state).map_err(|e| format!("kill latch not written: {e}"))?;
    }
    result
}

fn session(
    config: Config,
    mut signals: signal_hook::iterator::Signals,
    killed: &AtomicBool,
    stop: &AtomicBool,
) -> Result<(), String> {
    let socket = config.socket.clone();
    let adapter = Adapter::open(config)?;
    let kill = adapter.kill_switch();
    // A kill sent during startup latches before the first effect.
    if killed.load(Ordering::SeqCst) {
        kill.trigger(OFF_SWITCH);
    }
    // SIGUSR1 latches from its own thread, even while the control loop is busy.
    std::thread::spawn(move || {
        for _ in signals.forever() {
            kill.trigger(OFF_SWITCH);
        }
    });
    adapter.run_reporting(&socket, stop, status)
}

fn drive() -> Result<(), String> {
    #[derive(serde::Deserialize)]
    struct Request {
        config: Config,
        actions: Vec<(String, Value)>,
    }
    let request: Request =
        serde_json::from_reader(std::io::stdin().lock()).map_err(|_| "invalid drive request")?;
    let outcomes = peer::drive(request.config, &request.actions)?;
    println!("{}", json!({"fixture": "complete", "results": outcomes}));
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args[..] {
        ["serve", config] => load(config).and_then(serve),
        ["reset", config] => load(config).and_then(|c| reset(&c)),
        ["provision", config] => load(config).and_then(|c| provision(&c)),
        ["drive"] => drive(),
        _ => Err(USAGE.into()),
    };
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
