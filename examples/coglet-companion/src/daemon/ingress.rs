use super::*;
use axum::body::Bytes;
use coglet_llm::wav_transcriber::{WavTranscriber, WavTranscriberConfig};

fn refusal(status: StatusCode, error: impl Into<String>) -> Response {
    (
        status,
        Json(json!({"ok":false,"accepted":false,"error":error.into()})),
    )
        .into_response()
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
    let result = api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|mut telemetry| telemetry.select(&selection.body));
    match result {
        Ok(()) => Json(json!({"ok":true,"body":selection.body})).into_response(),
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

pub(super) async fn hud(
    State(api): State<Api>,
    headers: HeaderMap,
    Json(hud): Json<Hud>,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let text = hud.text.unwrap_or_default();
    if !matches!(
        hud.state.as_str(),
        "listening" | "partial" | "final" | "sending" | "sent" | "clear"
    ) || text.len() > 4096
        || text.chars().any(char::is_control)
        || hud.turn.as_ref().is_some_and(|turn| turn.len() > 128)
        || hud.t_ptt_press.is_some_and(|t| !t.is_finite() || t < 0.0)
    {
        return refusal(StatusCode::BAD_REQUEST, "invalid HUD subtitle");
    }
    // The wire protocol has no mc.hud action. Retain a daemon UI subtitle;
    // do not invent an adapter RPC or claim physical in-game delivery.
    let mut telemetry = match api.telemetry.lock() {
        Ok(telemetry) => telemetry,
        Err(_) => return refusal(StatusCode::SERVICE_UNAVAILABLE, "inspection unavailable"),
    };
    if telemetry.ingress_fence().is_err() {
        return refusal(
            StatusCode::SERVICE_UNAVAILABLE,
            "selected helper unavailable",
        );
    }
    let body = telemetry.selected.clone();
    let frame = telemetry.retain(
        "voice.hud",
        json!({"body":body,
        "state":hud.state,"text":text,"turn":hud.turn,"scope":"daemon_ui"}),
    );
    let _ = api.events.send(frame);
    Json(json!({"ok":true,"scope":"daemon_ui","in_game":false})).into_response()
}

fn transcribe(wav: Bytes) -> Result<String> {
    let endpoint = if let Ok(endpoint) = std::env::var("CRAFTMAX_MODEL_URL") {
        let base = endpoint
            .strip_suffix("/chat/completions")
            .ok_or("transcription endpoint unavailable")?;
        format!("{base}/audio/transcriptions")
    } else {
        format!(
            "{}/audio/transcriptions",
            std::env::var("OPENAI_BASE_URL")
                .unwrap_or_else(|_| "https://api.openai.com/v1".into())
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
            std::env::var("CRAFTMAX_MODEL_KEY")
                .or_else(|_| std::env::var("OPENAI_API_KEY"))
                .map_err(|_| "transcription credential unavailable".into())
        },
    )?;
    transport.transcribe(&wav)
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
    let fence = match api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|telemetry| telemetry.ingress_fence())
    {
        Ok(fence) => fence,
        Err(error) => return refusal(StatusCode::CONFLICT, error),
    };
    if !fence["active"].is_null() {
        return refusal(StatusCode::CONFLICT, "busy; voice not admitted");
    }
    if std::env::var("CRAFTMAX_MODEL_KEY")
        .or_else(|_| std::env::var("OPENAI_API_KEY"))
        .map(|key| key.trim().is_empty())
        .unwrap_or(true)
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
    match api
        .submit(Command::Ingress {
            turn: turn.clone(),
            text: text.clone(),
            fence,
            steering: false,
            source: Some("voice".into()),
            timing: Some(json!({
                "t_ptt_press": headers.get("x-craftmax-ptt-press").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| v.round() as u64),
                "t_ptt_release": headers.get("x-craftmax-ptt-release").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| v.round() as u64),
            })),
        })
        .await
    {
        Ok(value) if value["committed"]["journal"]["status"] == "committed" => {
            Json(json!({"ok":true,"accepted":true,"text":text,"correlation_id":turn}))
                .into_response()
        }
        Ok(_) => refusal(
            StatusCode::CONFLICT,
            "owner did not commit admission; not retried",
        ),
        Err(error) => refusal(StatusCode::CONFLICT, error),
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
