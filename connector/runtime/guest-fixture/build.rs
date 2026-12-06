use serde_json::json;
use std::{env, fs, path::PathBuf, process::Command};
fn main() {
    let coglet =
        PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../../../../coglet");
    let git = |args: &[&str]| {
        let output = Command::new("git")
            .arg("-C")
            .arg(&coglet)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "pinned sibling coglet checkout required"
        );
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    };
    assert_eq!(
        git(&["rev-parse", "HEAD"]),
        "5d15d6c7859727530f8327a4333ed0cd7e8df955"
    );
    assert!(
        git(&["status", "--porcelain", "--untracked-files=no"]).is_empty(),
        "clean coglet required"
    );
    println!(
        "cargo:rerun-if-changed={}",
        coglet.join(".git/HEAD").display()
    );
    println!("cargo:rerun-if-changed=guest.rs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let c = format!("coglet:{}", "1".repeat(64));
    let mut constants = String::new();
    for (name, id, op, args) in [
        (
            "DIG",
            "a".repeat(32),
            "mc.dig",
            json!({"x":4,"y":78,"z":0,"expectedBlock":"minecraft:dirt"}),
        ),
        (
            "PLACE",
            "b".repeat(32),
            "mc.place",
            json!({"x":4,"y":78,"z":2,"block":"minecraft:dirt","face":"top"}),
        ),
    ] {
        let action = json!({"coglet":c,"id":id,"capability":op,"args":args,"deadline":u64::MAX,"correlation_id":id});
        let raw = coglet_types::encode_typed("common::action", &action).unwrap();
        constants += &format!("const {name}: &[u8] = &{raw:?};\n");
    }
    fs::write(out.join("actions.rs"), constants).unwrap();
    let status = Command::new(env::var_os("RUSTC").unwrap())
        .args([
            "guest.rs",
            "--edition=2024",
            "--crate-type=cdylib",
            "--target=wasm32-unknown-unknown",
            "-C",
            "opt-level=z",
            "-C",
            "strip=symbols",
            "-C",
            "panic=abort",
            "-C",
            "link-arg=-zstack-size=16384",
            "-C",
            "link-arg=--initial-memory=196608",
            "-C",
            "link-arg=--max-memory=262144",
            "-o",
        ])
        .arg(out.join("guest.wasm"))
        .env("OUT_DIR", &out)
        .status()
        .unwrap();
    assert!(
        status.success(),
        "real guest compilation failed; install wasm32-unknown-unknown target"
    );
}
