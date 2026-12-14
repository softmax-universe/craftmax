//! Owner steering cues and planner context; no dispatch authority.
use super::has_word;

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
