# Minecraft product planning and presentation

Kind: normative

- **product.voice-response-lifecycle** A successfully spoken Minecraft response closes its conversational turn immediately, without waiting for a build receipt or post-speech idle timeout. The build retains its own lifecycle; later speech uses proactive updates. Mood alone does not count as an answer. Witness: examples/coglet-companion/src/daemon/face/turn_tests.rs
- **product.rapid-build-refinement** Rapid Fast-classified wall refinements preserve the house goal and receipt-backed progress, fence stale drafts and classifications, and expose all follow-up requests to Slow without cancelling the build. Witness: coglets/minecraft-product/tests/rapid_build_edits.rs

- **product.live-rebuild-grounding** Explicit whole-structure replacement is classified by Slow, resets sticky preservation only with replace_existing:true and preserve_existing:false, and is guided to use historical world memory only as a structure-query seed. Deriving the clear box from live bounds and materials, and classifying extensions as preservation, are planner guidance that code does not enforce. Witness: coglets/minecraft-product/tests/stories_preservation.rs
- **product.non-retained-plan-progress** The companion broadcasts advisory parcel progress while awaiting plan receipts without guest product.report calls, retained panel entries or sequence numbers. Progress is fenced by current action authority and the HUD mission; voice keeps priority. Receipts alone determine execution results. Witness: examples/coglet-companion/src/product_loop/program_progress_tests.rs, examples/coglet-companion/src/rcon/tests.rs

- **product.built-part-manifest** Completed, non-superseded build plans retain exact per-part geometry independently of summarized receipts in the goal ledger and carried follow-up goals. Same-ID children union within a plan; a later completed plan replaces that ID. The manifest evicts oldest entries above 24 parts or 1536 serialized bytes; it is historical geometry, not live occupancy or edit authority. Witness: coglets/minecraft-product/tests/built_parts.rs
