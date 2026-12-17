fn is_unfinished_nudge(words: &[&str]) -> bool {
    let mut slice = words;
    while matches!(slice.first().copied(), Some("no" | "hey" | "pip" | "please" | "ok" | "okay")) {
        slice = &slice[1..];
    }
    while matches!(slice.last().copied(), Some("please" | "pip" | "already")) {
        slice = &slice[..slice.len() - 1];
    }
    let norm: String = slice
        .iter()
        .map(|&w| match w {
            "youre" => "you're",
            "arent" => "aren't",
            "isnt" => "isn't",
            "didnt" => "didn't",
            "its" => "it's",
            "thats" => "that's",
            _ => w,
        })
        .collect::<Vec<_>>()
        .join(" ");
    matches!(
        norm.as_str(),
        "you're not done" | "you're not done yet" | "you are not done" | "you are not done yet" | "you aren't done" | "you aren't done yet"
        | "not done" | "not done yet" | "still not done"
        | "it's not done" | "it's not done yet" | "it isn't done" | "it isn't done yet" | "that's not done" | "that's not done yet"
        | "you're not finished" | "you're not finished yet" | "you are not finished" | "you are not finished yet" | "you aren't finished" | "you aren't finished yet"
        | "not finished" | "not finished yet" | "still not finished"
        | "it's not finished" | "it's not finished yet" | "it isn't finished" | "it isn't finished yet" | "that's not finished" | "that's not finished yet"
        | "you didn't finish" | "keep going" | "keep working" | "keep on going" | "finish it" | "finish that" | "finish up" | "finish this"
    )
}

/// True for a short reply that only confirms, clarifies, or nudges continuation of
/// the previous request ("Yes, that's what I meant", "You're not done", "Keep going")
/// rather than stating a new task.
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
    if words.is_empty() || words.len() > 12 {
        return false;
    }
    if is_unfinished_nudge(&words) {
        return true;
    }
    words.iter().all(|w| FILLER.contains(w))
        && words.iter().any(|w| matches!(*w, "yes" | "yeah" | "yep" | "yup" | "ya" | "ok" | "okay" | "sure"
            | "correct" | "right" | "exactly" | "absolutely" | "definitely" | "affirmative" | "indeed"
            | "meant" | "mean" | "want" | "wanted" | "go" | "do" | "proceed" | "continue"
            | "good" | "great" | "fine" | "perfect" | "alright"))
}
