//! Standalone, single-session offline owner. Stdout is exclusively JSONL.
mod commands;
use azalea::{WalkDirection, prelude::*};
use commands::{Action, Command, Direction};
use serde_json::{Value, json};
use std::{collections::HashSet, sync::Arc, time::Duration};
use tokio::{
    io::AsyncWriteExt,
    sync::{mpsc, watch},
    time::{Instant, timeout_at},
};

#[derive(Clone, Default)]
struct Status {
    bot: Option<Client>,
    spawned: bool,
    disconnected: bool,
}
#[derive(Component, Clone, Default)]
struct State {
    status: Option<Arc<watch::Sender<Status>>>,
}
async fn handle(bot: Client, event: Event, state: State) {
    if let Some(tx) = state.status {
        match event {
            Event::Init => {
                tx.send_modify(|s| s.bot = Some(bot));
            }
            Event::Spawn => {
                tx.send_modify(|s| {
                    s.bot = Some(bot);
                    s.spawned = true;
                });
            }
            Event::Disconnect(_) => {
                tx.send_modify(|s| s.disconnected = true);
            }
            _ => {}
        }
    }
}

async fn emit(v: Value) {
    let mut bytes = serde_json::to_vec(&v).expect("serializable observation");
    bytes.push(b'\n');
    let mut out = tokio::io::stdout();
    let result = tokio::time::timeout(Duration::from_secs(1), async {
        out.write_all(&bytes).await?;
        out.flush().await
    })
    .await;
    if !matches!(result, Ok(Ok(()))) {
        std::process::exit(2);
    }
}
async fn reply(id: &str, kind: &str, detail: Value) {
    emit(json!({"id":id,"kind":kind,"detail":detail})).await;
}
fn snapshot(bot: &Client) -> Value {
    let p = bot.get_component::<azalea::entity::Position>();
    let d = bot.get_component::<azalea::entity::LookDirection>();
    json!({"source":"azalea_local_state_not_server_ack",
        "position":p.map(|p| { let p=azalea::Vec3::from(&p); [p.x,p.y,p.z] }),
        "direction":d.map(|d| [d.y_rot(),d.x_rot()])})
}
async fn wait_spawn(rx: &mut watch::Receiver<Status>) -> Result<Client, &'static str> {
    loop {
        let s = rx.borrow().clone();
        if s.disconnected {
            return Err("disconnected");
        }
        if s.spawned {
            return s.bot.ok_or("missing_client");
        }
        rx.changed().await.map_err(|_| "client_stopped")?;
    }
}
async fn disconnected(rx: &mut watch::Receiver<Status>) {
    loop {
        if rx.borrow().disconnected {
            return;
        }
        if rx.changed().await.is_err() {
            return;
        }
    }
}
async fn terminated(rx: &mut watch::Receiver<Option<&'static str>>) -> &'static str {
    loop {
        if let Some(reason) = *rx.borrow() {
            return reason;
        }
        if rx.changed().await.is_err() {
            return "input_stopped";
        }
    }
}
async fn execute(
    c: &Command,
    status: &mut watch::Receiver<Status>,
    tx: &Arc<watch::Sender<Status>>,
    joined: &mut bool,
) -> Result<Value, &'static str> {
    if let Action::Join { address, username } = &c.action {
        if *joined {
            return Err("join_already_attempted");
        }
        *joined = true;
        let state = State {
            status: Some(tx.clone()),
        };
        let account = Account::offline(username);
        let address = address.clone();
        let mut opts = azalea::JoinOpts::new();
        opts.custom_resolved_address = Some(address.parse().expect("validated loopback address"));
        let failure = tx.clone();
        tokio::spawn(async move {
            let result = ClientBuilder::new()
                .set_handler(handle)
                .set_state(state)
                .reconnect_after(None)
                .start_with_opts(account, address.as_str(), opts)
                .await;
            if result.is_err() {
                failure.send_modify(|s| s.disconnected = true);
            }
        });
        let bot = wait_spawn(status).await?;
        return Ok(json!({"event":"spawn","observation":snapshot(&bot)}));
    }
    let s = status.borrow().clone();
    if s.disconnected {
        return Err("disconnected");
    }
    if !s.spawned {
        return Err("not_spawned");
    }
    let bot = s.bot.ok_or("not_spawned")?;
    match &c.action {
        Action::Chat { text } => {
            bot.chat(text);
            Ok(json!({"event":"input_submitted","effect_verified":false}))
        }
        Action::Walk {
            direction,
            duration_ms,
        } => {
            bot.walk(match direction {
                Direction::Forward => WalkDirection::Forward,
                Direction::Backward => WalkDirection::Backward,
                Direction::Left => WalkDirection::Left,
                Direction::Right => WalkDirection::Right,
            });
            tokio::time::sleep(Duration::from_millis(*duration_ms)).await;
            bot.walk(WalkDirection::None);
            Ok(
                json!({"event":"walk_input_stopped","effect_verified":false,"observation":snapshot(&bot)}),
            )
        }
        Action::Look { yaw, pitch } => {
            bot.set_direction(*yaw, *pitch);
            Ok(
                json!({"event":"look_input_submitted","effect_verified":false,"observation":snapshot(&bot)}),
            )
        }
        Action::Point { x, y, z } => {
            bot.look_at(azalea::Vec3::new(*x, *y, *z));
            // look_at is processed asynchronously; sample after one client update.
            bot.wait_updates(1).await;
            Ok(
                json!({"event":"point_input_submitted","effect_verified":false,"observation":snapshot(&bot)}),
            )
        }
        _ => Err("invalid_state"),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let (input_tx, mut input) = mpsc::channel::<(Instant, Vec<u8>)>(8);
    let (stop_tx, mut stop) = watch::channel(None);
    std::thread::spawn(move || {
        let mut stdin = std::io::stdin().lock();
        loop {
            match commands::read_line(&mut stdin) {
                Ok(Some(line)) => {
                    if input_tx.try_send((Instant::now(), line)).is_err() {
                        stop_tx.send_replace(Some("input_overflow"));
                        return;
                    }
                }
                Ok(None) => {
                    stop_tx.send_replace(Some("eof"));
                    return;
                }
                Err(_) => {
                    stop_tx.send_replace(Some("input_error"));
                    return;
                }
            }
        }
    });
    let (tx, mut status) = watch::channel(Status::default());
    let tx = Arc::new(tx);
    let mut seen = HashSet::new();
    let mut joined = false;
    let reason;
    loop {
        let next = tokio::select! {
            biased;
            item = input.recv() => item,
            why = terminated(&mut stop) => { reason = why; break; }
            _ = disconnected(&mut status) => { reason = "disconnected"; break; }
            _ = tokio::signal::ctrl_c() => { reason = "signal"; break; }
        };
        let Some((received, line)) = next else {
            reason = (*stop.borrow()).unwrap_or("input_stopped");
            break;
        };
        let c = match commands::parse(&line) {
            Ok(c) => c,
            Err(e) => {
                emit(json!({"id":null,"kind":"rejected","detail":{"code":e}})).await;
                continue;
            }
        };
        if seen.len() >= 1024 {
            reply(&c.id, "rejected", json!({"code":"command_limit"})).await;
            reason = "command_limit";
            break;
        }
        if !seen.insert(c.id.clone()) {
            reply(&c.id, "rejected", json!({"code":"duplicate_id"})).await;
            continue;
        }
        let deadline = received + Duration::from_millis(c.deadline_ms);
        if Instant::now() >= deadline {
            reply(&c.id, "failed", json!({"code":"deadline"})).await;
            reason = "deadline";
            break;
        }
        if matches!(c.action, Action::Shutdown) {
            reply(&c.id, "shutdown", json!({"effect_verified":false})).await;
            reason = "shutdown";
            break;
        }
        reply(&c.id, "accepted", json!({"effect_verified":false})).await;
        let mut disconnect_status = status.clone();
        let result = tokio::select! {
            biased;
            why = terminated(&mut stop) => Err(why),
            _ = disconnected(&mut disconnect_status) => Err("disconnected"),
            _ = tokio::signal::ctrl_c() => Err("signal"),
            r = timeout_at(deadline, execute(&c, &mut status, &tx, &mut joined)) => r.unwrap_or(Err("deadline")),
        };
        match result {
            Ok(v) => reply(&c.id, "observation", v).await,
            Err(code) => {
                reply(&c.id, "failed", json!({"code":code})).await;
                if matches!(code, "not_spawned" | "join_already_attempted") {
                    continue;
                }
                reason = code;
                break;
            }
        }
    }
    if let Some(bot) = status.borrow().bot.clone() {
        bot.walk(WalkDirection::None);
        bot.disconnect();
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    emit(json!({"id":null,"kind":"closed","detail":{"reason":reason}})).await;
    // Azalea's ECS and stdin reader outlive their futures. This standalone owner
    // deliberately ends its entire process; no reconnect/socket/thread survives.
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Write,
        net::TcpListener,
        process::{Command as Process, Stdio},
    };

    // Run after cargo build, with AZALEA_OWNER_BIN pointing at the real binary.
    #[test]
    #[ignore = "requires a built executable in AZALEA_OWNER_BIN"]
    fn executable_lifecycle() {
        fn run(input: &str, hold_open: bool) -> Vec<Value> {
            let bin = std::env::var("AZALEA_OWNER_BIN").expect("set AZALEA_OWNER_BIN");
            let mut child = Process::new(bin)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .unwrap();
            let mut stdin = child.stdin.take().unwrap();
            stdin.write_all(input.as_bytes()).unwrap();
            if !hold_open {
                drop(stdin);
            }
            let start = std::time::Instant::now();
            loop {
                if child.try_wait().unwrap().is_some() {
                    break;
                }
                if start.elapsed() > Duration::from_secs(5) {
                    child.kill().unwrap();
                    child.wait().unwrap();
                    panic!("owner did not terminate within five seconds");
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            let output = child.wait_with_output().unwrap();
            assert!(output.status.success());
            String::from_utf8(output.stdout)
                .unwrap()
                .lines()
                .map(|s| serde_json::from_str(s).unwrap())
                .collect()
        }
        let malformed = run("not-json\n", false);
        assert!(malformed.iter().any(|v| v["kind"] == "rejected"));
        assert_eq!(malformed.last().unwrap()["detail"]["reason"], "eof");
        let eof = run("", false);
        assert_eq!(eof.last().unwrap()["detail"]["reason"], "eof");
        let oversized = run(&format!("{}\n", "x".repeat(4097)), false);
        assert_eq!(oversized.last().unwrap()["detail"]["reason"], "input_error");
        // A listening socket that never speaks Minecraft proves ACK != login.
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let join = format!(
            "{{\"id\":\"j\",\"deadline_ms\":100,\"op\":\"join\",\"address\":\"{}\",\"username\":\"Owner\"}}\n",
            listener.local_addr().unwrap()
        );
        let deadline = run(&join, true);
        assert!(
            deadline
                .iter()
                .any(|v| v["id"] == "j" && v["kind"] == "accepted")
        );
        assert!(
            deadline
                .iter()
                .any(|v| v["id"] == "j" && v["detail"]["code"] == "deadline")
        );
        assert!(!deadline.iter().any(|v| v["kind"] == "observation"));
        assert_eq!(deadline.last().unwrap()["detail"]["reason"], "deadline");
        // Refused connection is terminal, not spawn success.
        drop(listener);
        let refused = run(
            &join.replace("\"deadline_ms\":100,", "\"deadline_ms\":2000,"),
            true,
        );
        // Azalea's builder swallows pre-login TCP failures; our deadline still
        // bounds them and must never manufacture a spawn observation.
        assert!(!refused.iter().any(|v| v["kind"] == "observation"));
        assert_eq!(refused.last().unwrap()["detail"]["reason"], "deadline");
        let shutdown = run(
            "{\"id\":\"s\",\"deadline_ms\":1000,\"op\":\"shutdown\"}\n",
            true,
        );
        assert_eq!(shutdown.last().unwrap()["detail"]["reason"], "shutdown");
    }
}
