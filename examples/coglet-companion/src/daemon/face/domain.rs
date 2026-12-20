//! Minecraft-specific client of the Hub's public, bounded domain framing.
use super::*;
use coglet_hub::app_presence::socket;
use tokio::net::UnixStream;

fn publish(api: &Api, data: Value) {
    api.face.hub_present.store(
        data["face_present"].as_bool().unwrap_or(false),
        std::sync::atomic::Ordering::SeqCst,
    );
    if let Ok(mut t) = api.telemetry.lock() {
        t.presence = data.clone();
        if let Some(rcon) = &api.rcon {
            rcon.set_external_face(
                t.binding["body"].as_str().or_else(|| t.selected.as_str()),
                api.face.is_face_present(),
            );
        }
    }
    let _ = api
        .events
        .send(json!({"type":"presence.changed","data":data}));
}

pub(super) fn spawn(api: Api, path: String) {
    tokio::spawn(async move {
        let mut delay = Duration::from_millis(100);
        loop {
            let _ = connection(&api, &path).await;
            if let Ok(mut sender) = api.face.domain.lock() {
                *sender = None;
            }
            if let Ok(mut binding) = api.face.binding.lock() {
                *binding = None;
            }
            if let Ok(mut request) = api.face.domain_request.lock() {
                *request = None;
            }
            // A disconnected transport cannot attest that a Face remains present.
            publish(&api, json!({"face_present":false,"connected":false}));
            tokio::time::sleep(delay).await;
            delay = (delay * 2).min(Duration::from_secs(5));
        }
    });
}

async fn replace_request(face: &Face, turn: &str, id: String) {
    // End a displaced request while its original id is still bound.
    let previous = face
        .domain_request
        .lock()
        .ok()
        .and_then(|r| r.as_ref().map(|(t, _)| t.clone()));
    if let Some(previous) = previous {
        face.finish(&previous, false).await;
        if let Ok(mut binding) = face.binding.lock() {
            *binding = None;
        }
    }
    if let Ok(mut current) = face.domain_request.lock() {
        *current = Some((turn.to_owned(), id));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn overlapping_turn_terminates_original_request_before_rebinding() {
        let face = Face::default();
        let (tx, mut rx) = mpsc::channel(32);
        *face.domain.lock().unwrap() = Some(tx);
        replace_request(&face, "first", "request-1".into()).await;
        replace_request(&face, "second", "request-2".into()).await;
        let displaced = rx.recv().await.unwrap();
        assert_eq!(displaced["id"], "request-1");
        assert_eq!(displaced["turn_id"], "first");
        assert_eq!(displaced["kind"], "error");
        face.finish("second", true).await;
        let done = rx.recv().await.unwrap();
        assert_eq!(done["id"], "request-2");
        assert_eq!(done["kind"], "done");
    }

    #[tokio::test]
    async fn saturated_terminal_queue_signals_connection_failure() {
        let face = Face::default();
        let (tx, _rx) = mpsc::channel(1);
        tx.try_send(json!({"kind":"speech"})).unwrap();
        *face.domain.lock().unwrap() = Some(tx);
        replace_request(&face, "turn", "request".into()).await;
        face.finish("turn", true).await;
        tokio::time::timeout(Duration::from_millis(100), face.domain_overflow.notified())
            .await
            .expect("full queue must close the connection, not strand the request");
    }
}

async fn connection(api: &Api, path: &str) -> std::io::Result<()> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    let meta = std::fs::symlink_metadata(path)?;
    if !meta.file_type().is_socket() || meta.mode() & 0o777 != 0o600 {
        return Err(std::io::Error::other("Hub socket must be private (0600)"));
    }
    let mut stream =
        tokio::time::timeout(Duration::from_secs(5), UnixStream::connect(path)).await??;
    if stream.peer_cred()?.uid() != meta.uid() {
        return Err(std::io::Error::other("Hub socket owner mismatch"));
    }
    // The bridge derives Minecraft's coglet identity and M/Minecraft badge from
    // the domain; Register denies unknown fields (no coglet/badge wire fields).
    let device = iroh::SecretKey::from_bytes(&[77; 32]).public().to_string();
    socket::write(
        &mut stream,
        &json!({"kind":"register","domain":"minecraft",
        "device":device,"match_rules":[
            {"app_bundle_id":"com.mojang.minecraft"},
            {"app_bundle_id":"pomme-client"},
            {"app_bundle_id":"java:minecraft-client"}],
        "catalog":[],"subscribe_presence":true}),
    )
    .await?;
    let ack = tokio::time::timeout(Duration::from_secs(5), socket::read(&mut stream)).await??;
    if ack["kind"] != "registered" || ack["domain"] != "minecraft" {
        return Err(std::io::Error::other("Hub rejected Minecraft registration"));
    }
    let (mut reader, mut writer) = stream.into_split();
    let (tx, mut outbound) = mpsc::channel::<Value>(32);
    let (incoming, mut frames) = mpsc::channel(32);
    // Never cancel a partially read length-prefixed frame in select!.
    let reader_task = tokio::spawn(async move {
        loop {
            let frame = socket::read(&mut reader).await;
            let failed = frame.is_err();
            if incoming.send(frame).await.is_err() || failed {
                break;
            }
        }
    });
    struct Reader(tokio::task::JoinHandle<()>);
    impl Drop for Reader {
        fn drop(&mut self) {
            self.0.abort();
        }
    }
    let _reader = Reader(reader_task);
    if let Ok(mut sender) = api.face.domain.lock() {
        *sender = Some(tx);
    }
    let mut events = api.events.subscribe();
    let mut admissions = tokio::task::JoinSet::new();
    let mut tick = tokio::time::interval(Duration::from_secs(1));
    loop {
        tokio::select! {
            _ = api.face.domain_overflow.notified() => return Err(std::io::Error::other("outbound queue overflow")),
            Some(_) = admissions.join_next(), if !admissions.is_empty() => (),
            frame = frames.recv() => {
                let frame = frame.ok_or_else(|| std::io::Error::other("Hub closed"))??;
                match frame["kind"].as_str() {
                    Some("presence") => publish(api, frame),
                    Some("conversation_turn") => {
                        let id = frame["id"].as_str().ok_or_else(|| std::io::Error::other("missing request id"))?.to_owned();
                        let turn = frame["turn_id"].as_str().ok_or_else(|| std::io::Error::other("missing turn id"))?.to_owned();
                        let text = frame["text"].as_str().filter(|t| !t.trim().is_empty() && t.len() <= 4096)
                            .ok_or_else(|| std::io::Error::other("invalid turn text"))?.to_owned();
                        let a = api.clone();
                        if admissions.len() >= 32 { return Err(std::io::Error::other("admission overflow")); }
                        admissions.spawn(async move {
                            let _admission = a.face.admission.lock().await;
                            replace_request(&a.face, &turn, id).await;
                            if a.paused.load(std::sync::atomic::Ordering::SeqCst) {
                                refuse(&a.face, &turn).await;
                            } else {
                                admit(&a, turn, text).await;
                            }
                        });
                    }
                    _ => (),
                }
            }
            frame = outbound.recv() => socket::write(&mut writer, &frame.ok_or_else(|| std::io::Error::other("writer closed"))?).await?,
            event = events.recv() => match event {
                Ok(v) if v["type"] == "event" => {
                    let journal = &v["data"]["committed"]["journal"];
                    if !journal.is_null() { on_journal(&api.face, journal).await; }
                }
                Ok(_) => (),
                Err(broadcast::error::RecvError::Lagged(_)) => return Err(std::io::Error::other("journal stream lagged")),
                Err(broadcast::error::RecvError::Closed) => return Ok(()),
            },
            _ = tick.tick() => {
                let idle = api.face.binding.lock().ok().and_then(|mut b| {
                    let due = b.as_ref().is_some_and(|b| b.last_speech_at.is_some_and(|t| t.elapsed() >= IDLE));
                    due.then(|| b.take()).flatten().map(|b| b.face_turn_id)
                });
                if let Some(turn) = idle { api.face.finish(&turn, true).await; }
            }
        }
    }
}
