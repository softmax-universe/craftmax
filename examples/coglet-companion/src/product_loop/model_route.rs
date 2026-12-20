//! Role-local overrides. Generic/legacy model settings belong to Slow only.
pub(crate) fn explicit(fast: bool, env: impl Fn(&str) -> Option<String>) -> Option<String> {
    if fast {
        env("CRAFTMAX_FAST_MODEL")
    } else {
        env("CRAFTMAX_SLOW_MODEL")
            .or_else(|| env("CRAFTMAX_MODEL"))
            .or_else(|| env("LLM_MODEL"))
            .or_else(|| env("OPENAI_MODEL"))
    }
}

/// Canonical default model ID for the Slow planner, shared by `daemon::settings`
/// and `product_loop`. Returns `""` only when no planner credentials are configured.
pub(crate) fn default_slow_planner(env: impl Fn(&str) -> Option<String>) -> String {
    if let Some(m) = explicit(false, &env) {
        return m;
    }
    let has_openai_or_custom =
        env("CRAFTMAX_MODEL_KEY").is_some() || env("OPENAI_API_KEY").is_some();
    let has_openrouter = env("OPENROUTER_API_KEY").is_some();
    let openrouter_only = env("CRAFTMAX_MODEL_URL").is_none()
        && env("OPENAI_BASE_URL").is_none()
        && has_openrouter
        && !has_openai_or_custom;
    if openrouter_only {
        "openai/gpt-6.2-sol".into()
    } else if has_openai_or_custom || has_openrouter {
        "gpt-5.4".into()
    } else {
        String::new()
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
    #[test]
    fn default_slow_planner_matches_provider_precedence() {
        assert_eq!(default_slow_planner(|_| None), "");
        assert_eq!(
            default_slow_planner(|k| (k == "OPENAI_API_KEY").then(|| "k".into())),
            "gpt-5.4"
        );
        assert_eq!(
            default_slow_planner(|k| (k == "OPENROUTER_API_KEY").then(|| "k".into())),
            "openai/gpt-6.2-sol"
        );
        assert_eq!(
            default_slow_planner(|k| match k {
                "OPENROUTER_API_KEY" => Some("k".into()),
                "CRAFTMAX_SLOW_MODEL" => Some("openai/gpt-6.3-astra".into()),
                _ => None,
            }),
            "openai/gpt-6.3-astra"
        );
    }
}
