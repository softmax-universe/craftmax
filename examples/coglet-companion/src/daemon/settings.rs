//! Daemon-local model selection. Credentials and endpoints never enter this store.
use super::*;
use axum::body::Bytes;
use serde::Serialize;
use std::{
    io::Write,
    path::Path,
    sync::{
        Arc, RwLock,
        atomic::{AtomicU64, Ordering},
    },
};

const REALTIME: &[&str] = &["gpt-4o-transcribe", "gpt-4o-mini-transcribe"];
const WAV: &[&str] = &["whisper-1", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"];
const PLANNER: &[&str] = &[
    "gpt-5.4",
    "gpt-5.4-mini",
    "openai/gpt-6.2-sol",
    "anthropic/claude-sonnet-5.5",
];
static NEXT_WRITE: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct ModelOverrides {
    pub planner_model: Option<String>,
    pub realtime_stt_model: Option<String>,
    pub wav_stt_model: Option<String>,
}

#[derive(Clone, Serialize)]
pub(crate) struct Models {
    pub planner_model: String,
    pub realtime_stt_model: String,
    pub wav_stt_model: String,
}

fn env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

#[derive(Serialize)]
struct Providers {
    custom_endpoint: bool,
    openrouter_configured: bool,
    openai_configured: bool,
    has_any_key: bool,
    realtime_stt_configured: bool,
    wav_stt_configured: bool,
}
impl Providers {
    fn current() -> Self {
        let custom_endpoint =
            env("CRAFTMAX_MODEL_URL").is_some() || env("OPENAI_BASE_URL").is_some();
        let craftmax = env("CRAFTMAX_MODEL_KEY").is_some();
        let openai = env("OPENAI_API_KEY").is_some();
        let openrouter = env("OPENROUTER_API_KEY").is_some();
        Self {
            custom_endpoint,
            openrouter_configured: openrouter,
            openai_configured: openai || (!custom_endpoint && craftmax),
            has_any_key: craftmax || openai || openrouter,
            realtime_stt_configured: super::pcm::realtime_ws_url().is_some()
                && (craftmax || openai),
            wav_stt_configured: craftmax || openai,
        }
    }
    fn planner_available(&self, id: &str) -> bool {
        if self.custom_endpoint {
            self.has_any_key
        } else if id.contains('/') {
            self.openrouter_configured
        } else {
            self.openai_configured
        }
    }
}

fn defaults() -> Models {
    let explicit = env("CRAFTMAX_MODEL")
        .or_else(|| env("LLM_MODEL"))
        .or_else(|| env("OPENAI_MODEL"));
    let router_default = env("CRAFTMAX_MODEL_URL").is_none()
        && env("OPENAI_BASE_URL").is_none()
        && env("OPENROUTER_API_KEY").is_some()
        && env("CRAFTMAX_MODEL_KEY").is_none()
        && env("OPENAI_API_KEY").is_none();
    Models {
        planner_model: explicit.unwrap_or_else(|| {
            if router_default {
                "openai/gpt-6.2-sol".into()
            } else {
                String::new()
            }
        }),
        realtime_stt_model: env("VOICE_STT_REALTIME_MODEL")
            .unwrap_or_else(|| "gpt-4o-transcribe".into()),
        wav_stt_model: "whisper-1".into(),
    }
}

fn normalize(value: &mut Option<String>, allowlist: Option<&[&str]>) -> Result<()> {
    let Some(id) = value else { return Ok(()) };
    if id.trim().is_empty() {
        *value = None;
        return Ok(());
    }
    if id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
    {
        return Err("invalid model ID (expected 1-128 ASCII model characters)".into());
    }
    if allowlist.is_some_and(|list| !list.contains(&id.as_str())) {
        return Err("unsupported transcription model".into());
    }
    Ok(())
}
impl ModelOverrides {
    fn normalize(&mut self) -> Result<()> {
        normalize(&mut self.planner_model, None)?;
        normalize(&mut self.realtime_stt_model, Some(REALTIME))?;
        normalize(&mut self.wav_stt_model, Some(WAV))
    }
    fn active(&self) -> Models {
        let mut models = defaults();
        if let Some(m) = &self.planner_model {
            models.planner_model = m.clone();
        }
        if let Some(m) = &self.realtime_stt_model {
            models.realtime_stt_model = m.clone();
        }
        if let Some(m) = &self.wav_stt_model {
            models.wav_stt_model = m.clone();
        }
        models
    }
    fn envelope(&self) -> Value {
        let providers = Providers::current();
        let planner: Vec<_> = PLANNER
            .iter()
            .map(|id| json!({"id":id,"available":providers.planner_available(id)}))
            .collect();
        let realtime: Vec<_> = REALTIME
            .iter()
            .map(|id| json!({"id":id,"available":providers.realtime_stt_configured}))
            .collect();
        let wav: Vec<_> = WAV
            .iter()
            .map(|id| json!({"id":id,"available":providers.wav_stt_configured}))
            .collect();
        json!({"ok":true,"active":self.active(),"defaults":defaults(),"overrides":self,
            "providers":providers,"presets":{"planner_model":planner,"realtime_stt_model":realtime,"wav_stt_model":wav}})
    }
}

#[derive(Clone)]
pub(crate) struct SettingsStore {
    overrides: Arc<RwLock<ModelOverrides>>,
    path: PathBuf,
}
impl SettingsStore {
    pub(crate) fn open(root: &Path) -> Self {
        let path = root.join("model-settings.json");
        let overrides = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<ModelOverrides>(&bytes).ok())
            .and_then(|mut value| value.normalize().ok().map(|()| value))
            .unwrap_or_default();
        Self {
            overrides: Arc::new(RwLock::new(overrides)),
            path,
        }
    }
    pub(crate) fn active(&self) -> Models {
        self.overrides
            .read()
            .expect("settings lock poisoned")
            .active()
    }
    fn envelope(&self) -> Value {
        self.overrides
            .read()
            .expect("settings lock poisoned")
            .envelope()
    }
    fn patch(&self, bytes: &[u8]) -> Result<Value> {
        let raw: Value = serde_json::from_slice(bytes).map_err(|_| "invalid settings JSON")?;
        if !raw.is_object() {
            return Err("settings patch must be an object".into());
        }
        let mut patch: ModelOverrides = serde_json::from_value(raw.clone())
            .map_err(|_| "unknown setting or invalid model type")?;
        patch.normalize()?;
        let providers = Providers::current();
        if let Some(id) = &patch.planner_model
            && !providers.planner_available(id)
        {
            return Err("planner provider unavailable".into());
        }
        if patch.realtime_stt_model.is_some() && !providers.realtime_stt_configured {
            return Err("realtime transcription provider unavailable".into());
        }
        if patch.wav_stt_model.is_some() && !providers.wav_stt_configured {
            return Err("WAV transcription provider unavailable".into());
        }
        // Hold the write guard across merge, atomic persistence, and swap. Readers
        // never see an unpersisted update; concurrent partial patches cannot clobber.
        let mut guard = self
            .overrides
            .write()
            .map_err(|_| "settings lock poisoned")?;
        let mut next = guard.clone();
        if raw.get("planner_model").is_some() {
            next.planner_model = patch.planner_model;
        }
        if raw.get("realtime_stt_model").is_some() {
            next.realtime_stt_model = patch.realtime_stt_model;
        }
        if raw.get("wav_stt_model").is_some() {
            next.wav_stt_model = patch.wav_stt_model;
        }
        let temp = self.path.with_file_name(format!(
            "model-settings.{}.{}.tmp",
            std::process::id(),
            NEXT_WRITE.fetch_add(1, Ordering::Relaxed)
        ));
        let persist = || -> std::io::Result<()> {
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(&temp)?;
            file.write_all(&serde_json::to_vec(&next)?)?;
            file.sync_all()?;
            std::fs::rename(&temp, &self.path)
        };
        if persist().is_err() {
            let _ = std::fs::remove_file(&temp);
            return Err("could not persist model settings".into());
        }
        *guard = next;
        Ok(guard.envelope())
    }
}

pub(super) async fn get_settings(State(api): State<Api>, headers: HeaderMap) -> Response {
    if !super::authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    Json(api.settings.envelope()).into_response()
}

pub(super) async fn post_settings(
    State(api): State<Api>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !super::authorized(&headers, &api) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match api.settings.patch(&body) {
        Ok(value) => Json(value).into_response(),
        Err(error) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"ok":false,"error":error})),
        )
            .into_response(),
    }
}
