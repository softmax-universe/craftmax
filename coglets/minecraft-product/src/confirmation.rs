use coglet_guest_rust::{Event, HostError};
use coglet_types::Value as Cbor;

/// True for a short reply that only confirms or clarifies the previous request
/// ("Yes, that's what I meant") rather than stating a new one. Every word must
/// be confirmation filler, so "yes, build a castle" stays a new request.
pub fn is_confirmation(intent: &str) -> bool {
    const FILLER: [&str; 50] = [
        "yes", "yeah", "yep", "yup", "ya", "ok", "okay", "sure", "correct", "right", "exactly",
        "absolutely", "definitely", "affirmative", "indeed", "please", "do", "it", "go", "ahead",
        "that", "that's", "thats", "this", "is", "was", "what", "i", "meant", "mean", "want",
        "wanted", "thanks", "thank", "you", "so", "just", "the", "one", "sir", "thing", "proceed", "continue", "of",
        "sounds", "good", "great", "fine", "perfect", "alright",
    ];
    let norm = intent.to_lowercase().replace('\u{2019}', "'");
    let words: Vec<&str> = norm
        .split(|c: char| !(c.is_alphanumeric() || c == '\''))
        .filter(|w| !w.is_empty())
        .collect();
    !words.is_empty()
        && words.len() <= 12
        && words.iter().all(|w| FILLER.contains(w))
        && words.iter().any(|w| matches!(*w, "yes" | "yeah" | "yep" | "yup" | "ya" | "ok" | "okay" | "sure"
            | "correct" | "right" | "exactly" | "absolutely" | "definitely" | "affirmative" | "indeed"
            | "meant" | "mean" | "want" | "wanted" | "go" | "do" | "proceed" | "continue"
            | "good" | "great" | "fine" | "perfect" | "alright"))
}

pub(crate) fn concierge_reply(e: &Event) -> Result<Option<String>, HostError> {
    e.payload.get("concierge_reply").map(|v| {
        let reply = v.as_text().filter(|s| bounded(s, 1200)).ok_or_else(bad)?;
        Ok(reply.to_owned())
    }).transpose()
}

pub(crate) fn clip_chars(s: &str, cap: usize) -> String {
    s.chars().take(cap).collect()
}

pub(crate) fn bad() -> HostError {
    HostError::InvalidArgument
}

pub(crate) fn text<'a>(e: &'a Event, key: &str) -> Result<&'a str, HostError> {
    e.payload.get(key).and_then(Cbor::as_text).ok_or_else(bad)
}

pub(crate) fn bounded(s: &str, cap: usize) -> bool {
    !s.trim().is_empty() && s.len() <= cap && !s.chars().any(|c| c.is_control() && c != '\n')
}
