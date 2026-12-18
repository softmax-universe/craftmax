//! Role-local overrides. Generic/legacy model settings belong to Slow only.
pub(super) fn explicit(fast: bool, env: impl Fn(&str) -> Option<String>) -> Option<String> {
    if fast {
        env("CRAFTMAX_FAST_MODEL")
    } else {
        env("CRAFTMAX_SLOW_MODEL")
            .or_else(|| env("CRAFTMAX_MODEL"))
            .or_else(|| env("LLM_MODEL"))
            .or_else(|| env("OPENAI_MODEL"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn legacy_slow_never_leaks_into_fast() {
        let env = |k: &str| match k {
            "LLM_MODEL" | "CRAFTMAX_MODEL" | "OPENAI_MODEL" => Some("gpt-5.4".into()),
            _ => None,
        };
        assert_eq!(explicit(true, env), None);
        assert_eq!(explicit(false, env).as_deref(), Some("gpt-5.4"));
    }
    #[test]
    fn role_overrides_are_independent() {
        let env = |k: &str| match k {
            "CRAFTMAX_FAST_MODEL" => Some("fast".into()),
            "CRAFTMAX_SLOW_MODEL" => Some("slow".into()),
            "LLM_MODEL" => Some("legacy".into()),
            _ => None,
        };
        assert_eq!(explicit(true, env).as_deref(), Some("fast"));
        assert_eq!(explicit(false, env).as_deref(), Some("slow"));
    }
}
