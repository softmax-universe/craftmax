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
        Daemon::open_hub(&state, None, Some(&socket_path))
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
