use craftmax_minecraft_body_surface::{Adapter, Config, peer, reset};
use serde_json::{Value, json};
use signal_hook::consts::{SIGINT, SIGTERM, SIGUSR1};
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

const USAGE: &str = "usage: craftmax-minecraft-body-surface serve CONFIG | reset CONFIG \
                     | peer SOCKET | drive (stdin: {config, actions})";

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

fn serve(config: Config) -> Result<(), String> {
    // Registered first: a SIGUSR1 during startup stays pending instead of
    // killing the process before it can latch.
    let mut signals = signal_hook::iterator::Signals::new([SIGUSR1]).map_err(|e| e.to_string())?;
    let socket = config.socket.clone();
    let adapter = Adapter::open(config)?;
    let stop = Arc::new(AtomicBool::new(false));
    for signal in [SIGINT, SIGTERM] {
        signal_hook::flag::register(signal, stop.clone()).map_err(|e| e.to_string())?;
    }
    // SIGUSR1 latches from its own thread, even while the control loop is busy.
    let kill = adapter.kill_switch();
    std::thread::spawn(move || {
        for _ in signals.forever() {
            kill.trigger("local operator off-switch");
        }
    });
    adapter.run(&socket, &stop)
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
        ["peer", socket] => peer::relay(Path::new(socket)),
        ["drive"] => drive(),
        _ => Err(USAGE.into()),
    };
    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
