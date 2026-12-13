//! Host-only voice conditioning. No guest execution, journal or transcript persistence.
use coglet_llm::{
    realtime_token::{
        RealtimeProvider, RealtimeTokenConfig, RealtimeTokenMinter, transcription_session_update,
    },
    transcript_cleaner::{self, CleanerConfig, VoiceContext},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Context {
    app_name: String,
    active_goal: String,
    recent_turns: Vec<String>,
    entities: Vec<String>,
    domain_terms: Vec<String>,
}
impl From<Context> for VoiceContext {
    fn from(c: Context) -> Self {
        Self {
            app_name: c.app_name,
            active_goal: c.active_goal,
            recent_turns: c.recent_turns,
            entities: c.entities,
            domain_terms: c.domain_terms,
        }
    }
}
fn secret(_: &str) -> coglet_llm::Result<String> {
    std::env::var("OPENAI_API_KEY").map_err(|_| "voice provider secret unavailable".into())
}
pub struct Voice {
    cleaner: CleanerConfig,
}
impl Voice {
    pub fn new() -> Self {
        let mut cleaner = CleanerConfig::default();
        if let Ok(model) = std::env::var("VOICE_CLEANER_MODEL") {
            cleaner.model = model;
        }
        if let Ok(endpoint) = std::env::var("VOICE_CLEANER_ENDPOINT") {
            cleaner.endpoint = endpoint;
        }
        if let Ok(ms) = std::env::var("VOICE_CLEANER_TIMEOUT_MS") {
            if let Ok(ms) = ms.parse::<u64>() {
                cleaner.timeout = Duration::from_millis(ms.clamp(1, 600));
            }
        }
        if std::env::var("VOICE_CLEANER").as_deref() != Ok("off") {
            cleaner = cleaner
                .with_secret(&mut secret, "openai")
                .unwrap_or_default();
        }
        Self { cleaner }
    }
    pub fn realtime_session(&mut self, context: Context) -> Result<Value, String> {
        let context = VoiceContext::from(context);
        let language = std::env::var("VOICE_STT_LANGUAGE")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let mut update = transcription_session_update(&context, language.as_deref())?;
        let model = std::env::var("VOICE_STT_REALTIME_MODEL")
            .unwrap_or_else(|_| "gpt-4o-transcribe".into());
        if !matches!(
            model.as_str(),
            "gpt-4o-transcribe" | "gpt-4o-mini-transcribe"
        ) {
            return Err("unsupported Realtime STT model".into());
        }
        // Preserve continuous speech during a PTT hold; commit only the final tail.
        update["session"]["audio"]["input"]["turn_detection"] = json!({"type": "server_vad"});
        update["session"]["audio"]["input"]["transcription"]["model"] = json!(&model);
        let config = RealtimeTokenConfig {
            provider: RealtimeProvider::OpenAiRealtime,
            endpoint: std::env::var("VOICE_STT_TOKEN_ENDPOINT")
                .unwrap_or_else(|_| "https://api.openai.com/v1/realtime/client_secrets".into()),
            model,
            voice: None,
            secret_name: "openai".into(),
            ttl: Duration::from_secs(60),
            timeout: Duration::from_secs(4),
        };
        let mut minter = RealtimeTokenMinter::new_transcription(
            config,
            secret,
            &context,
            language.as_deref(),
            false,
        )?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| "invalid host clock")?
            .as_secs();
        // Preserve library-built hints for same-turn WAV fallback even if minting
        // fails. No retry: the provider may already have consumed the request.
        let mut result = match minter.mint(now) {
            Ok(token) => token.to_json(),
            Err(_) => json!({"unavailable":true}),
        };
        result["session_update"] = update;
        result["asr_prompt"] = json!(context.asr_prompt());
        Ok(result)
    }
    pub fn clean(&self, raw: &str, context: Context) -> Value {
        let result = transcript_cleaner::clean_transcript(raw, &context.into(), &self.cleaner);
        json!({"raw":result.raw,"cleaned":result.cleaned,"cleaner_ms":result.cleaner_ms,
            "changed":result.changed,"ok":!result.fallback,"fallback":result.fallback})
    }
}
