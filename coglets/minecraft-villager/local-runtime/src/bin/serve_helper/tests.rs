use super::*;
#[test]
fn private_protocol_rejects_foreign_tokens_and_unknown_fields() {
    let token = "aa".repeat(32);
    assert!(authenticated(br#"{"auth":"wrong","request":{"op":"tick"}}"#, &token).is_err());
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"tick"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_ok()
    );
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"tick","source":"forged"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_err()
    );
    assert!(
        authenticated(
            serde_json::to_string(&json!({"auth":token,"request":{"op":"event"}}))
                .unwrap()
                .as_bytes(),
            &token
        )
        .is_err()
    );
}
#[test]
fn child_motion_never_crosses_command_seat() {
    let config = json!({"owner":"owner","executor":"helper","bodies":[{"body":"h_allay"}]});
    let mut intent = json!({"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","owner":"owner","executor":"helper","payload":{"command":"follow","body":"h_allay"}});
    assert!(menu_only(&intent, &config).is_err());
    intent["payload"]["command"] = json!("menu");
    assert!(menu_only(&intent, &config).is_ok());
    intent["body"] = json!("h_allay");
    assert!(menu_only(&intent, &config).is_err());
}
/// Build guest first from its own cwd. No network or model; genuine production
/// packaging + native signed Stores + WAMR, not a fixture setup/interpreter.
#[tokio::test]
#[ignore = "requires built HELPER_WASM; run explicitly --ignored"]
async fn real_owner_helper_idle_menu_shutdown() {
    let wasm = std::env::var("HELPER_WASM").expect("set HELPER_WASM to real guest artifact");
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../minecraft-helper");
    let temp = tempfile::tempdir().unwrap();
    let source = temp.path().join("helper-source.tar");
    assert!(
        std::process::Command::new("tar")
            .args(["-cf"])
            .arg(&source)
            .arg("-C")
            .arg(&root)
            .args([
                "src",
                "Cargo.toml",
                "Cargo.lock",
                "helper.catalog.v1.json",
                "helper.catalog.v1.sha256",
                "manifest.json",
                "check.sh"
            ])
            .status()
            .unwrap()
            .success()
    );
    let mut router = LocalRouter::provision(&temp.path().join("work"), "h_helper", "owner-seat")
        .await
        .unwrap();
    let config = json!({"owner":router.owner(),"executor":router.executor(),"router":format!("surface:{}",iroh::SecretKey::generate().public()),"player":"p_owner","command_body":"h_helper","command_target":"owner-seat","bodies":[{"body":"h_allay","target":"paper","class":"allay","actuator":format!("coglet:{}",iroh::SecretKey::generate().public())}]});
    let mut guest = HelperGuest::open(
        Path::new(&wasm),
        config.clone(),
        &source,
        &root.join("check.sh"),
        &root.join("manifest.json"),
        temp.path(),
        || router.logical_time(),
    )
    .unwrap();
    let idle = guest
        .tick(
            router.logical_time(),
            "helper.tick",
            &"00".repeat(16),
            json!({}),
        )
        .unwrap();
    assert_eq!(idle["actions"], json!([]));
    let intent = json!({"request":"11".repeat(16),"owner":router.owner(),"executor":router.executor(),"turn":"22".repeat(16),"call":"33".repeat(16),"epoch":1,"deadline":router.logical_time()+30_000_000,"catalog":craftmax_minecraft_surface::HELPER_PIN.trim(),"kind":"minecraft.helper.command","body":"h_helper","target":"owner-seat","payload":{"command":"menu","body":"h_allay"}});
    let result = command(
        &mut guest,
        &mut router,
        &config,
        intent.clone(),
        &"44".repeat(16),
    )
    .await
    .unwrap();
    assert_eq!(result["report"]["status"], "succeeded");
    for field in [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ] {
        assert_eq!(result["report"][field], intent[field]);
    }
    assert_eq!(result["correlation_id"], "44".repeat(16));
    let summary: Value =
        serde_json::from_str(result["report"]["summary"].as_str().unwrap()).unwrap();
    assert_eq!(summary["confirmed_steps"], 0);
    assert!(summary["menu"].as_array().unwrap().contains(&json!("stop")));
    assert!(
        command(&mut guest, &mut router, &config, intent, &"44".repeat(16))
            .await
            .is_err(),
        "native replay must refuse"
    );
    router.fence();
    router.close().await.unwrap();
    let stopped = guest.shutdown(router.logical_time() + 1).unwrap();
    assert_eq!(stopped["stopped"], true);
    println!(
        "real helper evidence: {}",
        json!({"idle":idle["record_hash"],"menu":result,"shutdown":stopped})
    );
}
