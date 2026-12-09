//! Private authenticated owner-helper process; parent owns the Paper Surface.
//! Each physical body has an independent native helper -> actuator link.
//! Only native-released assignments/cancels/reports cross private bounded IPC.
//! Usage: serve-helper WASM ROSTER SOURCE_ARCHIVE RECIPE POLICY NEW_PRIVATE_DIR
//! ROSTER: {"player":"p_owner","bodies":[{"body":"h_allay","target":"paper",
//! "class":"allay","actuator":"coglet:<64 lowercase hex>"}]}.
//! CRAFTMAX_HELPER_PARENT_TOKEN: 64 lowercase hex chars, inherited only by child.
//! Each bounded JSONL input: {"auth":"<token>","request":{"op":"tick"}}.
//! Other ops: clock, shutdown, command {intent:<full native request>,correlation_id}.
//! Tick every second (3-second Surface liveness, 3600-wake installation bound).
//! Private inherited pipes and trusted local provisioning are mandatory; no RPC.
#[path = "serve_helper/guest.rs"]
mod guest;
#[path = "serve_helper/router.rs"]
mod router;
use anyhow::{Context, Result, bail, ensure};
use guest::HelperGuest;
use router::LocalRouter;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, BufRead, Read, Write},
    path::Path,
};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    auth: String,
    request: Operation,
}
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Operation {
    Clock,
    Heartbeat,
    Tick,
    Complete {
        report: Value,
    },
    Command {
        intent: Value,
        correlation_id: String,
    },
    Shutdown,
}
fn authenticated(input: &[u8], token: &str) -> Result<Operation> {
    let value: Value = serde_json::from_slice(input)?;
    let request = value["request"]
        .as_object()
        .context("private request object")?;
    let expected: &[&str] = match request.get("op").and_then(Value::as_str) {
        Some("complete") => &["op", "report"],
        Some("command") => &["op", "intent", "correlation_id"],
        Some("clock" | "heartbeat" | "tick" | "shutdown") => &["op"],
        _ => bail!("unknown private operation"),
    };
    ensure!(
        request.len() == expected.len() && expected.iter().all(|key| request.contains_key(*key)),
        "unknown/missing private fields"
    );
    let input: Input = serde_json::from_value(value)?;
    // Avoid content-dependent early exit for same-sized tokens.
    let equal = input.auth.len() == token.len()
        && input
            .auth
            .bytes()
            .zip(token.bytes())
            .fold(0u8, |a, (b, c)| a | (b ^ c))
            == 0;
    ensure!(equal, "private parent authentication failed");
    Ok(input.request)
}
fn send(v: &Value) -> Result<()> {
    let raw = serde_json::to_vec(v)?;
    ensure!(raw.len() < 32768, "oversized private output");
    let mut stdout = io::stdout().lock();
    stdout.write_all(&raw)?;
    stdout.write_all(b"\n")?;
    stdout.flush()?;
    Ok(())
}
fn validate_command(intent: &Value, config: &Value) -> Result<()> {
    ensure!(
        intent["kind"] == "minecraft.helper.command"
            && intent["body"] == "h_helper"
            && intent["target"] == "owner-seat",
        "not helper command seat"
    );
    ensure!(
        intent["owner"] == config["owner"] && intent["executor"] == config["executor"],
        "foreign command principals"
    );
    ensure!(
        intent["payload"]["command"].as_str().is_some_and(|s| [
            "menu",
            "follow",
            "stop",
            "status",
            "come here",
            "build-shelter",
            "gather-wood",
            "scout-stash"
        ]
        .contains(&s)),
        "unsupported helper command"
    );
    ensure!(
        config["bodies"]
            .as_array()
            .context("roster")?
            .iter()
            .any(|b| b["body"] == intent["payload"]["body"]),
        "foreign body"
    );
    Ok(())
}
#[path = "serve_helper/bridge.rs"]
mod bridge;
use bridge::PhysicalLinks;
async fn command(
    guest: &mut HelperGuest,
    router: &mut LocalRouter,
    links: &mut PhysicalLinks,
    config: &Value,
    intent: Value,
    correlation: &str,
) -> Result<Value> {
    validate_command(&intent, config)?;
    coglet_cli::checked("correlation-id", &json!(correlation))?;
    let assigned = router.assign_live(guest, &intent).await?;
    let result = guest.tick(
        router.logical_time(),
        "intent.assign",
        correlation,
        assigned,
    )?;
    links.release(guest, router, config, result).await
}
fn main() -> Result<()> {
    if let Some(terminal) = craftmax_village_local_runtime::process::finish(serve())? {
        send(&terminal)?;
    }
    Ok(())
}
async fn serve() -> Result<Option<Value>> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.len() != 6 {
        bail!("usage: serve-helper WASM ROSTER SOURCE_ARCHIVE RECIPE POLICY NEW_PRIVATE_DIR");
    }
    let token =
        std::env::var("CRAFTMAX_HELPER_PARENT_TOKEN").context("missing private parent token")?;
    ensure!(
        token.len() == 64
            && token
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
        "parent token must be 64 lowercase hex"
    );
    // No subprocesses are launched by this executable.
    let directory = Path::new(&a[5]);
    let mut d = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        d.mode(0o700);
    }
    d.create(directory)?;
    let mut router =
        LocalRouter::provision(&directory.join("work"), "h_helper", "owner-seat").await?;
    let result = run(&a, directory, &mut router, &token).await;
    router.fence();
    let closed = router.close().await;
    let terminal = result?;
    closed?;
    Ok(terminal)
}
async fn run(
    a: &[String],
    directory: &Path,
    router: &mut LocalRouter,
    token: &str,
) -> Result<Option<Value>> {
    let mut config: Value = serde_json::from_slice(&coglet_cli::read(Path::new(&a[1]), 4096)?)?;
    ensure!(
        config
            .as_object()
            .is_some_and(|m| m.len() == 2 && m.contains_key("player") && m.contains_key("bodies")),
        "roster must contain only player/bodies"
    );
    config["owner"] = json!(router.owner());
    config["executor"] = json!(router.executor());
    config["router"] = json!(format!("surface:{}", iroh::SecretKey::generate().public()));
    config["command_body"] = json!("h_helper");
    config["command_target"] = json!("owner-seat");
    let mut links = PhysicalLinks::provision(directory, router, &mut config).await?;
    let result = run_guest(a, directory, router, &mut links, config, token).await;
    router.fence();
    links.fence();
    let closed = links.close().await;
    let terminal = result?;
    closed?;
    Ok(terminal)
}
async fn run_guest(
    a: &[String],
    directory: &Path,
    router: &mut LocalRouter,
    links: &mut PhysicalLinks,
    config: Value,
    token: &str,
) -> Result<Option<Value>> {
    let mut guest = HelperGuest::open(
        Path::new(&a[0]),
        config.clone(),
        Path::new(&a[2]),
        Path::new(&a[3]),
        Path::new(&a[4]),
        directory,
        || router.logical_time(),
    )?;
    // Instantiate and execute before advertising readiness; invalid configs fail here.
    let idle = guest.tick(
        router.logical_time(),
        "helper.tick",
        &"00".repeat(16),
        json!({}),
    )?;
    ensure!(idle["actions"] == json!([]), "idle guest emitted work");
    send(
        &json!({"ready":true,"config":config,"supported_commands":["menu","follow","stop","status","come here"],"physical_actuation":true,"record_hash":idle["record_hash"]}),
    )?;
    let mut input = io::stdin().lock();
    let mut heartbeats = 0u64;
    loop {
        let mut line = Vec::new();
        let size = input.by_ref().take(32769).read_until(b'\n', &mut line)?;
        if size == 0 {
            router.fence();
            links.close().await?;
            guest.shutdown(router.logical_time() + 1)?;
            return Ok(None);
        }
        ensure!(
            size <= 32768 && line.last() == Some(&b'\n'),
            "oversized/truncated private IPC"
        );
        let operation = authenticated(&line, token)?;
        ensure!(
            router.current() && !router.pending_expired() && links.current(),
            "owner-helper authority expired"
        );
        match operation {
            Operation::Complete { report } => {
                send(&links.complete(&mut guest, router, &config, report).await.context("private receipt")?)?
            }
            Operation::Clock => send(&json!({"logical_time_us":router.logical_time()}))?,
            Operation::Heartbeat => {
                ensure!(heartbeats < 3600, "helper heartbeat lifetime exhausted");
                guest.health(router.logical_time()).context("private liveness")?;
                heartbeats += 1;
                send(&json!({"idle":true,"physical_actuation":false}))?;
            }
            Operation::Tick => {
                let output = guest.tick(
                    router.logical_time(),
                    "helper.tick",
                    &"00".repeat(16),
                    json!({}),
                ).context("private heartbeat")?;
                ensure!(output["actions"] == json!([]), "idle emitted work");
                send(
                    &json!({"record_hash":output["record_hash"],"idle":true,"physical_actuation":false}),
                )?;
            }
            Operation::Command {
                intent,
                correlation_id,
            } => {
                send(&command(&mut guest, router, links, &config, intent, &correlation_id).await.context("private command")?)?
            }
            Operation::Shutdown => {
                router.fence();
                links.close().await?;
                router.close().await?;
                let stopped = guest
                    .shutdown(router.logical_time() + 1)
                    .context("private shutdown")?;
                return Ok(Some(stopped));
            }
        }
    }
}
#[cfg(test)]
#[path = "serve_helper/tests.rs"]
mod tests;
