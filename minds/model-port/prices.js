// USD per million text tokens. OpenRouter public catalog snapshot 2026-12-14.
// https://openrouter.ai/api/v1/models ; host CRAFTMAX_LLM_PRICES overrides remain supported.
// Estimates exclude non-token fees; provider-reported USD takes precedence.
export const FRONTIER_PRICES = Object.freeze({
  "openrouter:openai/gpt-6.3-astra": {
    "input": 8.0,
    "cached_input": 0.39999999999999997,
    "output": 40.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 16.0,
        "cached_input": 0.7999999999999999,
        "output": 60.0
      }
    ]
  },
  "openai:gpt-6.3-astra": {
    "input": 8.0,
    "cached_input": 0.39999999999999997,
    "output": 40.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 16.0,
        "cached_input": 0.7999999999999999,
        "output": 60.0
      }
    ]
  },
  "openrouter:google/gemini-4-neon": {
    "input": 3.0,
    "cached_input": 0.15,
    "output": 15.0
  },
  "openrouter:openai/gpt-6.2-sol": {
    "input": 2.0,
    "cached_input": 0.09999999999999999,
    "output": 10.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 4.0,
        "cached_input": 0.19999999999999998,
        "output": 15.0
      }
    ]
  },
  "openai:gpt-6.2-sol": {
    "input": 2.0,
    "cached_input": 0.09999999999999999,
    "output": 10.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 4.0,
        "cached_input": 0.19999999999999998,
        "output": 15.0
      }
    ]
  },
  "openrouter:anthropic/claude-haiku-5.5": {
    "input": 0.09999999999999999,
    "cached_input": 0.01,
    "output": 0.5,
    "overrides": [
      {
        "min_prompt_tokens": 100000,
        "input": 0.5,
        "cached_input": 0.049999999999999996,
        "output": 2.5
      }
    ]
  },
  "openrouter:anthropic/claude-sonnet-5.5": {
    "input": 2.0,
    "cached_input": 0.09999999999999999,
    "output": 10.0
  },
  "openrouter:openai/gpt-6-luna": {
    "input": 0.09999999999999999,
    "cached_input": 0.01,
    "output": 0.5,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 0.19999999999999998,
        "cached_input": 0.02,
        "output": 0.75
      }
    ]
  },
  "openai:gpt-6-luna": {
    "input": 0.09999999999999999,
    "cached_input": 0.01,
    "output": 0.5,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 0.19999999999999998,
        "cached_input": 0.02,
        "output": 0.75
      }
    ]
  },
  "openrouter:anthropic/claude-opus-5.5": {
    "input": 4.0,
    "cached_input": 0.19999999999999998,
    "output": 20.0
  },
  "openrouter:google/gemini-3.8-flash": {
    "input": 0.8250000000000001,
    "cached_input": 0.0825,
    "output": 4.125
  },
  "openrouter:openai/gpt-5.4-nano": {
    "input": 0.19999999999999998,
    "cached_input": 0.02,
    "output": 1.25
  },
  "openai:gpt-5.4-nano": {
    "input": 0.19999999999999998,
    "cached_input": 0.02,
    "output": 1.25
  },
  "openrouter:openai/gpt-5.4-mini": {
    "input": 0.75,
    "cached_input": 0.075,
    "output": 4.5
  },
  "openai:gpt-5.4-mini": {
    "input": 0.75,
    "cached_input": 0.075,
    "output": 4.5
  },
  "openrouter:openai/gpt-5.4": {
    "input": 2.5,
    "cached_input": 0.25,
    "output": 15.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 5.0,
        "cached_input": 0.5,
        "output": 22.5
      }
    ]
  },
  "openai:gpt-5.4": {
    "input": 2.5,
    "cached_input": 0.25,
    "output": 15.0,
    "overrides": [
      {
        "min_prompt_tokens": 272000,
        "input": 5.0,
        "cached_input": 0.5,
        "output": 22.5
      }
    ]
  }
});
