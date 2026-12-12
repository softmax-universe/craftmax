# Judge fixture and transport notes

Required invariant: these are active judge instructions, not retired evidence.
Read the relevant entries before reviewing trace, FSF, Deck HUD/voice, CB-4 or usage.
Relocation preserves every safety restriction; mock evidence still cannot prove
physical acceptance. The loaded judge note retains a mandatory topic index.

Provenance: entries below were relocated verbatim from `.repopt/notes/judge.md`
at main commit `4549f72860c4faf7909c7892b51b43d501b716ae`, lines 3–5, 9 and 15.
Only blank separators were omitted.

- Trace: `examples/aide-command-deck/test/trace.test.mjs`; attempts≠receipts, missing counts≠zero.
- FSF adapters != native: pin routes; fresh reconnect; no replay. Pause needs same-route adapter Stop receipt. FSF-3 != Work; terminal IDs never revive; no builder claims. `examples/aide-command-deck/fsf-{body,intent}.md`.
- Deck HUD required invariant: action bar is player PTT subtitles only; helper tasks, presence and busy status never write it. Verify immediate listening cursor, partial words, final 2s then blank, send-success dedupe, retry and serialized teardown. Voice: exact Host/Origin, 48-unit single-line labels, 3s live TTL, blur/cancel clear, ordered browser previews and cross-request admission/gesture fences (also late listening and late final after retirement). Node tests != live Paper HUD proof.
- CB-4: no-network tests `minds/test/{creative-critique,model-images}.test.js`: four exact PNGs, hostile replies, capped revisions, late cancellation; reviewed/exhausted=drafts. Recorded geometry≠live vision, approval or Paper proof.
- Usage: `minds/model-port/USAGE.md`; verify snapshot-model costs, no nested double count or reasoning double charge, unknown != zero, timer-only summary, zero/stale/in-flight presence fences, and packaged sidecar logging with read-only cwd.
