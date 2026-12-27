//! A fake game server on `ws+unix://` and the adapter configuration.

use craftmax_minecraft_body_surface::{Config, Server};
use serde_json::{Value, json};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::os::unix::net::UnixListener;
use std::path::Path;
use std::sync::mpsc::{Receiver, channel};
use tungstenite::Message;

pub const C: &str = "coglet:1111111111111111111111111111111111111111111111111111111111111111";
pub const S: &str = "surface:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
pub const BODY: &str = "h_00000001";
#[allow(dead_code)] // not every test binary that shares this module uses it
pub const APPROVED: &str = "I can help with Minecraft jobs inside your claim.";
/// Sent verbatim: the decimal text must reach the runtime unchanged.
pub const STATE: &str =
    r#"{"hp":19.333333333333332,"pos":{"x":1,"y":78,"z":0},"owner":{"online":true}}"#;

fn appeared() -> String {
    json!({"jsonrpc":"2.0","method":"body.appeared","params":{"seq":1,"at":1,"body":BODY,"data":{
        "kind":"allay","name":"[AI] Pip","owner":{"player":"p_1","data_class":"adult","online":true},
        "pos":{"x":0,"y":78,"z":0},"capabilities":{"moves":"fly","inventory_stacks":1,
        "ops":["mc.goto","mc.dig","mc.stop","mc.reply"],"handoff":false,"data_class":true}}}})
    .to_string()
}

/// Serve one connection. Actions other than `held` complete immediately.
/// Every received action method, then `closed`, is reported on the channel.
///
/// Fault modes: `stop-refused` and `stop-silent` hold `mc.goto` and mishandle
/// `mc.stop`; `close`, `gap` and `killed` answer `mc.goto` with that fault, and
/// after `killed` (or from the start with `killed-body`) every action is refused;
/// `surprise` fails every `mc.dig`; `large` returns an oversized result; `legacy` refuses hello extensions.
pub fn game(dir: &Path, held: &'static str) -> (Server, Receiver<String>) {
    let parent = dir.join("game");
    std::fs::DirBuilder::new()
        .mode(0o700)
        .create(&parent)
        .unwrap();
    let path = parent.join("s");
    let listener = UnixListener::bind(&path).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    let (methods, seen) = channel();
    std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        let mut ws = tungstenite::accept(stream).unwrap();
        let mut killed = held == "killed-body";
        while let Ok(Message::Text(text)) = ws.read() {
            let request: Value = serde_json::from_str(&text).unwrap();
            let method = request["method"].as_str().unwrap().to_owned();
            if method == "hello" {
                if held == "legacy" && !request["params"]["extensions"].is_null() {
                    let refusal = json!({"jsonrpc":"2.0","id":request["id"],"error":
                        {"code":-32602,"message":"bad","data":{"code":"bad_args"}}});
                    ws.send(Message::text(refusal.to_string())).unwrap();
                    continue;
                }
                let reply = json!({"jsonrpc":"2.0","id":request["id"],"result":{"version":"0.1",
                    "server":"fake","limits":{"reply_chars":{"minor":120,"adult":300}}}});
                ws.send(Message::text(reply.to_string())).unwrap();
                if !killed {
                    ws.send(Message::text(appeared())).unwrap();
                }
                continue;
            }
            let _ = methods.send(method.clone());
            if killed {
                let refusal = json!({"jsonrpc":"2.0","id":request["id"],"result":
                    {"status":"rejected","code":"killed","note":"","evidence":{}}});
                let _ = ws.send(Message::text(refusal.to_string()));
                continue;
            }
            if method == held || (method == "mc.goto" && held.starts_with("stop-")) {
                continue;
            }
            if method == "mc.stop" && held == "stop-silent" {
                continue;
            }
            if method == "mc.goto" && held == "close" {
                break;
            }
            if method == "mc.goto" && (held == "gap" || held == "killed") {
                let seq = if held == "gap" { 5 } else { 2 };
                let gone = json!({"jsonrpc":"2.0","method":"body.gone","params":
                    {"seq":seq,"at":2,"body":BODY,"data":{"reason":"killed"}}});
                ws.send(Message::text(gone.to_string())).unwrap();
                killed = held == "killed";
                continue;
            }
            // One notification only: these fakes repeat `mc.dig`.
            if method == "mc.dig" && held != "surprise" && held != "paced" {
                let state = format!(
                    r#"{{"jsonrpc":"2.0","method":"mc.state","params":{{"seq":2,"at":2,"body":"{BODY}","data":{STATE}}}}}"#
                );
                ws.send(Message::text(state)).unwrap();
            }
            let reply = json!({"jsonrpc":"2.0","id":request["id"],"result":
                {"status":"done","code":"stopped","note":"","evidence":{}}});
            let mut reply = reply;
            if method == "mc.stop" && held == "stop-refused" {
                reply["result"]["status"] = json!("rejected");
            }
            if method == "mc.dig" && held == "surprise" {
                reply["result"]["status"] = json!("failed");
            }
            if method == "mc.dig" && held == "near-limit" {
                reply["result"]["note"] = json!("x".repeat(260_500));
            }
            if method == "mc.dig" && held == "large" {
                reply["result"]["note"] = json!("x".repeat(270_000));
            }
            // The adapter may close before it reads the reply to its last stop.
            if ws.send(Message::text(reply.to_string())).is_err() {
                break;
            }
        }
        let _ = methods.send("closed".into());
    });
    let server = Server {
        url: format!("ws+unix://{}", path.display()),
        token: None,
        peer_uid: None,
        peer_pid: Some(std::process::id()),
    };
    (server, seen)
}

pub fn config(dir: &Path, server: Server) -> Config {
    Config {
        surface: S.into(),
        coglet: C.into(),
        body: BODY.into(),
        state: dir.join("state"),
        socket: dir.join("sock/control"),
        // SAFETY: geteuid has no preconditions.
        runtime_uid: unsafe { libc::geteuid() },
        runtime_pid: Some(std::process::id()),
        server,
        operations: ["mc.dig", "mc.goto", "mc.stop", "mc.reply"]
            .map(str::to_owned)
            .into(),
        events: ["mc.body_appeared", "mc.body_gone", "mc.state"]
            .map(str::to_owned)
            .into(),
        grant_us: 60_000_000,
        min_interval_ms: 100,
    }
}
