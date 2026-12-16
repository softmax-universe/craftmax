use craftmax_minecraft_villager::{Observation, Said};
use craftmax_village_local_runtime::{LocalGuest, package};
use serde_json::{Value, json};
use std::{fs, path::Path};

fn config(n: usize) -> Value {
    let name = ["tavi", "mira", "ada", "cora", "oren"][n];
    let mut c: Value =
        serde_json::from_str(&fs::read_to_string(format!("../personas/{name}.json")).unwrap())
            .unwrap();
    c["coglet"] = json!(format!("coglet:{:064x}", n + 1));
    c["executor"] = json!(format!("coglet:{:064x}", n + 101));
    c["surface"] = json!(format!("surface:{:064x}", 201));
    c["llm_sender"] = json!(format!("hub:{:064x}", 301));
    c["body"] = json!(format!("h_{name}"));
    c["route"] = json!("recorded-local-demo");
    c["target"] = json!("owned-paper");
    c
}
fn observation(sequence: u64, speaker: Option<&str>) -> Observation {
    Observation {
        sequence,
        voice: None,
        active: true,
        nearby: speaker.map(str::to_owned),
        click: None,
        said: speaker.map(|s| Said {
            request: format!("{sequence:032x}"),
            speaker: s.into(),
            line: "agree".into(),
        }),
    }
}
/// The guest Wasm built by check.py (package-local target dir) or by the workspace CI
/// (`CRAFTMAX_VILLAGER_WASM`, workspace-root target dir).
fn guest_wasm() -> std::path::PathBuf {
    std::env::var_os("CRAFTMAX_VILLAGER_WASM")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            Path::new("../target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm").to_path_buf()
        })
}
#[test]
fn genuine_package_five_durable_native_guests_replay_and_terminal_shutdown() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path();
    let source = dir.join("source.snapshot");
    let recipe = dir.join("recipe.txt");
    let policy = dir.join("policy.txt");
    // Real bytes, not historical fixture build records or invented input hashes.
    fs::write(&source, include_bytes!("../../src/lib.rs")).unwrap();
    fs::write(&recipe, b"cargo build --locked --release --target wasm32-wasip1; Coglet local build R3 canonicalization").unwrap();
    fs::write(
        &policy,
        b"ABI 1.0; WAMR 2.4.3 cumulative fuel; local demo only; finite reviewed village dialogue",
    )
    .unwrap();
    let wasm = guest_wasm();
    let wasm = wasm.as_path();
    assert!(wasm.is_file(), "build the actual guest first");
    let mut guests = vec![];
    for n in 0..5 {
        let c = config(n);
        let cfg = dir.join(format!("{n}.json"));
        fs::write(&cfg, serde_json::to_vec(&c).unwrap()).unwrap();
        let package_dir = dir.join(format!("package-{n}"));
        let built = package(wasm, &cfg, &source, &recipe, &policy, &package_dir).unwrap();
        assert_eq!(built["signed"], false);
        let provenance = coglet_types::decode(
            "hub-build-record",
            &fs::read(package_dir.join("provenance.cbor")).unwrap(),
        )
        .unwrap();
        let p: Value = provenance.deserialized().unwrap();
        assert_eq!(p["version"], "2.0");
        assert_eq!(
            p["source_tree"],
            coglet_runtime::digest(&fs::read(&source).unwrap())
        );
        assert_eq!(
            p["original_sha256"],
            coglet_runtime::digest(&fs::read(wasm).unwrap())
        );
        assert_eq!(
            p["rewritten_sha256"],
            coglet_runtime::digest(&fs::read(package_dir.join("step.wasm")).unwrap())
        );
        assert!(package(wasm, &cfg, &source, &recipe, &policy, &package_dir).is_err());
        let wal = dir.join(format!("{n}.wal"));
        let guest = LocalGuest::open(&package_dir, &wal, &format!("{:032x}", n + 1)).unwrap();
        assert!(LocalGuest::open(&package_dir, &wal, &format!("{:032x}", n + 1)).is_err());
        guests.push(guest);
    }
    for (n, guest) in guests.iter_mut().enumerate() {
        let speaker = ["h_mira", "h_ada", "h_cora", "h_oren", "h_tavi"][n];
        let first = guest
            .tick(1_000_000, observation(0, Some(speaker)), None)
            .unwrap();
        let request = first["llm_requests"][0].clone();
        let request_id = request["id"].as_str().expect("actual native llm call");
        let before = guest.records().len();
        assert!(
            guest
                .tick(2_000_000, observation(1, None), Some(("wrong", json!({}))))
                .is_err()
        );
        assert_eq!(
            guest.records().len(),
            before,
            "wrong reply must not mutate native WAL"
        );
        let next = guest
            .tick(
                2_000_000,
                observation(1, None),
                Some((request_id, json!({"landmark":n,"line":null}))),
            )
            .unwrap();
        assert!(
            next["actions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|a| a["args"]["kind"] == "minecraft.villager.move")
        );
        assert!(guest.tick(2_000_000, observation(2, None), None).is_err());
        let records = guest.records();
        let raw = hex::decode(
            records.last().unwrap()["output_files"]["/data/memory-state.json"]
                .as_str()
                .unwrap(),
        )
        .unwrap();
        let memory: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(
            memory["records"][0]["provenance"]["owner_principal"],
            config(n)["coglet"]
        );
        assert_eq!(memory["records"][0]["text"], format!("{speaker} agree"));
        assert!(
            guest.shutdown(3_000_000).unwrap()["stopped"]
                .as_bool()
                .unwrap()
        );
        assert!(guest.tick(4_000_000, observation(2, None), None).is_err());
        let traces = guest.export_segments().unwrap();
        assert_eq!(traces.len(), 2);
        for trace in traces {
            assert_eq!(
                coglet_cli::replay(&dir.join(format!("package-{n}")), &trace).unwrap()["replayed"],
                true
            );
        }
    }
    // Exercise the real executable's parent/child framing, not only its library.
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let tick =
        json!({"op":"tick","time":1_000_000,"observation":observation(0,None),"answer":null});
    let run_child = |name: &str, input: Vec<u8>| {
        let mut child = Command::new(env!("CARGO_BIN_EXE_craftmax-village-local-runtime"))
            .args([
                "serve-local-demo",
                dir.join("package-0").to_str().unwrap(),
                dir.join(name).to_str().unwrap(),
                "abcdef0123456789abcdef0123456789",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&input).unwrap();
        child.wait_with_output().unwrap()
    };
    let output = run_child(
        "stdio.wal",
        format!("{tick}\n{}\n", json!({"op":"shutdown","time":2_000_000})).into_bytes(),
    );
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let rows: Vec<Value> = String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(|s| serde_json::from_str(s).unwrap())
        .collect();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0]["llm_requests"].as_array().unwrap().len(), 1);
    assert_eq!(rows[1]["stopped"], true);
    let mut inactive = tick.clone();
    inactive["observation"]["active"] = json!(false);
    let output = run_child("inactive.wal", format!("{inactive}\n").into_bytes());
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let row: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(row["stopped"], true);
    let mut oversized = format!("{tick}\n").into_bytes();
    oversized.extend(vec![b' '; 32769]);
    oversized.push(b'\n');
    let output = run_child("oversized.wal", oversized);
    assert!(!output.status.success());
    assert_eq!(String::from_utf8(output.stdout).unwrap().lines().count(), 1);
}
