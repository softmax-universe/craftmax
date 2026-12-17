export const deckStyles = `
:root {
  color-scheme: dark;
  --base:#10151d; --panel:#161f2b; --raised:#202d3b; --line:#354455;
  --text:#edf3f8; --muted:#a5b4c5; --accent:#85dfcb; --danger:#ffa1ac;
  font:13px/1.4 system-ui,-apple-system,sans-serif;
}
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0; color:var(--text); background:var(--base) }
button,input,select { font:inherit; color:var(--text); background:var(--raised); border:1px solid var(--line); border-radius:6px; padding:4px 9px }
button,select { cursor:pointer }
button:hover { border-color:var(--accent) }
button[aria-pressed=true] { border-color:var(--accent); color:var(--accent); background:#183333 }
p,h1,h2,h3 { margin:0 }
h2 { font-size:.95rem; color:var(--text) }
h3 { font-size:.86rem; color:var(--muted); text-transform:uppercase; letter-spacing:.04em }
pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:0; padding:7px 9px; background:var(--base); border:1px solid var(--line); border-radius:6px; font:12px/1.35 ui-monospace,monospace; max-height:170px; overflow:auto }
.muted { color:var(--muted); font-size:12px }
.craftmax-deck { min-height:100dvh; display:grid; grid-template-rows:auto minmax(0,1fr) }
.topbar { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:8px 12px; background:var(--panel); border-bottom:1px solid var(--line) }
.topbar h1 { font-size:1rem; letter-spacing:.01em }
.badge { font-size:12px; color:var(--accent); background:#183333; border:1px solid #2b5955; border-radius:999px; padding:2px 9px }
.pill { font-size:12px; background:var(--raised); border:1px solid var(--line); border-radius:999px; padding:2px 9px; white-space:nowrap }
#stop { color:var(--danger) }
#workspace { display:grid; grid-template-columns:minmax(320px,var(--split,44%)) 8px minmax(360px,1fr); min-height:0 }
#splitter { cursor:col-resize; touch-action:none; background:var(--base); border-inline:1px solid var(--line) }
#splitter:hover { background:var(--raised) }
@media (max-width:900px) {
  #workspace { grid-template-columns:1fr }
  #splitter { display:none }
}
.col { display:flex; flex-direction:column; gap:10px; padding:10px 12px; min-width:0; min-height:0; overflow:auto }
section { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:10px 12px; display:grid; gap:8px; min-width:0 }
.row { display:flex; flex-wrap:wrap; align-items:center; gap:6px }
#chat-form { display:flex; gap:6px; align-items:center }
#input,#body { flex:1; min-width:110px; background:var(--base) }
#daemon { max-height:60px; font-size:11px; color:var(--muted) }
#chat-feed,.feed-list { display:grid; gap:6px; max-height:320px; overflow:auto }
.bubble { padding:7px 9px; border-radius:6px; background:var(--base); border:1px solid var(--line); border-inline-start:3px solid var(--accent); display:grid; gap:3px }
.bubble[data-tone=user] { border-inline-start-color:#a9d3f8; background:#14202e }
.bubble[data-tone=reply] { border-inline-start-color:#85dfcb }
.bubble[data-tone=thinking] { border-inline-start-color:#b9acff; background:#17182a }
.bubble[data-tone=tool] { border-inline-start-color:#e8bc71 }
.bubble[data-tone=error] { border-inline-start-color:#ffa1ac; background:#26161e }
.bubble-head { display:flex; justify-content:space-between; gap:8px; font-size:11px; color:var(--muted) }
.bubble-body { white-space:pre-wrap; overflow-wrap:anywhere; font-size:12.5px }
.mission { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:10px 12px; display:grid; gap:6px }
progress { width:100%; height:8px; accent-color:var(--accent) }
.phase-track { display:flex; flex-wrap:wrap; gap:6px; align-items:center }
.build-canvases { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(180px,1fr); gap:8px; align-items:start }
@media (max-width:1100px) { .build-canvases { grid-template-columns:1fr } }
canvas { width:100%; height:auto; display:block; border-radius:6px; background:#0b1219; border:1px solid var(--line) }
#build-canvas { max-height:320px }
#build-floor { max-height:220px }
#memory-canvas { max-height:110px }
.chips { display:flex; flex-wrap:wrap; gap:5px }
.chip { font-size:11.5px; padding:2px 7px; border-radius:5px; background:var(--base); border:1px solid var(--line) }
.kb-grid { display:grid; gap:6px; max-height:260px; overflow:auto; margin-top:6px }
.kb-card { padding:6px 8px; border-radius:6px; background:var(--base); border:1px solid var(--line); display:grid; gap:2px }
details summary { cursor:pointer; color:var(--muted); font-size:12px }
details[open] summary { margin-bottom:6px; color:var(--text) }
`;
