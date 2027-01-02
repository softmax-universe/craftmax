//! Real loopback handshakes against the standalone Face host; no model or TTS.
use super::*;
use coglet_proto::conversation::Conversation;
use iroh::{Endpoint, endpoint::presets};

async fn negotiated(offer: &[u32]) -> u32 {
    let dir = tempfile::tempdir().unwrap();
    let device = Endpoint::builder(presets::Minimal)
        .clear_ip_transports()
        .bind_addr("127.0.0.1:0".parse::<SocketAddr>().unwrap())
        .unwrap()
        .bind()
        .await
        .unwrap();
    let host = bind_host(FacePresenceConfig {
        secret_key: iroh::SecretKey::generate(),
        bind_addr: "127.0.0.1:0".parse().unwrap(),
        paired_device: device.id(),
        store_path: dir.path().join("face-presence.db"),
        face_coglet: coglet_hub::face_presence::DEFAULT_FACE_COGLET_ID.into(),
        tts: None,
    })
    .await
    .unwrap();
    let conversation = Conversation::connect_offering(&device, host.endpoint().addr(), offer)
        .await
        .unwrap();
    conversation.version
}

// Speech audio is sent at v2 or higher only.
#[tokio::test]
async fn current_softmax_app_offer_without_v2_still_gets_speech() {
    // Softmax.app rc44 to rc46.
    assert_eq!(negotiated(&[1, 3, 4, 5, 6, 7, 9, 10]).await, 3);
}

#[tokio::test]
async fn an_older_helper_that_stops_at_v2_keeps_v2() {
    assert_eq!(negotiated(&[1, 2]).await, 2);
}
