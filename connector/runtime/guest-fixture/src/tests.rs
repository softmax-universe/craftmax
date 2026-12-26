//! The real Wasm guest, runtime and body adapter against a fake game server.
//! These are unit fixtures, not Paper evidence.

use super::*;
use craftmax_minecraft_body_surface::{Adapter, Config, Server};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::net::UnixListener;
use std::sync::atomic::{AtomicBool, Ordering};
use tungstenite::Message;

static NATIVE: Mutex<()> = Mutex::new(());

#[test]
fn real_wasm_guest_orders_dig_then_place_after_successful_outcome() {
    let _guard = NATIVE.lock().unwrap();
    let (methods, evidence) = exercise("done");
    assert_eq!(methods[..2], ["mc.dig", "mc.place"]);
    verify(&evidence).unwrap();
    let records = evidence["records"].as_array().unwrap();
    assert!(
        records
            .iter()
            .all(|r| r["engine"]["build"] == coglet_engine_wamr::BUILD)
    );
}

#[test]
fn real_wasm_guest_does_not_place_after_failed_dig() {
    let _guard = NATIVE.lock().unwrap();
    let (methods, evidence) = exercise("failed");
    assert!(!methods.contains(&"mc.place".into()), "{methods:?}");
    let actions = evidence["actions"].as_array().unwrap();
    assert_eq!(actions.len(), 1, "{evidence}");
    assert_eq!(actions[0]["outcome"]["status"], "failed");
    assert!(verify(&evidence).is_err());
}

/// Answer every action with `status` on a private `ws+unix://` socket.
fn game(dir: &Path, status: &'static str) -> (Server, std::sync::mpsc::Receiver<String>) {
    let parent = dir.join("game");
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&parent)
        .unwrap();
    let path = parent.join("s");
    let listener = UnixListener::bind(&path).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    let (methods, seen) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        let mut ws = tungstenite::accept(stream).unwrap();
        while let Ok(message) = ws.read() {
            // The adapter pings an idle link.
            let Message::Text(text) = message else {
                continue;
            };
            let request: Value = serde_json::from_str(&text).unwrap();
            let method = request["method"].as_str().unwrap().to_owned();
            let hello = method == "hello";
            // A safety stop is always confirmed.
            let status = if method == "mc.stop" {
                "done"
            } else {
                status
            };
            let result = if hello {
                json!({"version":"0.1","server":"fake","limits":{"reply_chars":{"minor":120,"adult":300}}})
            } else {
                let _ = methods.send(method);
                json!({"status":status,"code":"stopped","note":"","evidence":{}})
            };
            let reply = json!({"jsonrpc":"2.0","id":request["id"],"result":result});
            let _ = ws.send(Message::text(reply.to_string()));
            if hello {
                let appeared = json!({"jsonrpc":"2.0","method":"body.appeared","params":{
                    "seq":1,"at":1,"body":"h_00000001","data":{
                    "owner":{"player":"p_1","data_class":"adult","online":true},
                    "capabilities":{"ops":["mc.dig","mc.place","mc.stop"]}}}});
                ws.send(Message::text(appeared.to_string())).unwrap();
            }
        }
    });
    let server = Server {
        url: format!("ws+unix://{}", path.display()),
        token: None,
        peer_uid: None,
        peer_pid: Some(std::process::id()),
    };
    (server, seen)
}

fn exercise(status: &'static str) -> (Vec<String>, Value) {
    let tmp = tempfile::tempdir().unwrap();
    let (server, seen) = game(tmp.path(), status);
    let socket = tmp.path().join("sock/runtime");
    let wal = tmp.path().join("runtime.wal");
    let host = Host::listen(&socket, &wal).unwrap();
    let adapter = Adapter::open(Config {
        surface: S.into(),
        coglet: C.into(),
        body: "h_00000001".into(),
        state: tmp.path().join("state"),
        socket: socket.clone(),
        // SAFETY: geteuid has no preconditions.
        runtime_uid: unsafe { libc::geteuid() },
        runtime_pid: Some(std::process::id()),
        server,
        operations: ["mc.dig", "mc.place"].map(str::to_owned).into(),
        events: vec![],
        grant_us: 60_000_000,
    })
    .unwrap();
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    let adapter = std::thread::spawn(move || adapter.run(&socket, &flag));
    let settled = host.settled();
    stop.store(true, Ordering::SeqCst);
    let adapter = adapter.join().unwrap();
    settled.unwrap_or_else(|e| panic!("{e}; adapter={adapter:?}"));
    adapter.unwrap();
    let evidence = host.finish(&wal).unwrap();
    (seen.try_iter().collect(), evidence)
}
