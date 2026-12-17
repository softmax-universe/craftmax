use super::*;
use axum::body::Bytes;
use coglet_llm::wav_transcriber::{WavTranscriber, WavTranscriberConfig};

pub(super) fn refusal(status: StatusCode, error: impl Into<String>) -> Response {
    (
        status,
        Json(json!({"ok":false,"accepted":false,"error":error.into()})),
    )
        .into_response()
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Selection {
    body: String,
}

pub(super) async fn helper(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(selection): Json<Selection>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut old_body = None;
    let result = api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|mut telemetry| {
            old_body = telemetry.selected.as_str().map(str::to_owned);
            telemetry.select(&selection.body)
        });
    match result {
        Ok(()) => {
            if old_body.as_deref() != Some(selection.body.as_str()) {
                if let Ok(mut guard) = api.last_hud_partial.lock() {
                    *guard = None;
                }
                if let (Some(old), Some(rcon)) = (old_body, &api.rcon) {
                    rcon.clear_turn(&old, None);
                }
            }
            Json(json!({"ok":true,"body":selection.body})).into_response()
        }
        Err(error) => refusal(StatusCode::CONFLICT, error),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Hud {
    state: String,
    text: Option<String>,
    turn: Option<String>,
    t_ptt_press: Option<f64>,
}

pub(super) fn publish_hud_internal(
    api: &Api,
    state: &str,
    text: &str,
    turn: Option<&str>,
    dedupe_partial: bool,
) -> std::result::Result<(String, bool), (StatusCode, &'static str)> {
    if !matches!(
        state,
        "listening" | "partial" | "final" | "sending" | "sent" | "clear"
    ) || text.len() > 4096
        || text.chars().any(char::is_control)
        || turn.is_some_and(|turn| turn.len() > 128)
    {
        return Err((StatusCode::BAD_REQUEST, "invalid HUD subtitle"));
    }
    let mut telemetry = api
        .telemetry
        .lock()
        .map_err(|_| (StatusCode::SERVICE_UNAVAILABLE, "inspection unavailable"))?;
    if telemetry.ingress_fence().is_err() {
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            "selected helper unavailable",
        ));
    }
    let Some(body) = telemetry.selected.as_str().map(str::to_owned) else {
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            "selected helper unavailable",
        ));
    };
    if let Ok(mut guard) = api.last_hud_partial.lock() {
        if dedupe_partial && state == "partial" {
            let norm = crate::rcon::normalize_turn(turn);
            let now = std::time::Instant::now();
            if let Some((prev_body, prev_turn, prev_text, prev_at)) = guard.as_ref()
                && prev_body == &body
                && prev_turn == &norm
                && prev_text == text
                && now.duration_since(*prev_at) < std::time::Duration::from_millis(800)
            {
                return Ok((body, api.rcon.is_some()));
            }
            *guard = Some((body.clone(), norm, text.to_string(), now));
        } else {
            *guard = None;
        }
    }
    let frame = telemetry.retain(
        "voice.hud",
        json!({"body":body,"state":state,"text":text,"turn":turn,"scope":"daemon_ui"}),
    );
    drop(telemetry);
    let _ = api.events.send(frame);
    let in_game = if let Some(rcon) = &api.rcon {
        rcon.update(&body, state, text, turn);
        true
    } else {
        false
    };
    Ok((body, in_game))
}

pub(super) async fn hud(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(hud): Json<Hud>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let text = hud.text.unwrap_or_default();
    if hud.t_ptt_press.is_some_and(|t| !t.is_finite() || t < 0.0) {
        return refusal(StatusCode::BAD_REQUEST, "invalid HUD subtitle");
    }
    match publish_hud_internal(&api, &hud.state, &text, hud.turn.as_deref(), true) {
        Ok((_, in_game)) => {
            Json(json!({"ok":true,"scope":"daemon_ui","in_game":in_game})).into_response()
        }
        Err((status, msg)) => refusal(status, msg),
    }
}

pub(super) fn transcribe(wav: Bytes) -> Result<String> {
    let endpoint = if let Some(endpoint) = non_empty_env("CRAFTMAX_MODEL_URL") {
        let base = endpoint
            .strip_suffix("/chat/completions")
            .ok_or("transcription endpoint unavailable")?;
        format!("{base}/audio/transcriptions")
    } else {
        format!(
            "{}/audio/transcriptions",
            non_empty_env("OPENAI_BASE_URL")
                .unwrap_or_else(|| "https://api.openai.com/v1".into())
                .trim_end_matches('/')
        )
    };
    let mut transport = WavTranscriber::new(
        WavTranscriberConfig {
            endpoint,
            model: "whisper-1".into(),
            secret_name: "craftmax-model".into(),
            max_wav_bytes: 24_000_000,
            timeout: Duration::from_secs(50),
        },
        |_: &str| {
            non_empty_env("CRAFTMAX_MODEL_KEY")
                .or_else(|| non_empty_env("OPENAI_API_KEY"))
                .ok_or_else(|| "transcription credential unavailable".into())
        },
    )?;
    transport.transcribe(&wav)
}

pub(super) struct VoiceAdmission {
    pub text: String,
    pub correlation_id: String,
    pub steering: bool,
}

pub(super) fn committed_correlation(value: &Value, fallback: &str) -> (String, bool) {
    if let Some(ev) = value["committed"]["journal"]["events"]
        .as_array()
        .and_then(|arr| {
            arr.iter()
                .rev()
                .find(|e| matches!(e["kind"].as_str(), Some("user.request" | "user.steer")))
        })
    {
        let corr = ev["correlation_id"]
            .as_str()
            .unwrap_or(fallback)
            .to_string();
        let steering = ev["kind"] == "user.steer";
        return (corr, steering);
    }
    (fallback.to_string(), false)
}

/// Rounds finite non-integer JSON numbers inside `timing` to profile integers so
/// float millisecond timestamps (e.g. `t_ptt_press`) do not fail CBOR validation.
pub(super) fn normalize_timing(value: Value) -> Value {
    match value {
        Value::Number(ref n) if n.as_u64().is_none() && n.as_i64().is_none() => {
            match n.as_f64().filter(|v| v.is_finite()) {
                Some(f) if f >= 0.0 && f <= u64::MAX as f64 => json!(f.round() as u64),
                Some(f) if f >= i64::MIN as f64 && f <= i64::MAX as f64 => json!(f.round() as i64),
                _ => Value::Null,
            }
        }
        Value::Array(items) => Value::Array(items.into_iter().map(normalize_timing).collect()),
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(k, v)| (k, normalize_timing(v)))
                .collect(),
        ),
        other => other,
    }
}

pub(super) async fn admit_voice_transcript(
    api: &Api,
    voice_turn: String,
    start_fence: Value,
    text: String,
    timing: Option<Value>,
) -> std::result::Result<VoiceAdmission, (StatusCode, String)> {
    let timing = timing.map(normalize_timing);
    if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
        return Err((StatusCode::CONFLICT, "paused; voice not admitted".into()));
    }
    {
        let telemetry = api
            .telemetry
            .lock()
            .map_err(|_| (StatusCode::CONFLICT, "inspection poisoned".to_string()))?;
        let current = telemetry
            .ingress_fence()
            .map_err(|e| (StatusCode::CONFLICT, e))?;
        if !crate::telemetry::Telemetry::custody_matches(&current, &start_fence) {
            return Err((
                StatusCode::CONFLICT,
                "voice selection or turn changed; not admitted".into(),
            ));
        }
    }
    let text: String = text
        .chars()
        .map(|c| if c.is_control() && c != '\n' { ' ' } else { c })
        .collect();
    let command = Command::Ingress {
        turn: voice_turn.clone(),
        steer_turn: None,
        allow_new: true,
        allow_steer: true,
        text: text.clone(),
        fence: start_fence,
        source: Some("voice".into()),
        timing,
        owner_snapshot: None,
    };
    match api.submit(command).await {
        Ok(value) if value["committed"]["journal"]["status"] == "committed" => {
            let hud_text: String = text
                .chars()
                .map(|c| if c.is_control() { ' ' } else { c })
                .collect();
            let _ = publish_hud_internal(api, "final", &hud_text, Some(&voice_turn), false);
            let (correlation_id, steering) = committed_correlation(&value, &voice_turn);
            Ok(VoiceAdmission {
                text,
                correlation_id,
                steering,
            })
        }
        Ok(_) => Err((
            StatusCode::CONFLICT,
            "owner did not commit admission; not retried".into(),
        )),
        Err(error) => Err((StatusCode::CONFLICT, error)),
    }
}

pub(super) async fn stt(State(api): State<Api>, headers: HeaderMap, wav: Bytes) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if headers
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        != Some("audio/wav")
    {
        return refusal(StatusCode::UNSUPPORTED_MEDIA_TYPE, "audio/wav required");
    }
    if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
        return refusal(StatusCode::CONFLICT, "paused; voice not admitted");
    }
    let start_fence = match api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|telemetry| telemetry.ingress_fence())
    {
        Ok(fence) => fence,
        Err(error) => return refusal(StatusCode::CONFLICT, error),
    };
    if non_empty_env("CRAFTMAX_MODEL_KEY")
        .or_else(|| non_empty_env("OPENAI_API_KEY"))
        .is_none()
    {
        return refusal(
            StatusCode::SERVICE_UNAVAILABLE,
            "transcription provider unavailable",
        );
    }
    let turn = match voice_turn(&headers) {
        Ok(turn) => turn,
        Err(error) => return refusal(StatusCode::BAD_REQUEST, error),
    };
    if let Err(error) = api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|mut telemetry| telemetry.claim_voice(&turn))
    {
        return refusal(StatusCode::CONFLICT, error);
    }
    let text = match tokio::task::spawn_blocking(move || transcribe(wav)).await {
        Ok(Ok(text)) => text,
        Ok(Err(error)) => return refusal(StatusCode::SERVICE_UNAVAILABLE, error),
        Err(_) => {
            return refusal(
                StatusCode::SERVICE_UNAVAILABLE,
                "transcription worker unavailable; not retried",
            );
        }
    };
    if super::pcm::is_whisper_silence_hallucination(
        &text,
        super::pcm::is_english_stt_language(),
        250.0,
    ) {
        let _ = publish_hud_internal(&api, "clear", "", Some(&turn), false);
        return refusal(StatusCode::BAD_REQUEST, "No speech detected");
    }
    let timing = json!({
        "t_ptt_press": headers.get("x-craftmax-ptt-press").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| v.round() as u64),
        "t_ptt_release": headers.get("x-craftmax-ptt-release").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| v.round() as u64),
    });
    match admit_voice_transcript(&api, turn, start_fence, text, Some(timing)).await {
        Ok(res) => Json(json!({"ok":true,"accepted":true,"text":res.text,"correlation_id":res.correlation_id,"steering":res.steering})).into_response(),
        Err((status, err)) => refusal(status, err),
    }
}

pub(super) fn voice_turn(headers: &HeaderMap) -> Result<String> {
    if let Some(turn) = headers.get("x-craftmax-voice-turn") {
        let turn = turn.to_str().map_err(|_| "invalid voice turn")?;
        let normalized = turn.replace('-', "");
        validate_turn(&normalized)?;
        return Ok(normalized);
    }
    use std::io::Read;
    let mut bytes = [0; 16];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|_| "turn generation unavailable")?;
    Ok(hex::encode(bytes))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Chat {
    text: String,
    #[serde(default)]
    steering: Option<bool>,
    correlation_id: Option<String>,
    source: Option<String>,
    timing: Option<Value>,
}

pub(super) async fn chat(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(chat): Json<Chat>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
        return super::response(Err("paused; resume before submitting a new turn".into()));
    }
    if chat
        .source
        .as_ref()
        .is_some_and(|source| !matches!(source.as_str(), "voice" | "text"))
        || chat
            .timing
            .as_ref()
            .is_some_and(|timing| !timing.is_object() || timing.to_string().len() > 2048)
    {
        return super::response(Err("invalid source or timing".into()));
    }
    let active = api.telemetry.lock().ok().and_then(|t| {
        t.product["active"]["correlation"]
            .as_str()
            .map(str::to_owned)
    });
    let steering = chat.steering.unwrap_or(active.is_some());
    let correlation = if !steering && headers.contains_key("x-craftmax-voice-turn") {
        match voice_turn(&headers) {
            Ok(turn) => Some(turn),
            Err(error) => return super::response(Err(error)),
        }
    } else if steering {
        chat.correlation_id.or_else(|| {
            api.telemetry.lock().ok().and_then(|t| {
                t.product["active"]["correlation"]
                    .as_str()
                    .map(str::to_owned)
            })
        })
    } else {
        chat.correlation_id.or_else(|| {
            use std::io::Read;
            let mut bytes = [0; 16];
            std::fs::File::open("/dev/urandom")
                .and_then(|mut f| f.read_exact(&mut bytes))
                .ok()
                .map(|_| hex::encode(bytes))
        })
    };
    let Some(turn) = correlation else {
        return super::response(Err("active correlation_id required for steering".into()));
    };
    let is_voice = chat.source.as_deref() == Some("voice");
    let hud_text: String = chat
        .text
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let mut voice_turn_id = None;
    let command = if is_voice {
        let vt = if headers.contains_key("x-craftmax-voice-turn") {
            match voice_turn(&headers) {
                Ok(t) => t,
                Err(error) => return super::response(Err(error)),
            }
        } else {
            turn.clone()
        };
        if headers.contains_key("x-craftmax-voice-turn")
            && let Err(error) = api
                .telemetry
                .lock()
                .map_err(|_| "inspection poisoned".to_string())
                .and_then(|mut telemetry| telemetry.claim_voice(&vt))
        {
            return super::response(Err(error));
        }
        let fence = match api
            .telemetry
            .lock()
            .map_err(|_| "inspection poisoned".to_string())
            .and_then(|t| t.ingress_fence())
        {
            Ok(fence) => fence,
            Err(error) => return super::response(Err(error)),
        };
        voice_turn_id = Some(vt.clone());
        Command::Ingress {
            turn: vt,
            steer_turn: chat
                .steering
                .and_then(|s| if s { Some(turn.clone()) } else { None }),
            allow_new: chat.steering != Some(true),
            allow_steer: chat.steering != Some(false),
            text: chat.text,
            fence,
            source: chat.source,
            timing: chat.timing.map(normalize_timing),
            owner_snapshot: None,
        }
    } else if steering {
        Command::Steer {
            turn: turn.clone(),
            text: chat.text,
        }
    } else {
        Command::Chat {
            turn: turn.clone(),
            text: chat.text,
        }
    };
    match api.submit(command).await {
        Ok(value) if value["committed"]["journal"]["status"] == "committed" => {
            if let Some(vt) = voice_turn_id.as_deref() {
                let _ = publish_hud_internal(&api, "final", &hud_text, Some(vt), false);
            }
            let (correlation_id, actual_steering) = if is_voice {
                committed_correlation(&value, &turn)
            } else {
                (turn, steering)
            };
            Json(json!({"ok":true,"accepted":true,"steering":actual_steering,"correlation_id":correlation_id}))
                .into_response()
        }
        Ok(_) => super::response(Err("owner did not commit admission; not retried".into())),
        Err(e) => super::response(Err(e)),
    }
}

impl Api {
    pub(crate) async fn admit_heard(&self, body: &str, text: &str, owner_snapshot: Option<Value>) {
        if self.paused.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let cleaned: String = text
            .chars()
            .map(|c| if c.is_control() && c != '\n' { ' ' } else { c })
            .collect::<String>()
            .trim()
            .to_owned();
        if cleaned.is_empty() || cleaned.len() > 4096 {
            return;
        }
        let fence = match self.telemetry.lock() {
            Ok(t) if t.selected.as_str() == Some(body) => t.ingress_fence().ok(),
            _ => None,
        };
        let Some(fence) = fence else {
            return;
        };
        let Ok(turn) = voice_turn(&HeaderMap::new()) else {
            return;
        };
        let _ = self
            .submit(Command::Ingress {
                turn,
                steer_turn: None,
                allow_new: true,
                allow_steer: true,
                text: cleaned,
                fence,
                source: Some("chat".into()),
                timing: None,
                owner_snapshot: owner_snapshot.filter(|v| v.is_object()),
            })
            .await;
    }

    #[cfg(test)]
    pub(crate) fn test_harness(
        telemetry: crate::telemetry::Shared,
    ) -> (
        Self,
        broadcast::Sender<Value>,
        crate::mailbox::OwnerRx<Work>,
    ) {
        let (tx, rx) = crate::mailbox::channel::<Work>();
        let (events, _) = broadcast::channel(16);
        let api = Self {
            telemetry,
            tx,
            events: events.clone(),
            fabric: None,
            rcon: None,
            last_hud_partial: Default::default(),
            authority: "test".into(),
            paused: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            control: Default::default(),
        };
        (api, events, rx)
    }
}
