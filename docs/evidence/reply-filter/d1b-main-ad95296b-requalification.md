D1b current-main requalification

Source: ad95296b2 (full source hashes are retained in each JSONL row).

PR #1173 merged successfully, but its 836-file capture predates four Java source files added by #1179. The unchanged exact-source gate correctly rejected the merged tree. This follow-up preserves that capture as d1b-pr1173-product-stories.jsonl and replaces current qualification with six real executions against the current 840-file source manifest.

Built the Paper adapter with demo/jdk.sh and adapter/gradlew jar -x test. Ran d1b-main-ad95296b-capture.mjs against an isolated disposable Paper instance with fill-area enabled (MC 32665, RCON 32675, adapter 32680). All three public story IDs ran for minor and adult classes with exit 0 and empty stderr; the source manifest stayed unchanged throughout capture. Raw attempt and fresh capture files retain the output. No hashes or transcripts were synthesized.

Verification: node --test evals/test/d1b-product-evidence.test.mjs passed 185/185, including historical identity and current exact-source checks.

Also applied cargo fmt to the two companion Rust files rejected by Native Factory companion CI. This is formatting only; cargo fmt --package craftmax-coglet-companion -- --check now passes. No gate or acceptance rule was relaxed.
