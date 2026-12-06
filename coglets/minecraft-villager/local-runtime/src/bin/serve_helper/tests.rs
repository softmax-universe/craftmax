use super::*;
#[tokio::test]
async fn physical_links_are_independent_native_principals_and_exact_scopes() {
    let temp = tempfile::tempdir().unwrap();
    let mut seat = LocalRouter::provision(&temp.path().join("seat"), "h_helper", "owner-seat")
        .await
        .unwrap();
    let mut allay = seat
        .provision_child(&temp.path().join("allay"), "h_allay", "paper")
        .await
        .unwrap();
    let golem = seat
        .provision_child(&temp.path().join("golem"), "h_golem", "paper")
        .await
        .unwrap();
    assert_eq!(allay.owner(), seat.executor());
    assert_eq!(golem.owner(), seat.executor());
    assert_ne!(allay.executor(), golem.executor());
    assert_ne!(allay.executor(), seat.executor());
    let intent = json!({"request":"51".repeat(16),"owner":allay.owner(),"executor":allay.executor(),"turn":"52".repeat(16),"call":"53".repeat(16),"epoch":1,"deadline":seat.logical_time()+30_000_000,"catalog":craftmax_minecraft_surface::HELPER_PIN.trim(),"kind":"minecraft.helper.query","body":"h_allay","target":"paper","payload":{"what":"inventory"}});
    assert!(
        seat.assign(&intent).await.is_err(),
        "physical work cannot cross command seat"
    );
    let mut foreign = intent.clone();
    foreign["body"] = json!("h_golem");
    assert!(
        allay.assign(&foreign).await.is_err(),
        "body pin is authoritative"
    );
    let assigned = allay.assign(&intent).await.unwrap();
    assert_eq!(assigned, intent);
    let mut report: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_string(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    report["status"] = json!("failed");
    report["summary"] = json!("Explicit test refusal; no Paper actuator exercised");
    report["error"] = json!({"code":"unavailable","message":"test refusal","retryable":false});
    let mut forged = report.clone();
    forged["executor"] = json!(golem.executor());
    assert!(allay.complete(&forged).await.is_err());
    assert_eq!(allay.complete(&report).await.unwrap(), report);
    assert!(
        allay.complete(&report).await.is_err(),
        "terminal receipt replay refused"
    );
    let mut cancelled = intent.clone();
    cancelled["request"] = json!("61".repeat(16));
    cancelled["call"] = json!("62".repeat(16));
    cancelled["deadline"] = json!(seat.logical_time() + 5_000_000);
    let retired_deadline = cancelled["deadline"].as_u64().unwrap();
    let assigned = allay.assign(&cancelled).await.unwrap();
    let cancel: Value = [
        "request", "owner", "executor", "turn", "call", "epoch", "deadline",
    ]
    .iter()
    .map(|k| ((*k).to_string(), assigned[*k].clone()))
    .collect::<serde_json::Map<_, _>>()
    .into();
    assert_eq!(allay.cancel(&cancel).await.unwrap(), cancel);
    let mut forbidden = cancel;
    forbidden["status"] = json!("succeeded");
    forbidden["summary"] = json!("Deliberate hostile late-success test, not an actuator receipt");
    assert!(
        allay.complete(&forbidden).await.is_err(),
        "cancelled child cannot publish success"
    );
    assert!(
        allay.current() && !allay.pending_expired(),
        "delivered cancellation retired active custody; rejected late receipt cannot revive it"
    );
    tokio::time::sleep(std::time::Duration::from_micros(
        retired_deadline.saturating_sub(seat.logical_time()) + 10_000,
    ))
    .await;
    assert!(allay.current() && !allay.pending_expired());
    // All eight active slots can be reused; cancelled IDs remain in the native
    // ledger and must never be accepted as fresh work.
    for n in 0..8 {
        let mut fresh = intent.clone();
        fresh["request"] = json!(format!("{:032x}", 1000 + n));
        fresh["deadline"] = json!(seat.logical_time() + 30_000_000);
        allay.assign(&fresh).await.unwrap();
    }
    allay.close().await.unwrap();
    seat.close().await.unwrap();
}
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
    assert!(validate_command(&intent, &config).is_ok());
    intent["payload"]["command"] = json!("menu");
    assert!(validate_command(&intent, &config).is_ok());
    intent["body"] = json!("h_allay");
    assert!(validate_command(&intent, &config).is_err());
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
    let mut config = json!({"owner":router.owner(),"executor":router.executor(),"router":format!("surface:{}",iroh::SecretKey::generate().public()),"player":"p_owner","command_body":"h_helper","command_target":"owner-seat","bodies":[{"body":"h_allay","target":"paper","class":"allay","actuator":format!("coglet:{}",iroh::SecretKey::generate().public())}]});
    let mut links = PhysicalLinks::provision(temp.path(), &router, &mut config)
        .await
        .unwrap();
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
        &mut links,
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
        command(
            &mut guest,
            &mut router,
            &mut links,
            &config,
            intent,
            &"44".repeat(16)
        )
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
