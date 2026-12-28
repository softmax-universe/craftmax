export const deckStyles = `
:root {
  color-scheme: dark;
  --base:#101213; --panel:#171a1b; --raised:#212627; --line:#353e40; --line-subtle:#272e30;
  --text:#ecf2f8; --muted:#91a4b8; --accent:#6ee0c8; --accent-dim:#163130; --danger:#ff8e9e; --warn:#f0c27a;
  font:13px/1.42 system-ui,-apple-system,BlinkMacSystemFont,sans-serif;
}
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0; color:var(--text); background:var(--base); -webkit-font-smoothing:antialiased }
button,input,select,textarea {
  font:inherit; color:var(--text); background:var(--raised); border:1px solid var(--line);
  border-radius:6px; padding:4px 9px; transition:border-color .12s, background-color .12s, color .12s
}
button,select { cursor:pointer }
button:disabled,select:disabled,input:disabled { cursor:default; opacity:.48 }
button:hover:not(:disabled),select:hover:not(:disabled) { border-color:#445a73; background:#212f42 }
button:focus-visible,select:focus-visible,input:focus-visible,[tabindex]:focus-visible { outline:2px solid var(--accent); outline-offset:1px }
button[aria-pressed=true] { border-color:color-mix(in srgb,var(--accent) 55%,transparent); color:var(--accent); background:var(--accent-dim) }
p,h1,h2,h3,figure,dl { margin:0 }
h2 { font-size:.9rem; font-weight:600; color:var(--text); letter-spacing:-.01em }
h3 { font-size:.72rem; font-weight:600; color:var(--muted); text-transform:uppercase; letter-spacing:.06em }
pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:0; padding:8px 10px; background:var(--base); border:1px solid var(--line-subtle); border-radius:6px; font:11.5px/1.42 ui-monospace,SFMono-Regular,Menlo,monospace; max-height:200px; overflow:auto; color:#c8d7e6 }
small,.muted,.empty { color:var(--muted); font-size:12px }
.empty { padding:14px 10px; text-align:center }
[data-tone] { --tone:#e8bc71; --tint:#b379171a }
[data-tone=success] { --tone:#7ce0ab; --tint:#3cbd761a }
[data-tone=error] { --tone:#ff8e9e; --tint:#f060781f }
[data-tone=thinking] { --tone:#b6a8ff; --tint:#8070db1a }
[data-tone=listening] { --tone:#7ed4ec; --tint:#47afce1a }
[data-tone=user] { --tone:#9acaf5; --tint:#4885b31f }
[data-tone=reply] { --tone:#6ee0c8; --tint:#50ab941a }
[data-tone=working] { --tone:#6ee0c8; --tint:#50ab941a }
[data-tone=info] { --tone:#91a4b8; --tint:#35445526 }

/* Shell */
.craftmax-deck { height:100dvh; overflow:hidden; display:grid; grid-template-rows:42px minmax(0,1fr) }

/* Topbar */
.topbar { position:relative; z-index:2; display:flex; flex-wrap:nowrap; align-items:center; gap:8px; padding:0 10px; background:var(--panel); border-bottom:1px solid var(--line); min-width:0; height:42px }
.control-group,.seg-group { display:inline-flex; align-items:center; flex:none; background:var(--base); border:1px solid var(--line); border-radius:7px; padding:2px; gap:2px }
.control-group button,.seg-group button { border:0; border-radius:5px; background:transparent; padding:3px 8px; font-size:12px; color:var(--muted) }
.control-group button:hover:not(:disabled),.seg-group button:hover:not(:disabled) { color:var(--text); background:var(--raised) }
.control-group button { color:var(--text) }
.control-group #stop { color:var(--danger) }
.control-group #stop:hover:not(:disabled) { background:#351923 }
.seg-group button[aria-pressed=true] { background:var(--accent-dim); color:var(--accent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 42%,transparent) }
#roster-chips { display:flex; align-items:center; gap:4px; flex:1; min-width:0; overflow-x:auto; scrollbar-width:none }
#roster-chips::-webkit-scrollbar { display:none }
#roster-chips button { flex:none; max-width:160px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:12px; padding:2px 9px; border-radius:999px }
.status-cluster { display:flex; align-items:center; gap:6px; flex:none }
.badge,.pill { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; border-radius:999px; padding:2px 9px; white-space:nowrap; border:1px solid var(--line); background:var(--base); color:var(--text) }
.badge { color:var(--accent); background:var(--accent-dim); border-color:color-mix(in srgb,var(--accent) 38%,transparent) }
.status-dot::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--muted); flex:none }
#presence-pill[data-present=true]::before { background:#6ee0c8; box-shadow:0 0 6px #6ee0c888 }
#presence-pill[data-present=false] { color:var(--muted) }
#connection { display:inline-block; max-width:190px; overflow:hidden; text-overflow:ellipsis; vertical-align:middle }
#connection.status-dot::before { display:inline-block; vertical-align:middle; margin-right:6px }
#connection[data-conn=ok]::before { background:#6ee0c8 }
#connection[data-conn=warn] { color:var(--warn); background:#2c2214; border-color:#694e24 }
#connection[data-conn=warn]::before { background:var(--warn) }
#connection[data-conn=err] { color:var(--danger); background:#2c161d; border-color:#6e2d3d }
#connection[data-conn=err]::before { background:var(--danger) }
#spend-total { max-width:155px; overflow:hidden; text-overflow:ellipsis; font-variant-numeric:tabular-nums; color:var(--muted) }

/* Cockpit: persistent conversation, compact instruments and one map. */
.brand { white-space:nowrap; font-size:12px; letter-spacing:.02em }
.brand span { color:var(--muted); font-weight:400; margin-left:5px }
.control-note { display:grid; gap:3px; padding:7px 10px; font-size:11px; color:var(--muted); border-bottom:1px solid var(--line-subtle) }
#stop-target { color:var(--text); overflow-wrap:anywhere }
#safety-notice { flex:none; max-height:100px; overflow:auto; overflow-wrap:anywhere; margin:8px 10px 0; padding:8px 10px; background:#301c21; border:1px solid #784450; border-left:3px solid var(--danger); color:#ffb5c0; font-size:12px }
/* Workspace */
#workspace { display:grid; min-width:0; min-height:0; overflow:hidden; grid-template-columns:minmax(290px,var(--split,43%)) 6px minmax(340px,1fr) }
#splitter { cursor:col-resize; touch-action:none; background:var(--base); border-inline:1px solid var(--line-subtle); position:relative }
#splitter:hover,#splitter:focus-visible { background:var(--raised); border-inline-color:var(--line) }
@media (max-width:800px) {
  .craftmax-deck { grid-template-rows:auto minmax(0,1fr) }
  .topbar { height:auto; min-height:42px; flex-wrap:wrap; padding:6px 10px }
  .status-cluster { margin-left:auto }
  #workspace { grid-template-columns:minmax(0,1fr) 4px minmax(0,1fr) }
  #splitter { cursor:default }
  #chat-form { grid-template-columns:minmax(0,1fr) auto }
  #input-kind { grid-column:1 / -1 }
  #current-work .work-head { flex-wrap:wrap }
}
@media (max-width:560px) {
  .craftmax-deck { height:auto; min-height:100dvh; overflow:visible }
  #workspace { grid-template-columns:1fr; grid-template-rows:65dvh 80dvh }
  #splitter { display:none }
  .status-cluster { flex-wrap:wrap }
}

/* Conversation pane */
#conversation { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; background:var(--base) }
.filter-strip { flex:none; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px; padding:6px 10px; background:var(--panel); border-bottom:1px solid var(--line-subtle) }
.pane-title { font-size:.82rem; font-weight:600; color:var(--text); letter-spacing:-.01em }
.row { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-width:0 }
#vitals { flex:none; display:flex; align-items:center; gap:8px; padding:4px 10px; background:color-mix(in srgb,var(--panel) 65%,var(--base)); border-bottom:1px solid var(--line); font-size:11.5px; min-width:0; min-height:28px }
#helper-pill { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--accent); font-variant-numeric:tabular-nums }
#body { flex:0 1 130px; min-width:84px; font-size:11.5px; background:var(--base); border-color:var(--line-subtle); padding:2px 7px; color:var(--muted) }
#body:focus { color:var(--text); border-color:var(--line) }
#chat-feed { flex:1; min-height:0; overflow-y:auto; overflow-anchor:none; padding:12px 10px; display:flex; flex-direction:column; gap:8px }
#chat-feed > * { flex:none }
.bubble { padding:8px 11px; background:var(--panel); border:1px solid var(--line-subtle); border-radius:9px; border-inline-start:3px solid var(--tone,var(--accent)); overflow-wrap:anywhere; display:grid; gap:3px; max-width:94% }
.bubble[data-tone] { background:var(--tint); border-inline-start-color:var(--tone) }
.bubble.user { align-self:flex-end; background:#172736; border-color:#294158; border-inline-start-color:#9acaf5; max-width:86% }
.bubble.thought { font-style:italic; color:var(--muted); border:1px dashed color-mix(in srgb,var(--tone,#b6a8ff) 55%,transparent); background:var(--tint); margin-inline:4px }
.bubble header { display:flex; align-items:baseline; gap:6px; font-size:11px; color:var(--tone,var(--accent)) }
.bubble header > span.muted { white-space:nowrap; flex:none }
.bubble.thought header { font-style:normal }
.feed-icon { color:var(--tone,var(--accent)); font-size:.9em }
.markdown p { margin:2px 0 }
.markdown ul { padding-inline-start:18px; margin:3px 0 }
.mc-chip,code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11.5px; color:#a9d8ee; background:#14212e; border-radius:4px; padding:1px 4px }
.hud-chip { display:inline-flex; gap:5px; align-items:center; align-self:flex-start; border-radius:999px; padding:2px 9px; font-size:11.5px; background:var(--tint); border:1px solid color-mix(in srgb,var(--tone) 40%,transparent); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.receipt { font-size:11.5px; background:var(--panel); border:1px solid var(--line-subtle); border-inline-start:2px solid var(--tone,var(--accent)); border-radius:6px; padding:4px 8px }
.receipt summary { cursor:pointer; color:var(--muted) }
.receipt[open] summary { color:var(--text); margin-bottom:4px }
.composer { flex:none; padding:8px 10px; background:var(--panel); border-top:1px solid var(--line); display:grid; gap:5px }
#chat-form { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:6px; align-items:center }
#input-kind { background:var(--raised); font-size:12px; padding:5px 7px }
#input { width:100%; min-width:80px; background:var(--base); padding:5px 9px }
.primary { background:#235b4d; border-color:#3a7a6a; color:#f2fbf8; font-weight:500; padding:5px 12px }
.primary:hover:not(:disabled) { background:#2b6e5d; border-color:var(--accent) }
.composer-meta { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px; font-size:11px; color:var(--muted) }
#admission:empty { display:none }

/* Instrument rack */
#instrument-rack { display:flex; flex-direction:column; min-width:0; min-height:0; overflow:hidden; background:var(--panel) }
#undo-tasks { flex:none; padding:6px 12px; border-bottom:1px solid var(--line-subtle); background:#1c1d28; display:flex; flex-wrap:wrap; gap:8px; font-size:12px }
#current-work { flex:none; padding:8px 12px; border-bottom:1px solid var(--line-subtle); background:var(--panel) }
#mission-card { display:grid; gap:5px; padding:7px 10px; border-radius:7px; background:var(--base); border:1px solid var(--line-subtle) }
#mission-card[data-idle="true"] { padding:5px 10px; gap:4px }
#mission-card[data-state="working"] { border-color:color-mix(in srgb,var(--accent) 42%,transparent) }
#mission-card[data-state="blocked"] { background:#221319; border-color:#6e2d3d }
#mission-card[data-state="blocked"] #mission-phase { color:var(--danger); background:#351923; border-color:#6e2d3d }
#mission-card[data-state="blocked"] #mission-thought { color:#ffb5c0 }
#current-work .work-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0 }
#current-work .work-head > span:first-child { display:flex; align-items:baseline; gap:6px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
#current-work .work-head > .row { flex:none; flex-wrap:nowrap }
.work-kicker { font-size:10.5px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); flex:none }
#mission-intent { font-weight:600; color:var(--text); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0 }
#mission-step-label { font-variant-numeric:tabular-nums; font-size:11.5px; color:var(--muted); white-space:nowrap }
#mission-progress { width:100%; height:3px; accent-color:var(--accent); appearance:none; background:#1c2836; border-radius:999px; overflow:hidden; border:0 }
#mission-progress::-webkit-progress-bar { background:#1c2836; border-radius:999px }
#mission-progress::-webkit-progress-value { background:var(--accent); border-radius:999px }
#mission-card[data-idle="true"] #mission-progress { opacity:.32; height:2px }
#mission-thought { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; line-height:1.38 }
#mission-thought:empty { display:none }

/* Tabs */
#rack-tabs { display:flex; flex:none; overflow-x:auto; gap:2px; padding:4px 10px 0; border-bottom:1px solid var(--line); background:var(--panel); scrollbar-width:none }
#rack-tabs::-webkit-scrollbar { display:none }
#rack-tabs [role=tab] { flex:none; white-space:nowrap; border:0; border-bottom:2px solid transparent; border-radius:6px 6px 0 0; background:transparent; color:var(--muted); padding:6px 11px; font-size:12.5px; font-weight:500 }
#rack-tabs [role=tab]:hover { color:var(--text); background:color-mix(in srgb,var(--raised) 50%,transparent) }
#rack-tabs [role=tab][aria-selected=true] { border-bottom-color:var(--accent); color:var(--text); background:var(--base) }
#rack-tabs .tab-utility { margin-left:auto }
.rack-badge { font-size:10.5px; border-radius:999px; padding:1px 6px; background:var(--raised); color:var(--muted); margin-left:5px; font-variant-numeric:tabular-nums }
.rack-badge:empty { display:none }

/* Rack content & panels */
#rack-content { flex:1; min-height:0; overflow:hidden; background:var(--base) }
.instrument-body { height:100%; overflow-y:auto; padding:12px 14px; display:flex; flex-direction:column; gap:10px; min-width:0; font-variant-numeric:tabular-nums }
.instrument-body > * { flex:none; min-width:0 }
.instrument-body.panel-fixed { overflow:hidden }
.panel-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; min-width:0 }

/* Build panel */
.build-canvases { display:grid; grid-template-columns:minmax(0,1fr); gap:10px; align-items:start }
@media (max-width:1050px) { .build-canvases { grid-template-columns:1fr } #build-floor { margin-inline:auto } }
.subpane { display:grid; gap:6px; padding:8px; border-radius:8px; background:var(--panel); border:1px solid var(--line-subtle); min-width:0 }
.subpane-bar { display:flex; align-items:center; justify-content:space-between; gap:6px; min-width:0 }
.subpane-bar button { padding:2px 7px; font-size:11.5px }
canvas { display:block; border-radius:6px; background:#090f16; border:1px solid var(--line-subtle) }
#build-canvas { width:100%; height:auto; aspect-ratio:900 / 500; touch-action:none; cursor:grab;
  background-color:#090f16;
  background-image:linear-gradient(rgba(110,224,200,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(110,224,200,.045) 1px,transparent 1px);
  background-size:28px 28px }
#build-canvas:active { cursor:grabbing }
#build-floor { width:100%; height:auto; aspect-ratio:3 / 2 }
#memory-canvas { width:100%; height:auto; aspect-ratio:900 / 96; touch-action:none; cursor:ew-resize }
.chips { display:flex; flex-wrap:wrap; gap:5px; align-items:center }
.chip { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; padding:2px 8px; border-radius:999px; background:var(--panel); border:1px solid var(--line-subtle) }
.swatch { width:9px; height:9px; border-radius:2px; border:1px solid #ffffff33; flex:none }
#creative-undo { padding:8px 10px; border-radius:7px; background:var(--panel); border:1px solid var(--line-subtle); display:grid; gap:6px; font-size:12px }

/* Memory, Events & KB full-height feeds */
.feed-list { flex:1; min-height:0; overflow-y:auto; display:grid; align-content:start; gap:6px; padding-right:2px }
.mem-card { padding:7px 10px; border-radius:6px; background:var(--panel); border:1px solid var(--line-subtle); border-inline-start:3px solid var(--mem,var(--accent)); display:grid; gap:2px }
.mem-card[data-mem=timeline] { --mem:#7ed4ec }
.mem-card[data-mem=world] { --mem:#7ce0ab }
.mem-card[data-mem=skills] { --mem:#b6a8ff }
.mem-card[data-mem=profile] { --mem:#f0c27a }
.mem-card[data-mem=updates] { --mem:#ff9ec1 }
.mem-head { display:flex; justify-content:space-between; gap:8px; font-size:11.5px; color:var(--muted) }
.bus-row { display:flex; align-items:center; gap:8px; padding:6px 9px; border-radius:6px; background:var(--panel); border:1px solid var(--line-subtle); border-inline-start:3px solid var(--tone,var(--line)); font-size:12px; min-width:0 }
.bus-row[data-cat=actions] { --tone:#6ee0c8 }
.bus-row[data-cat=plans] { --tone:#b6a8ff }
.bus-row[data-cat=errors] { --tone:#ff8e9e; background:#23141b; border-color:#532635 }
.bus-row[data-cat=state] { --tone:#7ed4ec }
.bus-msg { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.repeat-pill { flex:none; font-size:11px; padding:0 6px; border-radius:999px; background:var(--raised); color:var(--accent); border:1px solid color-mix(in srgb,var(--accent) 35%,transparent) }
#kb-filter { width:100%; background:var(--panel); padding:6px 10px }
.kb-grid { flex:1; min-height:0; overflow-y:auto; display:grid; grid-template-columns:repeat(auto-fill,minmax(230px,1fr)); align-content:start; gap:7px; padding-right:2px }
.kb-card { padding:8px 10px; border-radius:7px; background:var(--panel); border:1px solid var(--line-subtle); display:grid; gap:3px }
.kb-card strong { font-size:12.5px }

/* Models / Settings panel */
.settings-shell { max-width:680px; display:grid; gap:12px }
.status-pill { display:inline-flex; align-items:center; gap:5px; font-size:11.5px; padding:2px 8px; border-radius:999px; background:var(--panel); border:1px solid var(--line-subtle); color:var(--muted) }
.status-pill::before { content:""; width:6px; height:6px; border-radius:50%; background:#4e5f73; flex:none }
.status-pill[data-ok=true] { color:var(--text); border-color:color-mix(in srgb,var(--accent) 35%,transparent); background:color-mix(in srgb,var(--accent-dim) 55%,var(--panel)) }
.status-pill[data-ok=true]::before { background:var(--accent) }
#settings-form { display:grid; gap:0; background:var(--panel); border:1px solid var(--line-subtle); border-radius:9px; overflow:hidden }
.setting-row { display:grid; grid-template-columns:minmax(130px,0.75fr) minmax(200px,1.45fr); align-items:start; gap:10px; padding:11px 14px; border-bottom:1px solid var(--line-subtle); min-width:0 }
@media (max-width:520px) { .setting-row { grid-template-columns:1fr; gap:6px } }
.setting-meta { display:flex; align-items:center; gap:7px; padding-top:4px; min-width:0 }
.setting-meta label { font-weight:500; color:var(--text); white-space:nowrap }
.state-tag { font-size:10.5px; padding:1px 6px; border-radius:999px; background:var(--base); border:1px solid var(--line-subtle); color:var(--muted) }
.state-tag:empty { display:none }
.state-tag[data-state=override] { color:var(--accent); background:var(--accent-dim); border-color:color-mix(in srgb,var(--accent) 42%,transparent) }
.setting-control { display:grid; gap:6px; min-width:0 }
.setting-control select,.setting-control input { width:100%; min-width:0; background:var(--base); padding:6px 9px }
.settings-foot { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px; background:color-mix(in srgb,var(--base) 45%,var(--panel)) }
#settings-status { font-size:12px; min-height:1.2em }

/* Diagnostics panel */
.diag-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:10px; align-items:start }
.diag-card { padding:9px 11px; border-radius:8px; background:var(--panel); border:1px solid var(--line-subtle); display:grid; gap:6px; min-width:0 }
.diag-card pre + pre { margin-top:6px }
details summary { cursor:pointer; color:var(--muted); font-size:12px; font-weight:500 }
details[open] summary { margin-bottom:4px; color:var(--text) }
`;
