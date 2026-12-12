// Shared voice-upload bounds. A push-to-talk turn may last up to MAX_TURN_SECONDS.
// 24 kHz-class budget: 48 kHz mono 16-bit WAV is 96 kB/s (11.5 MB for 120 s) and
// stereo doubles that, so 24 MB covers 120 s of 48 kHz stereo while staying under
// OpenAI's 25 MB transcription upload limit. Native frames carry base64 (4/3).
export const MAX_TURN_SECONDS = 120;
export const MAX_STT_BYTES = 24_000_000;
export const OPENAI_STT_UPLOAD_LIMIT = 25_000_000;
export const MAX_AUDIO_BASE64 = 4 * Math.ceil(MAX_STT_BYTES / 3);
export const MAX_NATIVE_FRAME = MAX_AUDIO_BASE64 + 4096;
export const STT_DEADLINE_MS = 60_000;
