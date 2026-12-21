//! Hub domain socket integration against the production framing transport.
use super::*;
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn minecraft_hub_registration_presence_turn_and_reconnect() {
    use coglet_hub::{
        app_presence::socket::{DomainSocket, read, write},
        operator::socket::StateLock,
    };
    use std::os::unix::fs::PermissionsExt;
    let root = tempfile::Builder::new()
        .prefix("hub-")
        .tempdir_in("/tmp")
        .unwrap();
    std::fs::set_permissions(root.path(), std::fs::Permissions::from_mode(0o700)).unwrap();
    let lock = StateLock::acquire(root.path()).unwrap();
    let socket_path = root.path().join("domains.sock");
    let socket = DomainSocket::bind(root.path(), &lock).await.unwrap();
    let state_root = tempfile::tempdir().unwrap();
    let state = state_root.path().join("companion");
    // Hold model responses until cancellation commits, so a legitimate planner
    // failure cannot race the admission utterance's one-frame assertion.
    let model = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let model_url = format!("http://{}/v1/chat/completions", model.local_addr().unwrap());
    // Answer the bound greeting through Fast, then return the listener so the
    // unbound planner request below can be held until cancellation.
    let greeting = tokio::spawn(async move {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let (mut request, _) = model.accept().await.unwrap();
        let mut bytes = Vec::new();
        let mut chunk = [0; 8192];
        loop {
            let n = request.read(&mut chunk).await.unwrap();
            assert!(n > 0, "bound greeting request closed before its body");
            bytes.extend_from_slice(&chunk[..n]);
            if let Some(end) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
                let header = String::from_utf8_lossy(&bytes[..end]);
                let length = header
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        name.eq_ignore_ascii_case("content-length")
                            .then(|| value.trim().parse::<usize>().unwrap())
                    })
                    .unwrap();
                if bytes.len() >= end + 4 + length {
                    break;
                }
            }
        }
        let body = json!({"choices":[{"message":{"role":"assistant","content":
            json!({"route":"answer","concierge_reply":"Hello from Pip."}).to_string()
        },"finish_reason":"stop"}],
            "usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}
        })
        .to_string();
        request.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await.unwrap();
        model
    });
    let d = tokio::task::spawn_blocking(move || {
        let init = Command::new(BIN)
            .args(["--init", "--approve-bootstrap"])
            .arg(&state)
            .output()
            .unwrap();
        assert!(
            init.status.success(),
            "{}",
            String::from_utf8_lossy(&init.stderr)
        );
        Daemon::open_hub_model(&state, None, Some(&socket_path), Some(&model_url))
    })
    .await
    .unwrap();
    async fn accept(socket: &DomainSocket) -> tokio::net::UnixStream {
        let mut stream = tokio::time::timeout(Duration::from_secs(20), socket.accept())
            .await
            .unwrap()
            .unwrap();
        let register = read(&mut stream).await.unwrap();
        assert_eq!(register["kind"], "register");
        assert_eq!(register["domain"], "minecraft");
        assert_eq!(register["subscribe_presence"], true);
        assert_eq!(register["catalog"], json!([]));
        assert!(
            register["device"]
                .as_str()
                .unwrap()
                .parse::<iroh::EndpointId>()
                .is_ok()
        );
        for app in [
            "com.mojang.minecraft",
            "pomme-client",
            "java:minecraft-client",
        ] {
            assert!(
                register["match_rules"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|r| r["app_bundle_id"] == app)
            );
        }
        write(
            &mut stream,
            &json!({"kind":"registered","domain":"minecraft"}),
        )
        .await
        .unwrap();
        stream
    }
    let mut stream = accept(&socket).await;
    write(&mut stream, &json!({"kind":"presence","face_present":true,"active_app":"minecraft","present":[],"limit":2,"revision":1})).await.unwrap();
    let url = d.url.clone();
    tokio::task::spawn_blocking(move || {
        let client = reqwest::blocking::Client::new();
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        loop {
            let p: Value = client
                .get(format!("{url}/api/presence"))
                .send()
                .unwrap()
                .json()
                .unwrap();
            if p.to_string().contains("minecraft")
                && p.to_string().contains("\"face_present\":true")
            {
                break;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "Hub presence not projected: {p}"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
    })
    .await
    .unwrap();
    // A bound request must retain its correlated speech and terminator.
    write(&mut stream, &json!({"id":"request-bound","kind":"conversation_turn","turn_id":"hub-bound-turn","text":"Hello Pip","source":"voice"})).await.unwrap();
    let speech = tokio::time::timeout(Duration::from_secs(20), read(&mut stream))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(speech["id"], "request-bound");
    assert_eq!(speech["turn_id"], "hub-bound-turn");
    assert_eq!(speech["kind"], "speech");
    let done = tokio::time::timeout(Duration::from_secs(20), read(&mut stream))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(done["id"], "request-bound");
    assert_eq!(done["turn_id"], "hub-bound-turn");
    assert_eq!(done["kind"], "done");
    let model = tokio::time::timeout(Duration::from_secs(10), greeting)
        .await
        .unwrap()
        .unwrap();

    // A journal without a Hub request exercises the proactive routing path.
    let d = tokio::task::spawn_blocking(move || {
        let reply = d.post(json!({"op":"guest","request":{"id":100,
            "op":"event","guest":"product","event":{
                "source":format!("hub:{}", "e".repeat(64)),
                "kind":"user.request","seq":100,"logical_time":100,
                "correlation_id":"22222222222222222222222222222222",
                "payload":{"intent":"hello", "admission_reply":"Proactive journal utterance."}
            }
        }}));
        assert_eq!(reply["ok"], true, "{reply}");
        d
    })
    .await
    .unwrap();
    // Observe HTTP request bytes before Stop: the planner has passed its
    // paused/epoch checks and is now held on this fixture's response.
    use tokio::io::AsyncReadExt;
    let (mut model_request, _) = tokio::time::timeout(Duration::from_secs(10), model.accept())
        .await
        .unwrap()
        .unwrap();
    let mut request_bytes = [0; 1024];
    let received = tokio::time::timeout(
        Duration::from_secs(10),
        model_request.read(&mut request_bytes),
    )
    .await
    .unwrap()
    .unwrap();
    assert!(received > 0, "planner must dispatch before cancellation");
    let d = tokio::task::spawn_blocking(move || {
        // Cancellation closes the unbound journal turn without emitting speech.
        assert_eq!(
            d.post(json!({"op":"stop","turn":"22222222222222222222222222222222"}))["ok"],
            true
        );
        d
    })
    .await
    .unwrap();
    let proactive = tokio::time::timeout(Duration::from_secs(10), read(&mut stream))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(proactive["kind"], "proactive");
    assert_eq!(proactive["event"]["payload"]["kind"], "speech");
    assert_eq!(
        proactive["event"]["payload"]["text"],
        "Proactive journal utterance."
    );
    assert_eq!(proactive["event"]["payload"]["final_chunk"], true);
    assert!(
        tokio::time::timeout(Duration::from_millis(500), read(&mut stream))
            .await
            .is_err(),
        "one proactive utterance must not produce a second frame (including done/error)"
    );
    let d = tokio::task::spawn_blocking(move || {
        assert_eq!(
            d.post(json!({"op":"pause","turn":"11111111111111111111111111111111"}))["ok"],
            true
        );
        d
    })
    .await
    .unwrap();
    write(&mut stream, &json!({"id":"request-1","kind":"conversation_turn","turn_id":"hub-paused-turn","text":"Hello Pip","source":"voice"})).await.unwrap();
    let frame = tokio::time::timeout(Duration::from_secs(10), read(&mut stream))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(frame["id"], "request-1");
    assert_eq!(frame["kind"], "error");
    assert_eq!(frame["code"], "ConversationError");
    drop(stream);
    drop(socket);
    let socket = DomainSocket::bind(root.path(), &lock).await.unwrap();
    drop(accept(&socket).await);
    tokio::task::spawn_blocking(move || drop(d)).await.unwrap();
}
