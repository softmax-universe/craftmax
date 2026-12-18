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
button,input,select,textarea { font:inherit; color:var(--text); background:var(--raised); border:1px solid var(--line); border-radius:5px; padding:3px 8px }
button,select { cursor:pointer }
button:disabled { cursor:default; opacity:.55 }
button:hover { border-color:var(--accent) }
button:focus-visible,select:focus-visible,input:focus-visible,[tabindex]:focus-visible { outline:2px solid var(--accent); outline-offset:1px }
button[aria-pressed=true] { border-color:var(--accent); color:var(--accent); background:#183333 }
p,h1,h2,h3,figure,dl { margin:0 }
h2 { font-size:.95rem; color:var(--text) }
h3 { font-size:.82rem; color:var(--muted); text-transform:uppercase; letter-spacing:.05em }
pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:0; padding:7px 9px; background:var(--base); border:1px solid var(--line); border-radius:6px; font:12px/1.38 ui-monospace,monospace; max-height:180px; overflow:auto }
small,.muted,.empty { color:var(--muted); font-size:12px }
.empty { padding:8px }
[data-tone] { --tone:#e8bc71; --tint:#b3791720 }
[data-tone=success] { --tone:#85dfb0; --tint:#3cbd7620 }
[data-tone=error] { --tone:#ffa1ac; --tint:#f0607820 }
[data-tone=thinking] { --tone:#b9acff; --tint:#8070db22 }
[data-tone=listening] { --tone:#87d8ed; --tint:#47afce20 }
[data-tone=user] { --tone:#a9d3f8; --tint:#4885b322 }
[data-tone=reply] { --tone:#85dfcb; --tint:#50ab9420 }
[data-tone=working] { --tone:#85dfcb; --tint:#50ab9420 }
[data-tone=info] { --tone:#a5b4c5; --tint:#35445530 }
.craftmax-deck { height:100dvh; overflow:hidden; display:grid; grid-template-rows:38px minmax(0,1fr) }
.topbar { position:relative; z-index:2; display:flex; flex-wrap:nowrap; align-items:center; gap:5px; padding:4px 8px; background:var(--panel); border-bottom:1px solid var(--line); min-width:0; height:38px }
.topbar > button,.topbar > span { white-space:nowrap; flex:none }
#roster-chips { display:flex; align-items:center; gap:4px; flex:1; min-width:0; overflow-x:auto; scrollbar-width:none }
#roster-chips::-webkit-scrollbar { display:none }
#roster-chips button { flex:none; max-width:165px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:12px; padding:2px 8px; border-radius:999px }
#stop { color:var(--danger) }
.badge { font-size:12px; color:var(--accent); background:#183333; border:1px solid #2b5955; border-radius:999px; padding:2px 9px }
.pill { font-size:12px; background:var(--raised); border:1px solid var(--line); border-radius:999px; padding:2px 9px; white-space:nowrap }
#connection { max-width:185px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
#spend-total { max-width:165px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-variant-numeric:tabular-nums }
#workspace { display:grid; min-width:0; min-height:0; overflow:hidden; grid-template-columns:minmax(280px,var(--split,44%)) 8px minmax(320px,1fr) }
#splitter { cursor:col-resize; touch-action:none; background:var(--base); border-inline:1px solid var(--line) }
#splitter:hover,#splitter:focus-visible { background:var(--raised) }
@media (max-width:740px) {
  #workspace { grid-template-columns:1fr; grid-template-rows:minmax(240px,48%) minmax(0,1fr) }
  #splitter { display:none }
}
#conversation { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; background:var(--base) }
.filter-strip { flex:none; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:5px; padding:5px 8px; background:var(--panel); border-bottom:1px solid var(--line) }
.filter-strip button { font-size:12px; padding:2px 7px }
.row { display:flex; flex-wrap:wrap; align-items:center; gap:5px; min-width:0 }
#vitals { flex:none; display:flex; align-items:center; gap:8px; padding:5px 10px; background:var(--panel); border-bottom:1px solid var(--line); font-size:12px; min-width:0 }
#helper-pill { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--accent) }
#body { flex:0 1 165px; min-width:96px; font-size:12px; background:var(--base); padding:2px 6px }
#chat-feed { flex:1; min-height:0; overflow-y:auto; overflow-anchor:none; padding:10px; display:flex; flex-direction:column; gap:7px }
#chat-feed > * { flex:none }
.bubble { padding:7px 10px; background:var(--panel); border:1px solid var(--line); border-radius:8px; border-inline-start:3px solid var(--tone,var(--accent)); overflow-wrap:anywhere; display:grid; gap:3px; max-width:94% }
.bubble[data-tone] { background:var(--tint); border-inline-start-color:var(--tone) }
.bubble.user { align-self:flex-end; background:#1c2e3a; border-inline-start-color:#a9d3f8; max-width:88% }
.bubble.thought { font-style:italic; color:var(--muted); border:1px dashed var(--tone,#b9acff); background:var(--tint); margin-inline:6px }
.bubble header { display:flex; align-items:baseline; gap:6px; font-size:11.5px; color:var(--tone,var(--accent)) }
.bubble header > span.muted { white-space:nowrap; flex:none }
.bubble.thought header { font-style:normal }
.feed-icon { color:var(--tone,var(--accent)); font-size:.9em }
.markdown p { margin:2px 0 }
.markdown ul { padding-inline-start:18px; margin:3px 0 }
.mc-chip,code { font-family:ui-monospace,monospace; font-size:12px; color:#aed9ee; background:#182430; border-radius:4px; padding:0 4px }
.hud-chip { display:inline-flex; gap:5px; align-items:center; align-self:flex-start; border-radius:999px; padding:2px 9px; font-size:12px; background:var(--tint); border:1px solid color-mix(in srgb,var(--tone) 45%,transparent); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.receipt { font-size:12px; background:#192431; border:1px solid var(--line); border-inline-start:2px solid var(--tone,var(--accent)); border-radius:6px; padding:4px 8px }
.receipt summary { cursor:pointer; color:var(--text) }
.composer { flex:none; padding:7px 9px; background:var(--panel); border-top:1px solid var(--line); display:grid; gap:5px }
#chat-form { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:5px; align-items:center }
#input-kind { background:var(--raised); font-size:12px; padding:4px 6px }
#input { width:100%; min-width:80px; background:var(--base); padding:5px 8px }
.primary { background:#286052; border-color:#45766a; color:#f2fbf8; font-weight:500; padding:4px 10px }
.primary:hover { background:#307261; border-color:var(--accent) }
.voice-bar { display:flex; flex-wrap:wrap; align-items:center; gap:5px; font-size:12px }
.voice-bar button { font-size:12px; padding:2px 8px }
#voice-subtitle { font-size:12px; color:#87d8ed; min-height:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
#voice-subtitle:empty { display:none }
.composer-meta { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px; font-size:11px; color:var(--muted) }
#admission:empty,#voice-status:empty { display:none }
#instrument-rack { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; background:var(--panel) }
#current-work { flex:none; padding:8px 12px; display:grid; gap:4px; border-bottom:1px solid var(--line); background:var(--panel) }
#current-work .work-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0 }
#current-work .work-head > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
#current-work .work-head > .row { flex:none; flex-wrap:nowrap }
#mission-intent { font-weight:600; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0 }
#mission-step-label { font-variant-numeric:tabular-nums; font-size:12px; color:var(--muted); white-space:nowrap }
#mission-progress { width:100%; height:4px; accent-color:var(--accent); appearance:none; background:#1e2a38; border-radius:999px; overflow:hidden; border:0 }
#mission-progress::-webkit-progress-bar { background:#1e2a38; border-radius:999px }
#mission-progress::-webkit-progress-value { background:var(--accent); border-radius:999px }
#mission-card[data-idle="true"] #mission-progress { opacity:.38; height:2px }
#mission-thought { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
#mission-thought:empty { display:none }
#rack-tabs { display:flex; flex:none; overflow-x:auto; gap:2px; padding:5px 8px 0; border-bottom:1px solid var(--line); background:var(--panel); scrollbar-width:none }
#rack-tabs::-webkit-scrollbar { display:none }
#rack-tabs [role=tab] { flex:none; white-space:nowrap; border:0; border-bottom:2px solid transparent; border-radius:5px 5px 0 0; background:transparent; color:var(--muted); padding:5px 10px; font-size:12.5px }
#rack-tabs [role=tab]:hover { color:var(--text) }
#rack-tabs [role=tab][aria-selected=true] { border-bottom-color:var(--accent); color:var(--text); background:var(--raised) }
.rack-badge { font-size:11px; border-radius:999px; padding:0 5px; background:var(--base); color:var(--muted); margin-left:5px; font-variant-numeric:tabular-nums }
.rack-badge:empty { display:none }
#rack-content { flex:1; min-height:0; overflow:hidden; background:var(--base) }
.instrument-body { height:100%; overflow-y:auto; padding:12px; display:flex; flex-direction:column; gap:10px; min-width:0; font-variant-numeric:tabular-nums }
.instrument-body > * { flex:none; min-width:0 }
.card { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:10px 12px; display:grid; gap:8px; min-width:0 }
.build-canvases { display:grid; grid-template-columns:minmax(0,1.55fr) minmax(200px,1fr); gap:10px; align-items:start }
@media (max-width:1050px) { .build-canvases { grid-template-columns:1fr } #build-floor { margin-inline:auto } }
canvas { display:block; border-radius:6px; background:#0b1219; border:1px solid var(--line) }
#build-canvas { width:100%; height:auto; aspect-ratio:900 / 500; touch-action:none; cursor:grab;
  background-color:#0b1219;
  background-image:linear-gradient(rgba(133,223,203,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(133,223,203,.045) 1px,transparent 1px);
  background-size:28px 28px }
#build-canvas:active { cursor:grabbing }
#build-floor { width:100%; max-width:340px; height:auto; aspect-ratio:3 / 2 }
#memory-canvas { width:100%; height:auto; aspect-ratio:900 / 96; touch-action:none; cursor:ew-resize }
.chips { display:flex; flex-wrap:wrap; gap:5px; align-items:center }
.chip { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; padding:2px 8px; border-radius:999px; background:var(--base); border:1px solid var(--line) }
.swatch { width:9px; height:9px; border-radius:2px; border:1px solid #ffffff33; flex:none }
.feed-list { display:grid; gap:6px; max-height:360px; overflow-y:auto }
.mem-card { padding:7px 9px; border-radius:6px; background:var(--base); border:1px solid var(--line); border-inline-start:3px solid var(--mem,var(--accent)); display:grid; gap:2px }
.mem-card[data-mem=timeline] { --mem:#87d8ed }
.mem-card[data-mem=world] { --mem:#85dfb0 }
.mem-card[data-mem=skills] { --mem:#b9acff }
.mem-card[data-mem=profile] { --mem:#f0c27a }
.mem-card[data-mem=updates] { --mem:#ff9ec1 }
.mem-head { display:flex; justify-content:space-between; gap:8px; font-size:11.5px; color:var(--muted) }
.bus-row { display:flex; align-items:center; gap:8px; padding:5px 8px; border-radius:6px; background:var(--base); border:1px solid var(--line); border-inline-start:3px solid var(--tone,var(--line)); font-size:12px; min-width:0 }
.bus-row[data-cat=actions] { --tone:#85dfcb }
.bus-row[data-cat=plans] { --tone:#b9acff }
.bus-row[data-cat=errors] { --tone:#ffa1ac; background:#26161e }
.bus-row[data-cat=state] { --tone:#87d8ed }
.bus-msg { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.repeat-pill { flex:none; font-size:11px; padding:0 6px; border-radius:999px; background:var(--raised); color:var(--accent); border:1px solid #2b5955 }
.kb-grid { display:grid; gap:6px; margin-top:4px }
.kb-card { padding:7px 9px; border-radius:6px; background:var(--base); border:1px solid var(--line); display:grid; gap:2px }
#settings-form { display:grid; gap:14px; margin-top:14px }
.setting-row { display:grid; gap:6px; min-width:0 }
.setting-row input, .setting-row select { width:100%; min-width:0; box-sizing:border-box }
#settings-status { min-height:1.5em }
details summary { cursor:pointer; color:var(--muted); font-size:12px; font-weight:500 }
details[open] summary { margin-bottom:6px; color:var(--text) }
`;
