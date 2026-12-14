//! Owner steering cues and planner context; no dispatch authority.
fn has_word(hay: &str, word: &str) -> bool {
    hay.split(|c: char| !c.is_ascii_alphabetic()).any(|w| w.eq_ignore_ascii_case(word))
}

/// Additive cues extend the standing goal. Replacement/cancel cues still
/// override conflicting earlier instructions. Replacement wins when both match.
pub(super) fn additive_steering(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    let additive = t.contains("as well")
        || t.contains("and add")
        || has_word(&t, "also")
        || has_word(&t, "too");
    let replacement = t.contains("never mind")
        || has_word(&t, "instead")
        || has_word(&t, "stop")
        || has_word(&t, "cancel");
    additive && !replacement
}
pub(super) const STEER_ADDITIVE: &str = "\nAlso do this (keep all earlier unfinished work): ";
pub(super) const STEER_REPLACE: &str = "\nOwner adjustment (supersedes conflicting earlier instructions): ";
#[cfg(test)]
mod additive_steering_tests {
    use super::*;

    #[test]
    fn classifies_additive_vs_replacement_cues() {
        for text in [
            "Add some trees and animals as well.",
            "also add a dock",
            "and add some animals",
            "Add trees too",
        ] {
            assert!(additive_steering(text), "{text}");
        }
        for text in [
            "Follow me now instead",
            "stop",
            "never mind",
            "cancel the trees",
            "instead add trees as well",
            "Make the park five times larger",
        ] {
            assert!(!additive_steering(text), "{text}");
        }
    }
}