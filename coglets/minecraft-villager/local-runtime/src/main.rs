//! Private parent/child stdio only; never bind this trusted seam to a network.
use anyhow::{Result, bail, ensure};
use craftmax_minecraft_villager::Observation;
use craftmax_village_local_runtime::{LocalGuest, package};
use serde::Deserialize;
use serde_json::Value;
use std::{
    io::{self, BufRead, Read, Write},
    path::Path,
};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Input {
    Tick {
        time: u64,
        observation: Observation,
        answer: Option<Answer>,
    },
    Shutdown {
        time: u64,
    },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    request: String,
    output: Value,
}
fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("package") && args.len() == 7 {
        let result = package(
            Path::new(&args[1]),
            Path::new(&args[2]),
            Path::new(&args[3]),
            Path::new(&args[4]),
            Path::new(&args[5]),
            Path::new(&args[6]),
        )?;
        println!("{}", serde_json::to_string(&result)?);
        return Ok(());
    }
    if args.first().map(String::as_str) != Some("serve-local-demo") || args.len() != 4 {
        bail!(
            "usage: craftmax-village-local-runtime package WASM CONFIG SOURCE_ARCHIVE RECIPE POLICY NEW_PACKAGE | serve-local-demo PACKAGE NEW_PRIVATE_STATE_DIRECTORY TRACE_ID"
        );
    }
    let mut guest = LocalGuest::open(Path::new(&args[1]), Path::new(&args[2]), &args[3])?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut time = 0u64;
    loop {
        // Bound bytes BEFORE parsing/allocation. An overlong or malformed message
        // ends this child and never dispatches another model/action. The parent
        // treats ANY EOF/exit as authority loss and cancels outstanding work.
        let mut line = Vec::new();
        let n = input.by_ref().take(32769).read_until(b'\n', &mut line)?;
        if n == 0 {
            if time > 0 {
                guest.shutdown(time + 1)?;
            }
            return Ok(());
        }
        ensure!(
            n <= 32768 && line.last() == Some(&b'\n'),
            "oversized/truncated trusted-parent message"
        );
        let (result, stop) = match serde_json::from_slice::<Input>(&line)? {
            Input::Tick {
                time: now,
                observation,
                answer,
            } => {
                let stop = !observation.active;
                let result = guest.tick(
                    now,
                    observation,
                    answer
                        .map(|a| (a.request, a.output))
                        .as_ref()
                        .map(|(id, p)| (id.as_str(), p.clone())),
                )?;
                time = now;
                (result, stop)
            }
            Input::Shutdown { time: now } => (guest.shutdown(now)?, true),
        };
        serde_json::to_writer(&mut output, &result)?;
        output.write_all(b"\n")?;
        output.flush()?;
        if stop {
            return Ok(());
        }
    }
}
