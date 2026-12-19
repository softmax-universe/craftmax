D1b current-main requalification (d8e38618)

Source: d8e386180 (full source hashes are retained in each JSONL row). #1207/#1209 changed AreaWork.java after the ad95296b2 capture, so the exact-source gate rejected main again. The ad95296b2 capture is retained as d1b-main-ad95296b-fresh-product-stories.jsonl and registered in the retained-source table.

Rebuilt the adapter (adapter/gradlew jar -x test, Temurin 25) and ran d1b-main-d8e38618-capture.mjs against an isolated disposable Paper 26.4 with fill-area enabled. All three story IDs ran for minor and adult classes: exit 0, empty stderr, 840-path source manifest unchanged during capture. Output promoted unmodified; no gate relaxed.
