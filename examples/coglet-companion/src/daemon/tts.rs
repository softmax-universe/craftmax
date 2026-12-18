//! Daemon-owned neural speech transport. Provider details never reach clients.
use super::{Api, ingress::refusal};
use axum::{
    body::{Body, Bytes},
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;
use std::{io, time::Duration};

const MAX_BYTES: usize = 2_000_000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TtsRequest {
    text: Option<String>,
    id: Option<String>,
    format: Option<String>,
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn provider() -> Option<(url::Url, String)> {
    let explicit = non_empty_env("VOICE_TTS_ENDPOINT");
    let custom_model_endpoint = non_empty_env("CRAFTMAX_MODEL_URL").is_some()
        || non_empty_env("OPENAI_BASE_URL")
            .is_some_and(|b| !b.starts_with("https://api.openai.com"));
    let key = if explicit.is_none() && custom_model_endpoint {
        non_empty_env("OPENAI_API_KEY")
    } else {
        non_empty_env("CRAFTMAX_MODEL_KEY").or_else(|| non_empty_env("OPENAI_API_KEY"))
    }?;
    let url = url::Url::parse(
        explicit
            .as_deref()
            .unwrap_or("https://api.openai.com/v1/audio/speech"),
    )
    .ok()?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !(url.scheme() == "https"
            || (url.scheme() == "http"
                && matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "::1"))))
    {
        return None;
    }
    Some((url, key))
}

pub(super) async fn stream(State(api): State<Api>, headers: HeaderMap, body: Bytes) -> Response {
    if !super::authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| {
            v.split(';')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("application/json")
        })
    {
        return refusal(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "application/json required",
        );
    }
    let request: TtsRequest = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(_) => return refusal(StatusCode::BAD_REQUEST, "invalid speech request"),
    };
    if request.format.as_deref().unwrap_or("pcm") != "pcm"
        || request.text.is_some() == request.id.is_some()
    {
        return refusal(
            StatusCode::BAD_REQUEST,
            "text or id and pcm format required",
        );
    }
    let text = match (request.text, request.id) {
        (Some(text), None) => text,
        (None, Some(id)) => {
            if id.trim().is_empty() || id.len() > 128 {
                return refusal(StatusCode::BAD_REQUEST, "invalid speech id");
            }
            let result = api
                .telemetry
                .lock()
                .map_err(|_| "inspection unavailable".to_string())
                .and_then(|t| t.cogent_chat_text(&id));
            match result {
                Ok(Some(text)) => text,
                Ok(None) => return refusal(StatusCode::NOT_FOUND, "speech not found"),
                Err(_) => {
                    return refusal(StatusCode::SERVICE_UNAVAILABLE, "inspection unavailable");
                }
            }
        }
        _ => unreachable!(),
    };
    if text.trim().is_empty() || text.len() > 4096 {
        return refusal(StatusCode::BAD_REQUEST, "invalid speech text");
    }
    let Some((url, key)) = provider() else {
        return refusal(
            StatusCode::SERVICE_UNAVAILABLE,
            "speech provider unavailable",
        );
    };
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(45))
        .build()
    else {
        return refusal(
            StatusCode::SERVICE_UNAVAILABLE,
            "speech provider unavailable",
        );
    };
    let speed = non_empty_env("VOICE_TTS_SPEED")
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|s| s.is_finite())
        .unwrap_or(1.15)
        .clamp(0.5, 2.0);
    // Include connection, status and the first complete sample in one startup deadline.
    let startup = tokio::time::timeout(Duration::from_secs(10), async {
        let mut response = client.post(url).bearer_auth(key).json(&json!({
            "model": non_empty_env("VOICE_TTS_MODEL").unwrap_or_else(|| "gpt-4o-mini-tts".into()),
            "input": text,
            "voice": non_empty_env("VOICE_TTS_VOICE").unwrap_or_else(|| "coral".into()),
            "response_format": "pcm", "speed": speed,
        })).send().await.map_err(|_| ())?;
        if !response.status().is_success() {
            return Err(());
        }
        let mut first = Vec::new();
        while first.len() < 2 {
            let bytes = response.chunk().await.map_err(|_| ())?.ok_or(())?;
            if first.len() + bytes.len() > MAX_BYTES {
                return Err(());
            }
            first.extend_from_slice(&bytes);
        }
        Ok((response, first))
    })
    .await;
    let Ok(Ok((response, first))) = startup else {
        return refusal(StatusCode::BAD_GATEWAY, "speech provider failed");
    };
    let total = first.len();
    let stream = futures_util::stream::unfold(
        (response, Some(first), None, total, false),
        |(mut response, mut pending, mut carry, mut total, done)| async move {
            if done {
                return None;
            }
            loop {
                let bytes = if let Some(bytes) = pending.take() {
                    bytes
                } else {
                    match response.chunk().await {
                        Ok(Some(bytes)) => {
                            total += bytes.len();
                            if total > MAX_BYTES {
                                return Some((
                                    Err(io::Error::other("speech byte limit")),
                                    (response, None, None, total, true),
                                ));
                            }
                            bytes.to_vec()
                        }
                        Ok(None) if carry.is_none() => return None,
                        Ok(None) | Err(_) => {
                            return Some((
                                Err(io::Error::other("incomplete speech stream")),
                                (response, None, None, total, true),
                            ));
                        }
                    }
                };
                let mut aligned = Vec::with_capacity(bytes.len() + 1);
                if let Some(byte) = carry.take() {
                    aligned.push(byte);
                }
                aligned.extend_from_slice(&bytes);
                if aligned.len() % 2 != 0 {
                    carry = aligned.pop();
                }
                if !aligned.is_empty() {
                    return Some((
                        Ok::<Bytes, io::Error>(Bytes::from(aligned)),
                        (response, None, carry, total, false),
                    ));
                }
            }
        },
    );
    (
        StatusCode::OK,
        [
            (
                "content-type",
                "audio/pcm;rate=24000;channels=1;format=s16le",
            ),
            ("cache-control", "no-store"),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}
