# D1b requalification for Flightdeck #310 (Part of #310)

Adapter sources changed (BuildPreview.cancelDraft, GhostPreviews preview metadata and exact draft cancel, Codec), so the canonical rows were re-captured rather than hash-refreshed.

The previous canonical rows are retained byte-for-byte as `d1b-main-e92ecf2d-product-stories.jsonl`, validated against that Git object.

Six fresh public CLI executions (US-OWN-05/07/20, minor and adult) ran serially via `d1b-pr263-capture.mjs` against an owned disposable Paper 26.4 (fill_area, clear_area and blueprint enabled, rebuilt jar). All exited 0 with empty stderr and passed `checkStoryExecution` with the unchanged 733-path manifest. Elapsed seconds: 164.413, 161.857, 12.65, 12.276, 2.168, 2.239. The capture was repeated after a line-count-only reflow of `HelperBodies.java` (file-size ratchet) changed the source manifest hashes. Those outputs replace the canonical rows.

After integrating main at `889ec628`, the canonical main rows from `be7d0649` were preserved byte-for-byte as `d1b-main-be7d0649-product-stories.jsonl` and pinned to that historical source. Six fresh public CLI executions ran serially against the rebuilt merged-tree adapter on disposable Paper 26.4, using Node 24 and the same optional-operation settings. All exited 0, with empty stderr and passing `checkStoryExecution`; the complete manifest now has 735 paths. Elapsed seconds (US-OWN-05/07/20, minor then adult): 169.880, 163.495, 12.077, 11.984, 2.011, 2.098. These actual outputs replace the canonical rows; no historical output was rehashed.
