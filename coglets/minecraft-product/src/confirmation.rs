/// True for a short reply that only confirms or clarifies the previous request
/// ("Yes, that's what I meant") rather than stating a new one. Every word must
/// be confirmation filler, so "yes, build a castle" stays a new request.
pub fn is_confirmation(intent: &str) -> bool {
    const FILLER: [&str; 50] = [
        "yes",
        "yeah",
        "yep",
        "yup",
        "ya",
        "ok",
        "okay",
        "sure",
        "correct",
        "right",
        "exactly",
        "absolutely",
        "definitely",
        "affirmative",
        "indeed",
        "please",
        "do",
        "it",
        "go",
        "ahead",
        "that",
        "that's",
        "thats",
        "this",
        "is",
        "was",
        "what",
        "i",
        "meant",
        "mean",
        "want",
        "wanted",
        "thanks",
        "thank",
        "you",
        "so",
        "just",
        "the",
        "one",
        "sir",
        "thing",
        "proceed",
        "continue",
        "of",
        "sounds",
        "good",
        "great",
        "fine",
        "perfect",
        "alright",
    ];
    let norm = intent.to_lowercase().replace('\u{2019}', "'");
    let words: Vec<&str> = norm
        .split(|c: char| !(c.is_alphanumeric() || c == '\''))
        .filter(|w| !w.is_empty())
        .collect();
    !words.is_empty()
        && words.len() <= 12
        && words.iter().all(|w| FILLER.contains(w))
        && words.iter().any(|w| {
            matches!(
                *w,
                "yes"
                    | "yeah"
                    | "yep"
                    | "yup"
                    | "ya"
                    | "ok"
                    | "okay"
                    | "sure"
                    | "correct"
                    | "right"
                    | "exactly"
                    | "absolutely"
                    | "definitely"
                    | "affirmative"
                    | "indeed"
                    | "meant"
                    | "mean"
                    | "want"
                    | "wanted"
                    | "go"
                    | "do"
                    | "proceed"
                    | "continue"
                    | "good"
                    | "great"
                    | "fine"
                    | "perfect"
                    | "alright"
            )
        })
}
/// Only short owner continuation cues; never turn a replacement into a nudge.
pub(super) fn is_incomplete_nudge(text: &str) -> bool {
    let t = text
        .trim()
        .trim_end_matches(['.', '!', '?'])
        .to_lowercase()
        .replace('’', "'");
    matches!(
        t.as_str(),
        "you're not done"
            | "not done"
            | "you missed a spot"
            | "missed a spot"
            | "keep going"
            | "finish it"
            | "keep clearing"
    )
}
pub(super) fn append_nudge(base: &str, nudge: &str) -> String {
    let base = base
        .split_once(" — owner follow-up: ")
        .map_or(base, |(base, _)| base);
    format!("{base} — owner follow-up: {nudge}")
}
