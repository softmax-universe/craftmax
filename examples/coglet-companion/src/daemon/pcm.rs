//! Streaming `/api/voice/pcm` NDJSON handler (live Realtime partials + WAV fallback).
use super::*;
use axum::body::{Body, Bytes};
use base64::Engine as _;
use coglet_llm::{realtime_token::transcription_session_update, transcript_cleaner::VoiceContext};
use futures_util::{SinkExt, StreamExt};
use std::collections::HashMap;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Message, client::IntoClientRequest};

const MAX_PCM_REQ_BYTES: usize = 24_000_000;
const MAX_LINE_BYTES: usize = 8192;
const MAX_PCM_BYTES: usize = 5_760_000;
const RT_TIMEOUT: Duration = Duration::from_secs(4);

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn realtime_ws_url() -> Option<String> {
    if let Some(url) = non_empty_env("VOICE_STT_WS_URL") {
        let parsed = url::Url::parse(&url).ok()?;
        let loopback = matches!(parsed.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
        return (parsed.scheme() == "wss" || (parsed.scheme() == "ws" && loopback)).then_some(url);
    }
    if non_empty_env("CRAFTMAX_MODEL_URL").is_some() {
        return None;
    }
    if let Some(base) = non_empty_env("OPENAI_BASE_URL")
        && !base.starts_with("https://api.openai.com")
    {
        return None;
    }
    Some("wss://api.openai.com/v1/realtime?intent=transcription".into())
}

pub(super) fn pcm_wav(pcm: &[u8]) -> Vec<u8> {
    let bytes = u32::try_from(pcm.len()).unwrap_or(0);
    let mut out = Vec::with_capacity(44 + pcm.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36u32.saturating_add(bytes)).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&24000u32.to_le_bytes());
    out.extend_from_slice(&48000u32.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&bytes.to_le_bytes());
    out.extend_from_slice(pcm);
    out
}

fn pcm_rms(pcm: &[u8]) -> f64 {
    if pcm.len() < 2 {
        return 0.0;
    }
    let samples = pcm.len() / 2;
    let sum_sq: f64 = pcm
        .chunks_exact(2)
        .map(|c| {
            let s = f64::from(i16::from_le_bytes([c[0], c[1]]));
            s * s
        })
        .sum();
    (sum_sq / samples as f64).sqrt()
}

fn pcm_peak_window_rms(pcm: &[u8]) -> f64 {
    if pcm.len() <= 3200 {
        return pcm_rms(pcm);
    }
    pcm.chunks(1600).map(pcm_rms).fold(0.0_f64, f64::max)
}

pub(super) fn is_english_stt_language() -> bool {
    non_empty_env("VOICE_STT_LANGUAGE")
        .is_some_and(|l| l.eq_ignore_ascii_case("en") || l.to_ascii_lowercase().starts_with("en-"))
}

pub(super) fn is_whisper_silence_hallucination(
    text: &str,
    english_only: bool,
    peak_rms: f64,
) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return true;
    }
    if english_only && !trimmed.chars().any(|c| c.is_ascii_alphabetic()) {
        return true;
    }
    let norm: String = trimmed
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c.is_whitespace() {
                c
            } else {
                ' '
            }
        })
        .collect();
    let collapsed = norm.split_whitespace().collect::<Vec<_>>().join(" ");
    if matches!(
        collapsed.as_str(),
        "" | "thank you for watching"
            | "thanks for watching"
            | "thank you for having me"
            | "thank you so much"
            | "subtitles by the amara org community"
    ) {
        return true;
    }
    peak_rms < 250.0
        && matches!(
            collapsed.as_str(),
            "bye" | "bye bye" | "you" | "thank you" | "thanks"
        )
}

#[derive(Default)]
struct Segment {
    index: usize,
    text: String,
    done: bool,
}

#[derive(Default)]
struct Segments {
    map: HashMap<String, Segment>,
    vad_items: std::collections::HashSet<String>,
    next: usize,
    pending: usize,
    uncommitted_bytes: usize,
    total_bytes: usize,
}

impl Segments {
    fn text(&self) -> String {
        let mut items: Vec<&Segment> = self.map.values().collect();
        items.sort_by_key(|s| s.index);
        items
            .into_iter()
            .map(|s| s.text.trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ")
            .trim()
            .to_string()
    }
    fn all_done(&self) -> bool {
        self.pending == 0 && self.map.values().all(|s| s.done)
    }
}

async fn emit_line(tx: &mpsc::Sender<std::result::Result<Bytes, std::io::Error>>, value: Value) {
    let mut line = value.to_string();
    line.push('\n');
    let _ = tx.send(Ok(Bytes::from(line))).await;
}

pub(crate) async fn stream(
    State(api): State<Api>,
    headers: HeaderMap,
    req: axum::extract::Request,
) -> Response {
    if !authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let media = headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .map(|v| v.trim().to_ascii_lowercase());
    if media.as_deref() != Some("application/x-ndjson") {
        return ingress::refusal(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "application/x-ndjson required",
        );
    }
    if api.paused.load(std::sync::atomic::Ordering::SeqCst) {
        return ingress::refusal(StatusCode::CONFLICT, "paused; voice not admitted");
    }
    let Some(key) = non_empty_env("CRAFTMAX_MODEL_KEY").or_else(|| non_empty_env("OPENAI_API_KEY"))
    else {
        return ingress::refusal(
            StatusCode::SERVICE_UNAVAILABLE,
            "transcription provider unavailable",
        );
    };
    let voice_turn = match ingress::voice_turn(&headers) {
        Ok(t) => t,
        Err(e) => return ingress::refusal(StatusCode::BAD_REQUEST, e),
    };
    let start_fence = match api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|t| t.ingress_fence())
    {
        Ok(fence) => fence,
        Err(e) => return ingress::refusal(StatusCode::CONFLICT, e),
    };
    if let Err(e) = api
        .telemetry
        .lock()
        .map_err(|_| "inspection poisoned".to_string())
        .and_then(|mut t| t.claim_voice(&voice_turn))
    {
        return ingress::refusal(StatusCode::CONFLICT, e);
    }

    let (tx, rx) = mpsc::channel::<std::result::Result<Bytes, std::io::Error>>(32);
    let body_stream = req.into_body().into_data_stream();
    tokio::spawn(async move {
        handle_stream(api, key, voice_turn, start_fence, body_stream, tx).await;
    });

    (
        StatusCode::OK,
        [
            ("content-type", "application/x-ndjson"),
            ("cache-control", "no-store"),
        ],
        Body::from_stream(futures_util::stream::unfold(rx, |mut rx| async move {
            rx.recv().await.map(|item| (item, rx))
        })),
    )
        .into_response()
}

async fn emit_partial(
    api: &Api,
    tx: &mpsc::Sender<std::result::Result<Bytes, std::io::Error>>,
    last_partial: &mut String,
    voice_turn: &str,
    p: String,
) {
    if p == *last_partial {
        return;
    }
    *last_partial = p.clone();
    let hud_p: String = p
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let _ = ingress::publish_hud_internal(api, "partial", &hud_p, Some(voice_turn), true);
    emit_line(tx, json!({"type":"partial","text":p})).await;
}

type WsConn =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;
type WsSink = futures_util::stream::SplitSink<WsConn, Message>;
type WsStream = futures_util::stream::SplitStream<WsConn>;

async fn connect_realtime(ws_url: &str, api_key: &str) -> Option<(WsSink, WsStream)> {
    let mut req = ws_url.into_client_request().ok()?;
    let auth = format!("Bearer {api_key}").parse().ok()?;
    req.headers_mut().insert("Authorization", auth);
    let (ws, _) = tokio::time::timeout(RT_TIMEOUT, tokio_tungstenite::connect_async(req))
        .await
        .ok()?
        .ok()?;
    let (mut sink, mut source) = ws.split();
    let lang = non_empty_env("VOICE_STT_LANGUAGE");
    let update = transcription_session_update(&VoiceContext::default(), lang.as_deref()).ok()?;
    sink.send(Message::Text(update.to_string().into()))
        .await
        .ok()?;
    let deadline = tokio::time::Instant::now() + RT_TIMEOUT;
    loop {
        let msg = tokio::time::timeout_at(deadline, source.next())
            .await
            .ok()??
            .ok()?;
        if let Message::Text(text) = msg
            && let Ok(v) = serde_json::from_str::<Value>(&text)
        {
            if v["type"] == "session.updated" {
                return Some((sink, source));
            }
            if v["type"] == "error" {
                return None;
            }
        }
    }
}

async fn handle_stream(
    api: Api,
    key: String,
    voice_turn: String,
    start_fence: Value,
    mut body_stream: axum::body::BodyDataStream,
    tx: mpsc::Sender<std::result::Result<Bytes, std::io::Error>>,
) {
    let ws_url = realtime_ws_url();
    let mut ws_task = ws_url.as_deref().map(|u| {
        let u = u.to_string();
        let k = key.clone();
        tokio::spawn(async move { connect_realtime(&u, &k).await })
    });
    let mut ws_sink: Option<WsSink> = None;
    let mut ws_source: Option<WsStream> = None;
    let mut ws_dead = ws_task.is_none();
    let mut ws_backlog: Vec<String> = Vec::new();
    let mut segs = Segments::default();
    let mut pcm_buf: Vec<u8> = Vec::new();
    let mut line_buf: Vec<u8> = Vec::new();
    let mut raw_bytes: usize = 0;
    let mut commit_timing: Option<Value> = None;
    let mut last_partial = String::new();

    loop {
        tokio::select! {
            ws_res = async { ws_task.as_mut().unwrap().await }, if ws_task.is_some() => {
                ws_task = None;
                match ws_res {
                    Ok(Some((mut s, r))) => {
                        for audio in ws_backlog.drain(..) {
                            let msg = json!({"type":"input_audio_buffer.append","audio":audio});
                            if s.send(Message::Text(msg.to_string().into())).await.is_err() {
                                ws_dead = true;
                                break;
                            }
                        }
                        if !ws_dead { ws_sink = Some(s); ws_source = Some(r); }
                    }
                    _ => { ws_dead = true; ws_backlog.clear(); }
                }
            }
            ws_msg = async { ws_source.as_mut().unwrap().next().await }, if ws_source.is_some() && !ws_dead => {
                match ws_msg {
                    Some(Ok(Message::Text(txt))) => {
                        if let Ok(e) = serde_json::from_str::<Value>(&txt)
                            && let Some(p) = apply_rt_event(&e, &mut segs, &mut ws_dead)
                        {
                            emit_partial(&api, &tx, &mut last_partial, &voice_turn, p).await;
                        }
                    }
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => ws_dead = true,
                    _ => {}
                }
            }
            chunk = body_stream.next() => {
                let Some(chunk_res) = chunk else { break; };
                let Ok(bytes) = chunk_res else { return; };
                raw_bytes = raw_bytes.saturating_add(bytes.len());
                if raw_bytes > MAX_PCM_REQ_BYTES {
                    emit_line(&tx, json!({"type":"error","error":"Voice request too large"})).await;
                    return;
                }
                line_buf.extend_from_slice(&bytes);
                while let Some(pos) = line_buf.iter().position(|&b| b == b'\n') {
                    if pos > MAX_LINE_BYTES {
                        emit_line(&tx, json!({"type":"error","error":"Voice line too large"})).await;
                        return;
                    }
                    let line = line_buf.drain(..=pos).collect::<Vec<u8>>();
                    let Ok(frame) = serde_json::from_slice::<Value>(&line[..pos]) else { return; };
                    match frame["type"].as_str() {
                        Some("pcm") => {
                            let Some(b64) = frame["audio"].as_str().filter(|s| s.len() <= 6400) else { return; };
                            let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(b64) else { return; };
                            if decoded.is_empty() || decoded.len() % 2 != 0 || pcm_buf.len() + decoded.len() > MAX_PCM_BYTES {
                                emit_line(&tx, json!({"type":"error","error":"Invalid or oversized PCM"})).await;
                                return;
                            }
                            pcm_buf.extend_from_slice(&decoded);
                            segs.uncommitted_bytes += decoded.len();
                            segs.total_bytes += decoded.len();
                            if !ws_dead {
                                if let Some(sink) = ws_sink.as_mut() {
                                    let msg = json!({"type":"input_audio_buffer.append","audio":b64});
                                    if sink.send(Message::Text(msg.to_string().into())).await.is_err() {
                                        ws_dead = true;
                                    }
                                } else {
                                    ws_backlog.push(b64.to_string());
                                }
                            }
                        }
                        Some("commit") => {
                            let t = frame.get("timing").cloned().filter(|v| !v.is_null());
                            if t.as_ref().is_some_and(|v| !v.is_object() || v.to_string().len() > 2048) {
                                return;
                            }
                            commit_timing = Some(t.unwrap_or_else(|| json!({})));
                            break;
                        }
                        _ => return,
                    }
                }
                if line_buf.len() > MAX_LINE_BYTES { return; }
                if commit_timing.is_some() { break; }
            }
        }
    }

    let Some(timing) = commit_timing else {
        return; // Client disconnected / cancelled without commit.
    };
    if pcm_buf.is_empty() || pcm_buf.len() % 2 != 0 {
        emit_line(&tx, json!({"type":"error","error":"Empty PCM capture"})).await;
        return;
    }
    let peak_rms = pcm_peak_window_rms(&pcm_buf);
    if pcm_buf.len() < 4800 || peak_rms < 80.0 {
        if let Some(task) = ws_task.take() {
            task.abort();
        }
        let _ = ingress::publish_hud_internal(&api, "clear", "", Some(&voice_turn), false);
        emit_line(
            &tx,
            json!({"type":"error","ok":false,"accepted":false,"error":"No speech detected"}),
        )
        .await;
        return;
    }

    if let Some(task) = ws_task.take()
        && let Ok(Some((s, r))) = tokio::time::timeout(Duration::from_secs(2), task)
            .await
            .unwrap_or(Ok(None))
    {
        ws_sink = Some(s);
        ws_source = Some(r);
        for audio in ws_backlog.drain(..) {
            if let Some(sink) = ws_sink.as_mut()
                && sink
                    .send(Message::Text(
                        json!({"type":"input_audio_buffer.append","audio":audio})
                            .to_string()
                            .into(),
                    ))
                    .await
                    .is_err()
            {
                ws_dead = true;
                break;
            }
        }
    }

    let mut transcript = String::new();
    if !ws_dead && let (Some(mut sink), Some(mut source)) = (ws_sink, ws_source) {
        if segs.uncommitted_bytes > 0 && segs.uncommitted_bytes < 4800 {
            let pad = vec![0u8; 4800 - segs.uncommitted_bytes];
            let b64 = base64::engine::general_purpose::STANDARD.encode(&pad);
            let _ = sink
                .send(Message::Text(
                    json!({"type":"input_audio_buffer.append","audio":b64})
                        .to_string()
                        .into(),
                ))
                .await;
        }
        if segs.uncommitted_bytes > 0 {
            segs.pending += 1;
            let _ = sink
                .send(Message::Text(
                    json!({"type":"input_audio_buffer.commit"})
                        .to_string()
                        .into(),
                ))
                .await;
        }
        let deadline = tokio::time::Instant::now() + RT_TIMEOUT;
        while !ws_dead && (!segs.all_done()) {
            match tokio::time::timeout_at(deadline, source.next()).await {
                Ok(Some(Ok(Message::Text(txt)))) => {
                    if let Ok(e) = serde_json::from_str::<Value>(&txt)
                        && let Some(p) = apply_rt_event(&e, &mut segs, &mut ws_dead)
                    {
                        emit_partial(&api, &tx, &mut last_partial, &voice_turn, p).await;
                    }
                }
                _ => break,
            }
        }
        if !ws_dead && segs.all_done() {
            transcript = segs.text();
        }
    }

    if transcript.trim().is_empty() {
        let wav = Bytes::from(pcm_wav(&pcm_buf));
        transcript = match tokio::task::spawn_blocking(move || ingress::transcribe(wav)).await {
            Ok(Ok(t)) => t,
            Ok(Err(e)) => {
                emit_line(&tx, json!({"type":"error","error":e})).await;
                return;
            }
            Err(_) => {
                emit_line(
                    &tx,
                    json!({"type":"error","error":"transcription worker unavailable"}),
                )
                .await;
                return;
            }
        };
    }

    let english_only = is_english_stt_language();
    if is_whisper_silence_hallucination(&transcript, english_only, peak_rms) {
        let _ = ingress::publish_hud_internal(&api, "clear", "", Some(&voice_turn), false);
        emit_line(
            &tx,
            json!({"type":"error","ok":false,"accepted":false,"error":"No speech detected"}),
        )
        .await;
        return;
    }

    match ingress::admit_voice_transcript(&api, voice_turn, start_fence, transcript, Some(timing))
        .await
    {
        Ok(res) => emit_line(&tx, json!({"type":"result","ok":true,"accepted":true,"text":res.text,"correlation_id":res.correlation_id,"steering":res.steering})).await,
        Err((_, e)) => {
            emit_line(
                &tx,
                json!({"type":"error","ok":false,"accepted":false,"error":e}),
            )
            .await
        }
    }
}

fn apply_rt_event(e: &Value, segs: &mut Segments, ws_dead: &mut bool) -> Option<String> {
    let t = e["type"].as_str()?;
    if t == "error" {
        if e["error"]["code"] == "input_audio_buffer_commit_empty"
            && segs.pending > 0
            && !segs.map.is_empty()
        {
            segs.pending -= 1;
            return None;
        }
        *ws_dead = true;
        return None;
    }
    if t == "conversation.item.input_audio_transcription.failed" {
        *ws_dead = true;
        return None;
    }
    if t == "input_audio_buffer.speech_stopped" {
        let end_ms = e["audio_end_ms"].as_f64().unwrap_or(0.0);
        let kept = segs
            .total_bytes
            .saturating_sub((end_ms * 48.0).round() as usize);
        segs.uncommitted_bytes = segs.uncommitted_bytes.min(kept);
        if let Some(id) = e["item_id"].as_str() {
            segs.vad_items.insert(id.into());
            segs.map.entry(id.into()).or_insert_with(|| {
                let idx = segs.next;
                segs.next += 1;
                Segment {
                    index: idx,
                    ..Default::default()
                }
            });
        }
        return None;
    }
    if t == "input_audio_buffer.committed" {
        if let Some(id) = e["item_id"].as_str() {
            if !segs.vad_items.remove(id) {
                if segs.pending > 0 {
                    segs.pending -= 1;
                } else {
                    segs.uncommitted_bytes = 0;
                }
            }
            segs.map.entry(id.into()).or_insert_with(|| {
                let idx = segs.next;
                segs.next += 1;
                Segment {
                    index: idx,
                    ..Default::default()
                }
            });
        }
        return None;
    }
    if t == "conversation.item.input_audio_transcription.delta"
        || t == "conversation.item.input_audio_transcription.completed"
    {
        let id = e["item_id"].as_str()?;
        let seg = segs.map.entry(id.into()).or_insert_with(|| {
            let idx = segs.next;
            segs.next += 1;
            Segment {
                index: idx,
                ..Default::default()
            }
        });
        if t.ends_with(".completed") {
            seg.text = e["transcript"].as_str().unwrap_or_default().into();
            seg.done = true;
        } else {
            seg.text.push_str(e["delta"].as_str().unwrap_or_default());
        }
        return Some(segs.text());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcm_wav_wraps_24khz_mono_and_rt_segments_merge_with_empty_commit_tolerance() {
        let wav = pcm_wav(&[1, 2, 3, 4]);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(wav[4..8].try_into().unwrap()), 40);
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 24000);
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 4);

        let mut segs = Segments::default();
        let mut dead = false;
        assert_eq!(
            apply_rt_event(
                &json!({"type":"input_audio_buffer.speech_stopped","item_id":"i1","audio_end_ms":100}),
                &mut segs,
                &mut dead
            ),
            None
        );
        assert_eq!(
            apply_rt_event(&json!({"type":"conversation.item.input_audio_transcription.delta","item_id":"i1","delta":"Hello "}), &mut segs, &mut dead).as_deref(),
            Some("Hello")
        );
        assert_eq!(
            apply_rt_event(&json!({"type":"conversation.item.input_audio_transcription.completed","item_id":"i1","transcript":"Hello Pip."}), &mut segs, &mut dead).as_deref(),
            Some("Hello Pip.")
        );
        segs.pending = 1;
        assert_eq!(
            apply_rt_event(
                &json!({"type":"error","error":{"code":"input_audio_buffer_commit_empty"}}),
                &mut segs,
                &mut dead
            ),
            None
        );
        assert!(!dead && segs.all_done());
        // If segment 2 starts/fails after segment 1 completed, all_done() is false so WAV fallback runs.
        assert_eq!(
            apply_rt_event(&json!({"type":"conversation.item.input_audio_transcription.delta","item_id":"i2","delta":"plus"}), &mut segs, &mut dead).as_deref(),
            Some("Hello Pip. plus")
        );
        assert!(!segs.all_done());
    }

    #[test]
    fn normalize_timing_rounds_float_timestamps_to_profile_integers() {
        let normalized = ingress::normalize_timing(json!({
            "t_ptt_press": 1797500700123.6,
            "t_ptt_release": 1797500701456.2,
            "ok_int": 42
        }));
        assert_eq!(normalized["t_ptt_press"].as_u64(), Some(1797500700124));
        assert_eq!(normalized["t_ptt_release"].as_u64(), Some(1797500701456));
        assert_eq!(normalized["ok_int"].as_u64(), Some(42));
    }

    #[tokio::test]
    async fn pcm_silence_and_whisper_hallucination_gates_reject_dead_air_and_junk() {
        let silent = vec![0u8; 4800];
        assert!(pcm_peak_window_rms(&silent) < 80.0);
        // 3.5s silence + 0.5s speech burst must NOT be diluted below gate threshold.
        let mut sparse_speech = vec![0u8; 24000 * 2 * 3];
        sparse_speech.extend(vec![1u8; 16000]);
        assert!(pcm_peak_window_rms(&sparse_speech) >= 80.0);
        let speech_like = vec![1u8; 4800]; // 0x0101 = 257 amplitude (matches test harness PCM)
        assert!(pcm_peak_window_rms(&speech_like) >= 80.0);
        assert!(is_whisper_silence_hallucination(
            "영상편집 박진주",
            true,
            257.0
        ));
        assert!(is_whisper_silence_hallucination(
            "Thank you for having me.",
            true,
            257.0
        ));
        assert!(is_whisper_silence_hallucination("Bye.", true, 120.0));
        assert!(!is_whisper_silence_hallucination("Thanks.", true, 260.0));
        assert!(!is_whisper_silence_hallucination("Follow me.", true, 257.0));

        // Stream-level test: silent PCM with valid commit rejects before upstream STT with "No speech detected".
        let root = tempfile::tempdir().unwrap();
        let (owner_tx, _owner_rx) = crate::mailbox::channel::<super::Work>();
        let (events, _) = tokio::sync::broadcast::channel(8);
        let api = super::Api {
            telemetry: crate::telemetry::Telemetry::open(root.path()).unwrap(),
            tx: owner_tx,
            events,
            fabric: None,
            rcon: None,
            last_hud_partial: Default::default(),
            authority: "test".into(),
            paused: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            control: Default::default(),
        };
        let (tx, mut rx) = tokio::sync::mpsc::channel(8);
        let silent_frame = json!({
            "type": "pcm",
            "audio": base64::engine::general_purpose::STANDARD.encode(&silent)
        })
        .to_string();
        let commit_frame = json!({"type": "commit", "timing": {}}).to_string();
        let body = format!("{silent_frame}\n{commit_frame}\n");
        handle_stream(
            api,
            String::new(),
            "a".repeat(32),
            json!({}),
            Body::from(body).into_data_stream(),
            tx,
        )
        .await;
        let line = rx.recv().await.unwrap().unwrap();
        let msg: Value = serde_json::from_slice(&line).unwrap();
        assert_eq!(msg["type"], "error");
        assert_eq!(msg["accepted"], false);
        assert_eq!(msg["error"], "No speech detected");
    }
}
