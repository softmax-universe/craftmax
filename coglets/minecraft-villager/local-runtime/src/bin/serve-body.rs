//! Owned private-stdio body process: genuine WASM + signed native WorkRouter.
//! The parent is the sole Paper/model Surface. Never expose stdin to a network.
use anyhow::{Context, Result, bail, ensure};
use craftmax_minecraft_villager::Observation;
use craftmax_village_local_runtime::{LocalGuest, package, router::LocalRouter};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, BufRead, Read, Write},
    path::Path,
};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Input {
    Clock,
    Tick {
        observation: Observation,
        answer: Option<Answer>,
    },
    Complete {
        report: Value,
    },
    Shutdown,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    request: String,
    output: Value,
}
fn send(v: &Value) -> Result<()> {
    let mut out = io::stdout().lock();
    serde_json::to_writer(&mut out, v)?;
    out.write_all(b"\n")?;
    out.flush()?;
    Ok(())
}
fn main() -> Result<()> {
    if let Some(terminal) = craftmax_village_local_runtime::process::finish(serve())? {
        send(&terminal)?;
    }
    Ok(())
}
async fn serve() -> Result<Option<Value>> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.len() != 9 {
        bail!(
            "usage: serve-body WASM PERSONA BODY TARGET SOURCE_ARCHIVE RECIPE POLICY NEW_PRIVATE_DIRECTORY MODEL_ROUTE"
        );
    }
    let directory = Path::new(&a[7]);
    let mut dir = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        dir.mode(0o700);
    }
    dir.create(directory)?;
    let mut router = LocalRouter::provision(&directory.join("work"), &a[2], &a[3]).await?;
    let result = run(&a, directory, &mut router).await;
    // IPC failure is terminal. Invalidate dispatch synchronously BEFORE awaits;
    // parent must independently fence its endpoint on EOF/timeout/process death.
    router.fence();
    let close = router.close().await;
    let terminal = result?;
    close?;
    Ok(terminal)
}
async fn run(a: &[String], directory: &Path, router: &mut LocalRouter) -> Result<Option<Value>> {
    let mut config: Value = serde_json::from_slice(&coglet_cli::read(Path::new(&a[1]), 8192)?)?;
    config["coglet"] = json!(router.owner());
    config["executor"] = json!(router.executor());
    config["surface"] = json!(format!("surface:{}", iroh::SecretKey::generate().public()));
    config["llm_sender"] = json!(format!("hub:{}", iroh::SecretKey::generate().public()));
    config["body"] = json!(a[2]);
    config["target"] = json!(a[3]);
    config["route"] = json!(a[8]);
    let cfg = directory.join("villager.json");
    coglet_cli::private_file(&cfg, &serde_json::to_vec(&config)?)?;
    let packaged = directory.join("package");
    package(
        Path::new(&a[0]),
        &cfg,
        Path::new(&a[4]),
        Path::new(&a[5]),
        Path::new(&a[6]),
        &packaged,
    )?;
    let trace = hex::encode(iroh::SecretKey::generate().public().as_bytes())[..32].to_owned();
    let mut guest = LocalGuest::open(&packaged, &directory.join("guest"), &trace)?;
    send(&json!({"ready":true,"config":config}))?;
    let mut input = io::stdin().lock();
    loop {
        let mut line = Vec::new();
        let size = input.by_ref().take(32769).read_until(b'\n', &mut line)?;
        if size == 0 {
            router.fence();
            guest.shutdown(router.logical_time() + 1)?;
            return Ok(None);
        }
        ensure!(
            size <= 32768 && line.last() == Some(&b'\n'),
            "oversized/truncated private IPC"
        );
        match serde_json::from_slice::<Input>(&line)? {
            Input::Clock => send(&json!({"logical_time_us":router.logical_time()}))?,
            Input::Shutdown => {
                router.fence();
                let stopped = guest.shutdown(router.logical_time() + 1)?;
                router.close().await?;
                return Ok(Some(stopped));
            }
            Input::Complete { report } => {
                router.complete(&report).await?;
                send(&json!({"completed":report["request"]}))?;
            }
            Input::Tick {
                observation,
                answer,
            } => {
                let inactive = !observation.active;
                let mut output = guest.tick(
                    router.logical_time(),
                    observation,
                    answer
                        .as_ref()
                        .map(|v| (v.request.as_str(), v.output.clone())),
                )?;
                // The parent NEVER sees an executable guest proposal. Only the
                // exact native assigned envelope is released to its Surface.
                let proposed = output["actions"].as_array().context("native actions")?;
                let mut assigned = vec![];
                for action in proposed {
                    ensure!(
                        action["capability"] == "intent.request"
                            && action["coglet"] == config["coglet"],
                        "unsupported guest effect"
                    );
                    assigned.push(router.assign(&action["args"]).await?);
                }
                output.as_object_mut().unwrap().remove("actions");
                output["assigned"] = json!(assigned);
                if inactive {
                    router.fence();
                    router.close().await?;
                    return Ok(Some(output));
                }
                send(&output)?;
            }
        }
    }
}
