//! Runtime-owned Face presence and voice: embeds `FacePresenceHost` (QUIC `Conversation`
//! v1 to v3) and `PcmSynthesizer`. Flightdeck never touches this path; it only observes
//! `presence.changed`. `GET /api/presence`, `POST /api/presence/probe`, `POST /api/voice/tts`.
use super::*;
use axum::{body::Body, http::header};
use coglet_hub::face_presence::{
    FaceHandle, FaceInbound, FacePresenceConfig, FacePresenceError, FacePresenceHost,
    FacePresenceSnapshot, FaceTts, load_or_create_identity,
};
use coglet_llm::pcm_synthesizer::{PcmSynthesizer, PcmSynthesizerConfig};
use coglet_proto::conversation::{Mood, OFFER_V3};
use std::{
    sync::{Arc, Mutex},
    time::Instant,
};

#[cfg(unix)]
mod domain;
#[cfg(test)]
mod offer_tests;
#[cfg(test)]
mod step_tests;
mod steps;
#[cfg(test)]
mod turn_tests;

pub(crate) use steps::is_code;

const IDLE: Duration = Duration::from_secs(25);

struct ActiveFaceTurn {
    correlation_id: String,
    face_turn_id: String,
    emitted_any: bool,
    last_speech_at: Option<Instant>,
    /// `step` frames sent for this turn.
    steps: u8,
}
#[derive(Clone, Default)]
pub(crate) struct Face {
    handle: Option<FaceHandle>,
    domain: Arc<Mutex<Option<mpsc::Sender<Value>>>>,
    domain_overflow: Arc<tokio::sync::Notify>,
    hub_mode: bool,
    /// Only a Hub that knows `step` frames may get them: older ones fail the turn.
    hub_steps: bool,
    hub_present: Arc<std::sync::atomic::AtomicBool>,
    domain_request: Arc<Mutex<Option<(String, String)>>>,
    binding: Arc<Mutex<Option<ActiveFaceTurn>>>,
    /// Serializes turn admission so rapid `FaceInbound::Turn`s cannot race the active
    /// correlation or overwrite `binding` before `api.submit` commits.
    admission: Arc<tokio::sync::Mutex<()>>,
}

pub(super) fn spawn_domain(api: Api) {
    #[cfg(unix)]
    if api.face.hub_mode {
        if let Some(path) = non_empty_env("COGLET_HUB_DOMAINS_SOCK") {
            domain::spawn(api, path);
        }
    }
}
impl Face {
    async fn send_domain(&self, turn: &str, mut frame: Value) -> bool {
        let request = self.domain_request.lock().ok();
        let open = request.as_ref().and_then(|r| r.as_ref());
        // `request` stays locked until the frame is queued.
        if let Some((t, id)) = open.filter(|(t, _)| t == turn) {
            frame["id"] = json!(id);
            frame["turn_id"] = json!(t);
        } else {
            // Proactive messages use the Hub's durable event routing path.
            if frame["kind"] == "speech" {
                frame["final_chunk"] = json!(true);
            }
            frame = json!({"kind":"proactive","event":{
                "kind":"minecraft.update","seq":1,"logical_time":1,
                "correlation_id":hex::encode(&iroh::SecretKey::generate().to_bytes()[..16]),
                "payload":frame}});
        }
        let sender = self.domain.lock().ok().and_then(|s| s.clone());
        let sent = sender.is_some_and(|s| s.try_send(frame).is_ok());
        if !sent {
            // The socket loop must fail closed rather than strand a Hub request.
            self.domain_overflow.notify_one();
        }
        sent
    }
    async fn speak(
        &self,
        turn: &str,
        text: &str,
        final_chunk: bool,
    ) -> std::result::Result<bool, FacePresenceError> {
        if let Some(h) = &self.handle {
            return h.speak(turn, text, final_chunk).await;
        }
        Ok(self
            .send_domain(
                turn,
                json!({"kind":"speech","text":text,"final_chunk":final_chunk}),
            )
            .await)
    }
    async fn mood(&self, turn: &str, mood: Mood) -> std::result::Result<bool, FacePresenceError> {
        if let Some(h) = &self.handle {
            return h.mood(turn, mood).await;
        }
        Ok(self.send_domain(turn, json!({"kind":"mood","mood":{"name":mood.name,"intensity":mood.intensity,"duration_ms":mood.duration_ms}})).await)
    }
    async fn finish(&self, turn: &str, ok: bool) {
        // Held until the terminal frame is queued.
        let Ok(mut request) = self.domain_request.lock() else {
            return;
        };
        if let Some((t, id)) = request.take_if(|(t, _)| t == turn) {
            let frame = json!({
                "id": id,
                "turn_id": t,
                "kind": if ok { "done" } else { "error" },
                "code": "ConversationError",
            });
            let sender = self.domain.lock().ok().and_then(|s| s.clone());
            if !sender.is_some_and(|s| s.try_send(frame).is_ok()) {
                self.domain_overflow.notify_one();
            }
        }
    }
    async fn finish_turn(&self, turn: &str) -> std::result::Result<bool, FacePresenceError> {
        if let Some(h) = &self.handle {
            return h.finish_turn(turn).await;
        }
        self.finish(turn, true).await;
        Ok(true)
    }
    async fn fail_turn(&self, turn: &str) -> std::result::Result<bool, FacePresenceError> {
        if let Some(h) = &self.handle {
            return h.fail_turn(turn).await;
        }
        self.finish(turn, false).await;
        Ok(true)
    }
    fn is_face_present(&self) -> bool {
        self.handle
            .as_ref()
            .is_some_and(FaceHandle::is_face_present)
            || self.hub_present.load(std::sync::atomic::Ordering::SeqCst)
    }
}

/// Speech audio needs `Conversation` v2 or higher. Current Softmax.app offers v1 and v3
/// upwards but not v2, so the host accepts up to v3. A v3 helper may send
/// `ForegroundChanged` (the app in use); `spawn` discards it.
async fn bind_host(
    config: FacePresenceConfig,
) -> std::result::Result<FacePresenceHost, FacePresenceError> {
    FacePresenceHost::bind_with_versions(config, &OFFER_V3).await
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}
/// Mirrors `settings.rs` / `pcm.rs`: a custom model endpoint never receives
/// `CRAFTMAX_MODEL_KEY` via the default OpenAI TTS URL.
fn tts_config_and_secret() -> Option<(String, String)> {
    let model_key = non_empty_env("CRAFTMAX_MODEL_KEY");
    let openai_key = non_empty_env("OPENAI_API_KEY");
    if let Some(endpoint) = non_empty_env("VOICE_TTS_ENDPOINT") {
        return Some((endpoint, model_key.or(openai_key)?));
    }
    let custom = non_empty_env("CRAFTMAX_MODEL_URL").is_some()
        || non_empty_env("OPENAI_BASE_URL")
            .is_some_and(|b| !b.starts_with("https://api.openai.com"));
    let key = if custom {
        openai_key
    } else {
        model_key.or(openai_key)
    }?;
    Some(("https://api.openai.com/v1/audio/speech".into(), key))
}
/// Wire type of the 24 kHz mono stream that `PcmSynthesizer` returns.
const PCM_CONTENT_TYPE: &str = "audio/pcm;rate=24000;channels=1;format=s16le";

/// `PcmSynthesizerConfig` accepts only `[A-Za-z0-9-._/]{1,128}` model and voice tokens.
fn tts_token(name: &str) -> Option<String> {
    non_empty_env(name).filter(|s| {
        s.len() <= 128
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._/".contains(&b))
    })
}
/// `VOICE_TTS_SPEED` as a float, clamped to `0.5..=2.0` and mapped to `500..=2000`.
fn tts_speed_milli(raw: &str) -> Option<u32> {
    let speed: f64 = raw.trim().parse().ok().filter(|s: &f64| s.is_finite())?;
    Some((speed.clamp(0.5, 2.0) * 1000.0).round() as u32)
}
fn tts_config() -> Option<PcmSynthesizerConfig> {
    tts_config_and_secret().map(|(endpoint, _)| {
        let mut config = PcmSynthesizerConfig::new(endpoint, "face-tts");
        // Invalid overrides fall back to the defaults so valid default TTS never breaks.
        if let Some(model) = tts_token("VOICE_TTS_MODEL") {
            config.model = model;
        }
        if let Some(voice) = tts_token("VOICE_TTS_VOICE") {
            config.voice = voice;
        }
        if let Some(speed) = non_empty_env("VOICE_TTS_SPEED").and_then(|s| tts_speed_milli(&s)) {
            config.speed_milli = speed;
        }
        config
    })
}
/// `SOFTMAX_FACE_NAME` (Softmax.app `HubPairing.name`: non-empty, <= 128 chars, no control chars).
fn face_name() -> String {
    non_empty_env("SOFTMAX_FACE_NAME")
        .filter(|n| n.chars().count() <= 128 && !n.chars().any(char::is_control))
        .unwrap_or_else(|| "CraftMax Companion".into())
}
pub(crate) fn sync_hud(api: &Api) {
    if let (Some(rcon), Ok(t)) = (&api.rcon, api.telemetry.lock()) {
        let body = t.binding["body"].as_str().or_else(|| t.selected.as_str());
        rcon.set_external_face(body, api.face.is_face_present());
    }
}

fn snapshot_json(s: &FacePresenceSnapshot) -> Value {
    json!({"cogent":s.cogent,"attention":s.attention,"present":s.present,"limit":s.limit,"revision":s.revision,"face_present":s.face_present})
}

/// Starts the host when `SOFTMAX_DEVICE_ID` is set; returns the inbound turn stream.
pub(super) async fn start(
    root: &std::path::Path,
    telemetry: &crate::telemetry::Shared,
    events: &broadcast::Sender<Value>,
    rcon: Option<crate::rcon::RconHud>,
) -> Result<(
    Face,
    Option<(FacePresenceHost, mpsc::Receiver<FaceInbound>)>,
)> {
    if non_empty_env("COGLET_HUB_DOMAINS_SOCK").is_some() {
        return Ok((
            Face {
                hub_mode: true,
                hub_steps: steps::enabled(),
                ..Face::default()
            },
            None,
        ));
    }
    let Some(device) = non_empty_env("SOFTMAX_DEVICE_ID") else {
        return Ok((Face::default(), None));
    };
    let bytes: [u8; 32] = (device.len() == 64
        && device
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
    .then(|| hex::decode(&device).ok())
    .flatten()
    .and_then(|b| b.try_into().ok())
    .ok_or("SOFTMAX_DEVICE_ID must be 64 lowercase hex characters")?;
    let paired_device = iroh::EndpointId::from_bytes(&bytes).map_err(|e| e.to_string())?;
    let key_path = non_empty_env("SOFTMAX_FACE_KEY_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| root.join("face-host.key"));
    let bind_addr: SocketAddr = non_empty_env("SOFTMAX_FACE_BIND")
        .unwrap_or_else(|| "127.0.0.1:0".into())
        .parse()
        .map_err(|_| "invalid SOFTMAX_FACE_BIND")?;
    let tts = match tts_config() {
        Some(config) => Some(
            FaceTts::new(
                config,
                Arc::new(|_| {
                    tts_config_and_secret()
                        .map(|(_, k)| k)
                        .ok_or_else(|| "tts secret unavailable".to_string())
                }),
            )
            .map_err(|e| e.to_string())?,
        ),
        None => None,
    };
    let mut host = bind_host(FacePresenceConfig {
        secret_key: load_or_create_identity(&key_path).map_err(|e| e.to_string())?,
        bind_addr,
        paired_device,
        store_path: root.join("face-presence.db"),
        face_coglet: coglet_hub::face_presence::DEFAULT_FACE_COGLET_ID.into(),
        tts,
    })
    .await
    .map_err(|e| e.to_string())?;
    let handle = host.handle();
    let pairing = host.pairing();
    let inbound = host.take_inbound().ok_or("face inbound unavailable")?;
    if let Ok(mut t) = telemetry.lock() {
        t.face_pairing = json!({"name":face_name(),"hub":pairing.hub,"device":pairing.device,"addresses":pairing.addresses});
        t.presence = snapshot_json(&handle.presence_snapshot());
    }
    // `presence.changed` mirrors `fabric.event`: broadcast only, never retained.
    let (mut rx, tel, ev) = (
        host.service().subscribe(),
        telemetry.clone(),
        events.clone(),
    );
    tokio::spawn(async move {
        while let Ok(snapshot) = rx.recv().await {
            let data = snapshot_json(&snapshot);
            if let Ok(mut t) = tel.lock() {
                t.presence = data.clone();
                if let Some(rcon) = &rcon {
                    rcon.set_external_face(
                        t.binding["body"].as_str().or_else(|| t.selected.as_str()),
                        snapshot.face_present,
                    );
                }
            }
            let _ = ev.send(json!({"type":"presence.changed","data":data}));
        }
    });
    Ok((
        Face {
            handle: Some(handle),
            binding: Default::default(),
            admission: Default::default(),
            domain: Default::default(),
            domain_overflow: Default::default(),
            hub_mode: false,
            hub_steps: false,
            hub_present: Default::default(),
            domain_request: Default::default(),
        },
        Some((host, inbound)),
    ))
}

fn bound_to(face: &Face, t: &str) -> bool {
    face.binding
        .lock()
        .ok()
        .is_some_and(|b| b.as_ref().is_some_and(|b| b.face_turn_id == t))
}
fn bind(face: &Face, correlation_id: &str, turn: &str, emitted: bool) {
    if let Ok(mut b) = face.binding.lock() {
        *b = Some(ActiveFaceTurn {
            correlation_id: correlation_id.into(),
            face_turn_id: turn.into(),
            emitted_any: emitted,
            last_speech_at: emitted.then(Instant::now),
            steps: 0,
        });
    }
}
async fn refuse(face: &Face, turn: &str) {
    if face.hub_mode {
        face.finish(turn, false).await;
    }
    if bound_to(face, turn) {
        if let Ok(mut b) = face.binding.lock() {
            *b = None;
        }
    }
    if let Some(h) = &face.handle {
        let _ = h.fail_turn(turn).await;
    }
}

/// Serialized admission: bind before `submit`, since journals publish before replies.
async fn admit(api: &Api, t_in: String, text: String) {
    let face = &api.face;
    let active = api.telemetry.lock().ok().and_then(|t| {
        t.product["active"]["correlation"]
            .as_str()
            .map(str::to_owned)
    });
    if let Some(c1) = active {
        bind(face, &c1, &t_in, false);
        match api
            .submit(Command::Steer {
                turn: c1,
                text: text.clone(),
            })
            .await
        {
            Ok(_) => return,
            Err(e) if e.contains("not active or settled") => (),
            Err(_) => return refuse(face, &t_in).await,
        }
    }
    let c_new = hex::encode(&iroh::SecretKey::generate().to_bytes()[..16]);
    bind(face, &c_new, &t_in, false);
    let fence = api
        .telemetry
        .lock()
        .ok()
        .and_then(|t| t.ingress_fence().ok());
    let command = match fence {
        Some(fence) => Command::Ingress {
            turn: c_new.clone(),
            steer_turn: None,
            allow_new: true,
            allow_steer: false,
            text: text.clone(),
            fence,
            source: Some("voice".into()),
            timing: None,
            heard: None,
        },
        None => Command::Voice {
            turn: c_new.clone(),
            text: text.clone(),
        },
    };
    match api.submit(command).await {
        Ok(_) => (),
        Err(e) if e.contains("busy") || e.contains("turn changed") => {
            // Lost a race with a newly started mission: steer once.
            let active = api.telemetry.lock().ok().and_then(|t| {
                t.product["active"]["correlation"]
                    .as_str()
                    .map(str::to_owned)
            });
            match active {
                Some(c1) => {
                    bind(face, &c1, &t_in, false);
                    if api.submit(Command::Steer { turn: c1, text }).await.is_err() {
                        refuse(face, &t_in).await;
                    }
                }
                None => refuse(face, &t_in).await,
            }
        }
        Err(_) => refuse(face, &t_in).await,
    }
}

async fn stream_actions(h: &Face, turn: &str, actions: &[&Value]) -> bool {
    let mut any = false;
    for a in actions {
        match a["capability"].as_str() {
            Some("face.mood") => {
                let (n, i, d) = (
                    a["args"]["name"].as_str(),
                    a["args"]["intensity"].as_u64(),
                    a["args"]["duration_ms"].as_u64(),
                );
                if let (Some(name), Some(intensity), Some(duration_ms)) = (n, i, d) {
                    let _ = h
                        .mood(
                            turn,
                            Mood {
                                name: name.into(),
                                intensity: intensity as u32,
                                duration_ms: duration_ms as u32,
                            },
                        )
                        .await
                        .unwrap_or(false);
                }
            }
            Some("face.say") => {
                if let Some(text) = a["args"]["text"].as_str().filter(|t| !t.trim().is_empty()) {
                    any |= h.speak(turn, text, false).await.unwrap_or(false);
                }
            }
            _ => (),
        }
    }
    any
}

/// A spoken Minecraft response ends the conversational turn, not the build.
/// Later job updates use the existing proactive path; never hold a voice request
/// open for the build receipt or the 25-second idle backstop.
async fn on_journal(face: &Face, journal: &Value) {
    if face.handle.is_none() && !face.hub_mode {
        return;
    }
    face.plan_check(journal);
    let h = face;
    let actions: Vec<&Value> = journal["actions"]
        .as_array()
        .into_iter()
        .flatten()
        .collect();
    let c1 = journal["events"]
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|e| e["correlation_id"].as_str())
        .or_else(|| actions.iter().find_map(|a| a["correlation_id"].as_str()))
        .map(str::to_owned);
    let cancel = journal["events"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|e| e["kind"] == "host.cancel");
    let terminal = cancel
        || actions.iter().any(|a| {
            a["capability"] == "product.report" && a["args"]["intent_status"] != "working"
        });
    let speech: Vec<&Value> = actions
        .iter()
        .copied()
        .filter(|a| matches!(a["capability"].as_str(), Some("face.say" | "face.mood")))
        .collect();
    let matched = face.binding.lock().ok().and_then(|b| {
        b.as_ref()
            .filter(|b| {
                c1.as_deref() == Some(b.correlation_id.as_str()) || (cancel && c1.is_none())
            })
            .map(|b| b.face_turn_id.clone())
    });
    if let Some(turn) = matched {
        let spoken = stream_actions(h, &turn, &speech).await;
        if spoken {
            if let Ok(mut b) = face.binding.lock() {
                if let Some(b) = b.as_mut().filter(|b| b.face_turn_id == turn) {
                    b.emitted_any = true;
                    b.last_speech_at = Some(Instant::now());
                }
            }
        }
        if terminal || spoken {
            // Speech delivery may await TTS while a newer input binds. Retire
            // only this response, never the new turn sharing the build correlation.
            let retired = face.binding.lock().ok().and_then(|mut b| {
                if b.as_ref().is_some_and(|b| b.face_turn_id == turn) {
                    b.take()
                } else {
                    None
                }
            });
            if let Some(retired) = retired {
                let _ = if retired.emitted_any {
                    h.finish_turn(&turn).await
                } else {
                    h.fail_turn(&turn).await
                };
            }
        }
    } else if !speech.is_empty() && h.is_face_present() {
        let turn = uuid_v4();
        if !stream_actions(h, &turn, &speech).await {
            return;
        }
        let _ = h.finish_turn(&turn).await;
    }
}
fn uuid_v4() -> String {
    let mut b: [u8; 16] = iroh::SecretKey::generate().to_bytes()[..16]
        .try_into()
        .unwrap_or([7; 16]);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h = hex::encode(b);
    format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    )
}

pub(super) fn spawn(api: Api, host: FacePresenceHost, mut inbound: mpsc::Receiver<FaceInbound>) {
    let mut events = api.events.subscribe();
    let a = api.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(1));
        loop {
            tokio::select! {
                event = events.recv() => match event {
                    Ok(v) if v["type"] == "event" => {
                        let journal = &v["data"]["committed"]["journal"];
                        if !journal.is_null() { on_journal(&a.face, journal).await; }
                    }
                    Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => (),
                    Err(broadcast::error::RecvError::Closed) => break,
                },
                _ = tick.tick() => {
                    let idle = a.face.binding.lock().ok().and_then(|mut b| {
                        let due = b.as_ref().is_some_and(|b| b.last_speech_at.is_some_and(|t| t.elapsed() >= IDLE));
                        due.then(|| b.take()).flatten().map(|b| b.face_turn_id)
                    });
                    if let (Some(turn), Some(h)) = (idle, &a.face.handle) { let _ = h.finish_turn(&turn).await; }
                }
            }
        }
    });
    tokio::spawn(async move {
        let _host = host; // keep the QUIC endpoint alive for the daemon's lifetime
        while let Some(turn) = inbound.recv().await {
            match turn {
                FaceInbound::Turn { turn_id, text, .. } => {
                    if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
                        refuse(&api.face, &turn_id).await;
                    } else {
                        let api = api.clone();
                        tokio::spawn(async move {
                            let _admission = api.face.admission.lock().await;
                            if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
                                refuse(&api.face, &turn_id).await;
                            } else {
                                admit(&api, turn_id, text).await;
                            }
                        });
                    }
                }
                // Standalone mode has no Hub update inbox, so there is nothing to dismiss.
                FaceInbound::ForegroundChanged { .. } | FaceInbound::DismissUpdates { .. } => (),
                FaceInbound::ConsumeUpdates {
                    turn_id,
                    generation,
                    ..
                } => {
                    // Standalone mode has no Hub update inbox. Explicitly refuse
                    // this newer protocol request instead of leaving its turn open.
                    if let Some(handle) = &api.face.handle {
                        if generation == handle.generation() && handle.is_face_present() {
                            let _ = handle.fail_turn(&turn_id).await;
                        }
                    }
                }
                FaceInbound::Cancel { turn_id } => {
                    if bound_to(&api.face, &turn_id) {
                        if let Ok(mut b) = api.face.binding.lock() {
                            *b = None;
                        }
                    }
                }
            }
        }
    });
}

fn guard(headers: &HeaderMap, api: &Api) -> Option<Response> {
    (!super::authorized(headers, api)
        || headers.get("sec-fetch-site").and_then(|v| v.to_str().ok()) == Some("cross-site"))
    .then(|| StatusCode::FORBIDDEN.into_response())
}
pub(super) async fn presence(State(api): State<Api>, headers: HeaderMap) -> Response {
    if let Some(denied) = guard(&headers, &api) {
        return denied;
    }
    let value = if api.face.hub_mode {
        api.telemetry
            .lock()
            .map(|t| t.presence.clone())
            .unwrap_or_else(|_| json!({"face_present":false}))
    } else {
        api.face
            .handle
            .as_ref()
            .map(|h| snapshot_json(&h.presence_snapshot()))
            .unwrap_or_else(|| json!({"face_present":false}))
    };
    Json(value).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Probe {
    text: String,
}
pub(super) async fn probe(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(body): Json<Probe>,
) -> Response {
    if let Some(denied) = guard(&headers, &api) {
        return denied;
    }
    let text = body.text.trim();
    if text.is_empty() || text.len() > 4096 {
        return ingress::refusal(StatusCode::BAD_REQUEST, "text must contain 1..4096 bytes");
    }
    let Some(h) = api.face.handle.as_ref().filter(|h| h.is_face_present()) else {
        return ingress::refusal(StatusCode::CONFLICT, "face not present");
    };
    if tts_config_and_secret().is_none() {
        return ingress::refusal(StatusCode::SERVICE_UNAVAILABLE, "tts unconfigured");
    }
    match h.probe_tts(text).await {
        Ok(r) => Json(json!({"ok":true,"result":{"turn_id":r.turn_id,"presence_revision":r.presence_revision,
            "negotiated_version":r.negotiated_version,"audio_frames":r.audio_frames,"pcm_bytes":r.pcm_bytes,"fallback_text":r.fallback_text}})).into_response(),
        Err(FacePresenceError::NotPresent | FacePresenceError::Busy) => ingress::refusal(StatusCode::CONFLICT, "face not present or busy"),
        Err(_) => ingress::refusal(StatusCode::BAD_GATEWAY, "face speech failed"),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Tts {
    text: Option<String>,
    id: Option<String>,
    #[allow(dead_code)]
    format: Option<String>,
}
pub(super) async fn tts(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(body): Json<Tts>,
) -> Response {
    if let Some(denied) = guard(&headers, &api) {
        return denied;
    }
    if body.id.is_some()
        && api
            .face
            .handle
            .as_ref()
            .is_some_and(FaceHandle::is_face_present)
    {
        return ingress::refusal(StatusCode::CONFLICT, "active Face owns speech output");
    }
    let text = match (&body.text, &body.id) {
        (Some(t), _) => t.clone(),
        (None, Some(id)) => match api
            .telemetry
            .lock()
            .map_err(|_| "inspection poisoned".to_string())
            .and_then(|t| t.cogent_chat_text(id))
        {
            Ok(Some(t)) => t,
            Ok(None) => return ingress::refusal(StatusCode::NOT_FOUND, "no such cogent chat"),
            Err(e) => return ingress::refusal(StatusCode::INTERNAL_SERVER_ERROR, e),
        },
        _ => return ingress::refusal(StatusCode::BAD_REQUEST, "text or id required"),
    };
    let (Some(config), Some((_, key))) = (tts_config(), tts_config_and_secret()) else {
        return ingress::refusal(StatusCode::SERVICE_UNAVAILABLE, "tts unconfigured");
    };
    let request =
        PcmSynthesizer::new(config).and_then(|s| s.request(&mut |_: &str| Ok(key.clone()), &text));
    let Ok(request) = request else {
        return ingress::refusal(StatusCode::BAD_REQUEST, "invalid tts text");
    };
    let Ok(audio) = request.await else {
        return ingress::refusal(StatusCode::BAD_GATEWAY, "tts upstream failed");
    };
    let stream = futures_util::stream::unfold(Some(audio), |state| async move {
        let mut audio = state?;
        match audio.next_chunk(8192).await {
            Ok(Some(chunk)) => Some((Ok(axum::body::Bytes::from(chunk)), Some(audio))),
            Ok(None) => None,
            Err(e) => Some((Err(std::io::Error::other(e)), None)),
        }
    });
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, PCM_CONTENT_TYPE)
        .header(header::CACHE_CONTROL, "no-store")
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}
