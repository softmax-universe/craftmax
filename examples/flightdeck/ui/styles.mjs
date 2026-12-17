export const deckStyles = `
:root {
  color-scheme: dark;
  --bg: #080a0f;
  --surface: #0f131c;
  --raised: #151b27;
  --hover: #1b2333;
  --line: rgba(255, 255, 255, 0.075);
  --line-strong: rgba(255, 255, 255, 0.14);
  --text: #eef2f7;
  --soft: #c4cfde;
  --muted: #7f8ea3;
  --pip: #6ee7b7;
  --pip-bg: rgba(110, 231, 183, 0.085);
  --pip-border: rgba(110, 231, 183, 0.26);
  --you: #93c5fd;
  --you-bg: rgba(147, 197, 253, 0.11);
  --you-border: rgba(147, 197, 253, 0.28);
  --thought: #c4b5fd;
  --thought-bg: rgba(196, 181, 253, 0.075);
  --amber: #fcd34d;
  --amber-bg: rgba(252, 211, 77, 0.1);
  --err: #fda4af;
  --err-bg: rgba(253, 164, 175, 0.1);
  --sans: "Avenir Next", "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  --mono: "SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace;
  font: 13.5px/1.48 var(--sans);
}
* { box-sizing: border-box }
[hidden] { display: none !important }
html, body { height: 100%; margin: 0; color: var(--text); background: var(--bg); -webkit-font-smoothing: antialiased }
body {
  background-image:
    radial-gradient(ellipse 80% 45% at 50% -15%, rgba(110, 231, 183, 0.065), transparent),
    radial-gradient(ellipse 60% 35% at 90% 105%, rgba(147, 197, 253, 0.045), transparent);
}
button, input, select, textarea {
  font: inherit; color: var(--text); background: var(--raised);
  border: 1px solid var(--line); border-radius: 8px; padding: 5px 10px;
  transition: border-color .14s ease, background .14s ease, color .14s ease;
}
button, select { cursor: pointer }
button:hover { border-color: var(--line-strong); background: var(--hover) }
button:focus-visible, input:focus-visible, select:focus-visible, [tabindex]:focus-visible {
  outline: 2px solid var(--pip); outline-offset: 1px;
}
p, h1, h2, h3, ul, figure { margin: 0 }
h2 { font-size: 0.92rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text) }
h3 { font-size: 0.72rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.07em; color: var(--muted) }
code, .mono { font-family: var(--mono); font-size: 12px }
pre {
  white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; padding: 8px 10px;
  background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
  font: 11.5px/1.42 var(--mono); color: var(--soft); max-height: 190px; overflow: auto;
}
.muted { color: var(--muted); font-size: 12px }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0 }
.between { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; min-width: 0 }
#mission-card .between > span:first-child { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere }

.craftmax-deck {
  height: 100dvh; overflow: hidden; display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}
.topbar {
  position: relative; z-index: 10; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 6px 10px; padding: 6px 12px; min-height: 46px;
  background: rgba(15, 19, 28, 0.88); backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--line); min-width: 0;
}
.brand-cluster, .control-cluster { display: flex; align-items: center; gap: 6px; min-width: 0; flex: none }
.presence-wrap { position: relative }
#presence-chip {
  display: inline-flex; align-items: center; gap: 7px; border-radius: 999px;
  padding: 4px 11px; font-size: 12.5px; font-weight: 600;
  background: var(--surface); border: 1px solid var(--line-strong);
  max-width: 190px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.status-dot {
  width: 7px; height: 7px; border-radius: 999px; flex: none;
  background: var(--pip); box-shadow: 0 0 8px rgba(110, 231, 183, 0.65);
}
#presence-chip[data-state="working"] .status-dot { background: var(--pip); animation: pulse 1.4s ease-in-out infinite }
#presence-chip[data-state="paused"] .status-dot { background: var(--amber); box-shadow: 0 0 8px rgba(252, 211, 77, 0.6) }
#presence-chip[data-state="offline"] .status-dot { background: var(--muted); box-shadow: none }
@keyframes pulse { 0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: .42; transform: scale(.82) } }

#helper-switcher {
  position: absolute; top: calc(100% + 6px); left: 0; z-index: 30;
  min-width: 190px; padding: 5px; border-radius: 10px;
  background: var(--surface); border: 1px solid var(--line-strong);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55); display: grid; gap: 3px;
}
#helper-switcher button {
  text-align: left; font-size: 12px; padding: 5px 9px; border-radius: 7px;
  background: transparent; border-color: transparent;
}
#helper-switcher button[aria-pressed="true"] { background: var(--pip-bg); color: var(--pip); border-color: var(--pip-border) }

#nav-tabs {
  display: flex; align-items: center; gap: 2px; padding: 3px;
  background: var(--bg); border: 1px solid var(--line); border-radius: 999px;
  overflow-x: auto; scrollbar-width: none; min-width: 0;
}
#nav-tabs::-webkit-scrollbar { display: none }
#nav-tabs [role="tab"] {
  border: 0; background: transparent; color: var(--muted); border-radius: 999px;
  padding: 4px 11px; font-size: 12.5px; font-weight: 500; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 5px;
}
#nav-tabs [role="tab"]:hover { color: var(--text) }
#nav-tabs [role="tab"][aria-selected="true"] {
  background: var(--raised); color: var(--text); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
}
.nav-badge {
  font-family: var(--mono); font-size: 10.5px; font-weight: 600;
  padding: 0 5px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: var(--soft);
  font-variant-numeric: tabular-nums;
}
.nav-badge:empty { display: none }
#badge-errors { background: rgba(253, 164, 175, 0.2); color: var(--err) }

#connection {
  font-size: 0; color: transparent; background: var(--bg); border: 1px solid var(--line);
  border-radius: 999px; padding: 3px 9px; white-space: nowrap;
  display: inline-flex; align-items: center; flex: none;
}
#connection::before {
  content: attr(data-short); font-size: 11px; font-weight: 600; color: var(--muted);
}
#connection[data-short="Live"]::before { color: var(--pip) }
#connection[data-short="Offline"]::before,
#connection[data-short="Degraded"]::before,
#connection[data-short="Resyncing"]::before { color: var(--amber) }
#resume {
  font-size: 12px; padding: 4px 9px; border-radius: 999px;
  background: transparent; color: var(--muted); border-color: var(--line);
}
#resume[data-paused="true"] {
  background: var(--amber-bg); color: var(--amber);
  border-color: rgba(252, 211, 77, 0.42); font-weight: 600;
}
#stop {
  font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px;
  color: var(--err); background: rgba(253, 164, 175, 0.07); border-color: rgba(253, 164, 175, 0.24);
}
#stop:hover { background: rgba(253, 164, 175, 0.16); border-color: var(--err) }

#stage { min-height: 0; overflow: hidden; display: flex; flex-direction: column }
.stage-view {
  flex: 1; min-height: 0; display: flex; flex-direction: column;
  width: 100%; max-width: 900px; margin: 0 auto; overflow: hidden;
}
.scroll-pane {
  flex: 1; min-height: 0; overflow-y: auto; padding: 14px 16px 24px;
  display: flex; flex-direction: column; gap: 12px;
}
.scroll-pane > * { flex: none }

#pip-state-hud {
  flex: none; margin: 10px 14px 0; padding: 9px 12px; border-radius: 11px;
  background: var(--surface); border: 1px solid var(--line);
  display: grid; gap: 5px;
}
#pip-state-hud[data-busy="true"] { border-color: var(--pip-border); background: linear-gradient(180deg, rgba(110,231,183,0.06), var(--surface)) }
#pip-state-hud[data-trouble="retrying"] { border-color: rgba(252, 211, 77, 0.35) }
#pip-state-hud[data-trouble="blocked"] { border-color: rgba(253, 164, 175, 0.42) }
.hud-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0 }
.hud-goal-wrap { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 }
.phase-pill {
  flex: none; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;
  padding: 2px 7px; border-radius: 999px; background: var(--raised); color: var(--muted);
  border: 1px solid var(--line);
}
#pip-state-hud[data-busy="true"] .phase-pill { color: var(--pip); background: var(--pip-bg); border-color: var(--pip-border) }
#hud-goal { font-weight: 600; font-size: 13px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
#hud-progress-label { font-family: var(--mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums }
.link-chip {
  flex: none; font-size: 11.5px; padding: 2px 8px; border-radius: 999px;
  background: transparent; border: 1px solid var(--line); color: var(--soft);
}
.hud-track { height: 3px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); overflow: hidden }
#hud-bar { height: 100%; width: 0%; background: var(--pip); border-radius: 999px; transition: width .22s ease }
#pip-state-hud[data-busy="false"] .hud-track { opacity: .4 }
.hud-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 12px; color: var(--muted) }
.hud-meta span:empty { display: none }
#hud-trouble { color: var(--amber); font-weight: 500 }
#pip-state-hud[data-trouble="blocked"] #hud-trouble { color: var(--err) }

.transcript-body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column }
#chat-feed {
  flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none;
  padding: 14px 16px 18px; display: flex; flex-direction: column; gap: 14px;
}
#chat-feed > * { flex: none }
.turn-group { display: flex; flex-direction: column; gap: 7px }
.turn-user {
  align-self: flex-end; max-width: 82%; padding: 8px 13px;
  border-radius: 14px 14px 3px 14px;
  background: var(--you-bg); border: 1px solid var(--you-border); color: var(--text);
  overflow-wrap: anywhere;
}
.turn-steer {
  align-self: flex-end; max-width: 82%; padding: 5px 11px; border-radius: 999px;
  font-size: 12px; background: var(--amber-bg); border: 1px solid rgba(252, 211, 77, 0.3); color: var(--amber);
}
.turn-ptt {
  align-self: flex-end; max-width: 84%; padding: 8px 13px; border-radius: 14px 14px 3px 14px;
  background: rgba(147, 197, 253, 0.07); border: 1px dashed rgba(147, 197, 253, 0.45);
  color: var(--you); display: flex; align-items: center; gap: 8px;
}
.ptt-wave { width: 8px; height: 8px; border-radius: 999px; background: var(--you); animation: pulse 0.9s ease-in-out infinite; flex: none }
.turn-pip {
  align-self: flex-start; width: 100%; max-width: 92%;
  display: flex; flex-direction: column; gap: 6px;
  padding-left: 10px; border-left: 2px solid rgba(110, 231, 183, 0.22);
}
.pip-ack { font-size: 12px; color: var(--muted) }
.pip-thought {
  padding: 6px 10px; border-radius: 9px; font-size: 12.5px;
  background: var(--thought-bg); border: 1px solid rgba(196, 181, 253, 0.18); color: var(--soft);
}
.pip-thought strong { color: var(--thought); font-weight: 600; margin-right: 6px; font-size: 11.5px }
.pip-actions {
  border-radius: 9px; background: var(--surface); border: 1px solid var(--line);
  padding: 5px 10px; font-size: 12px;
}
.pip-actions summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; justify-content: space-between;
  gap: 8px; color: var(--soft); font-weight: 500;
}
.pip-actions summary::-webkit-details-marker { display: none }
.action-steps { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--line); display: grid; gap: 3px; color: var(--muted); font-size: 12px }
.pip-reply {
  padding: 9px 13px; border-radius: 4px 14px 14px 14px;
  background: var(--surface); border: 1px solid var(--pip-border); color: var(--text);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
}
.reply-head { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--pip); margin-bottom: 2px }
.pip-error {
  padding: 7px 11px; border-radius: 9px; font-size: 12.5px;
  background: var(--err-bg); border: 1px solid rgba(253, 164, 175, 0.32); color: var(--err);
}
.markdown p + p { margin-top: 5px }
.markdown ul { padding-inline-start: 18px; margin: 4px 0 }
.mc-chip, .markdown code {
  font-family: var(--mono); font-size: 11.5px; color: var(--you);
  background: rgba(147, 197, 253, 0.1); border-radius: 5px; padding: 1px 5px;
}

#jump-live {
  position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
  border-radius: 999px; padding: 5px 13px; font-size: 12px; font-weight: 600;
  background: var(--raised); color: var(--pip); border: 1px solid var(--pip-border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
}

.composer {
  flex: none; padding: 10px 14px 12px; background: rgba(15, 19, 28, 0.9);
  border-top: 1px solid var(--line); display: grid; gap: 5px;
}
#chat-form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 7px; align-items: center }
#input {
  width: 100%; padding: 8px 13px; border-radius: 999px;
  background: var(--bg); border: 1px solid var(--line-strong); font-size: 13.5px;
}
#input:focus { border-color: var(--pip); outline: none }
.primary {
  border-radius: 999px; padding: 7px 15px; font-weight: 600; font-size: 12.5px;
  background: rgba(110, 231, 183, 0.16); color: var(--pip); border-color: var(--pip-border);
}
.primary:hover { background: rgba(110, 231, 183, 0.25); border-color: var(--pip) }
#admission { font-size: 11.5px; color: var(--muted); padding-inline: 8px }
#admission:empty { display: none }

.card {
  background: var(--surface); border: 1px solid var(--line); border-radius: 12px;
  padding: 12px 14px; display: grid; gap: 9px; min-width: 0;
}
.mind-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px }
.stat-tile {
  background: var(--surface); border: 1px solid var(--line); border-radius: 11px;
  padding: 10px 12px; display: grid; gap: 4px; align-content: start;
}
.stat-val { font-size: 14px; font-weight: 600; color: var(--text) }
.intent-card {
  background: var(--surface); border: 1px solid var(--line); border-radius: 11px;
  padding: 11px 13px; display: grid; gap: 7px; border-left: 3px solid var(--pip);
}
.intent-card[data-status="cancelled"], .intent-card[data-status="superseded"] { border-left-color: var(--muted) }
.intent-card[data-status="needs_help"], .intent-card[data-status="refused"], .intent-card[data-status="failed"] { border-left-color: var(--err) }
.trail-list { display: flex; flex-wrap: wrap; gap: 5px }
.trail-chip {
  font-size: 11.5px; padding: 2px 8px; border-radius: 6px;
  background: var(--bg); border: 1px solid var(--line); color: var(--soft);
}

.filter-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px }
.pill-group { display: flex; flex-wrap: wrap; gap: 4px }
.pill-group button { border-radius: 999px; font-size: 12px; padding: 3px 10px; background: var(--surface) }
.pill-group button[aria-pressed="true"] { background: var(--pip-bg); color: var(--pip); border-color: var(--pip-border) }
#memories-filter { min-width: 190px; flex: 1; max-width: 280px; border-radius: 999px; background: var(--bg); padding: 5px 12px; font-size: 12.5px }

#coglet-rail {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(146px, 1fr)); gap: 6px;
}
.coglet-tab {
  text-align: left; padding: 8px 10px; border-radius: 10px;
  background: var(--surface); border: 1px solid var(--line);
  display: grid; gap: 3px; min-width: 0;
}
.coglet-tab[aria-selected="true"] {
  background: var(--raised); border-color: var(--pip-border);
  box-shadow: inset 0 0 0 1px rgba(110, 231, 183, 0.16);
}
.coglet-tab-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; font-size: 12.5px; min-width: 0 }
.coglet-sub { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums }
.prov-tag {
  font-size: 10.5px; padding: 1px 7px; border-radius: 999px;
  background: var(--bg); border: 1px solid var(--line); color: var(--muted);
  white-space: nowrap; flex: none;
}
.prov-tag[data-active="true"] { color: var(--pip); border-color: var(--pip-border); background: var(--pip-bg) }

.build-canvases { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(200px, 1fr); gap: 10px; align-items: start }
@media (max-width: 920px) {
  .control-cluster { margin-left: auto }
  #nav-tabs { order: 3; width: 100%; justify-content: center }
}
@media (max-width: 680px) {
  .build-canvases { grid-template-columns: 1fr }
  .topbar { padding: 6px 8px; gap: 5px }
  #nav-tabs { justify-content: flex-start }
}
canvas { display: block; border-radius: 9px; background: #06090e; border: 1px solid var(--line) }
#build-canvas {
  width: 100%; height: auto; aspect-ratio: 900 / 500; touch-action: none; cursor: grab;
  background-image:
    linear-gradient(rgba(110, 231, 183, 0.04) 1px, transparent 1px),
    linear-gradient(90deg, rgba(110, 231, 183, 0.04) 1px, transparent 1px);
  background-size: 26px 26px;
}
#build-canvas:active { cursor: grabbing }
#build-floor, #coworld-radar { width: 100%; max-width: 360px; height: auto; aspect-ratio: 3 / 2 }
#memory-canvas { width: 100%; height: auto; aspect-ratio: 900 / 88; touch-action: none; cursor: ew-resize }

.chips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center }
.chip {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px;
  padding: 2px 8px; border-radius: 999px; background: var(--bg); border: 1px solid var(--line);
}
.swatch { width: 9px; height: 9px; border-radius: 2px; border: 1px solid rgba(255, 255, 255, 0.25); flex: none }
.gauge-bar { height: 6px; border-radius: 999px; background: var(--bg); border: 1px solid var(--line); overflow: hidden }
.gauge-fill { height: 100%; background: var(--pip); border-radius: 999px }
.spark-bars { display: flex; align-items: flex-end; gap: 3px; height: 42px; padding: 4px 6px; background: var(--bg); border-radius: 8px; border: 1px solid var(--line) }
.spark-col { flex: 1; min-width: 4px; background: rgba(110, 231, 183, 0.55); border-radius: 2px 2px 0 0 }
.trace-row, .mem-card, .err-card {
  padding: 8px 11px; border-radius: 9px; background: var(--bg); border: 1px solid var(--line);
  display: grid; gap: 3px; font-size: 12.5px;
}
.mem-card { border-left: 3px solid var(--pip) }
.err-card { border-left: 3px solid var(--err); background: rgba(253, 164, 175, 0.045) }
.err-card[data-sev="warning"] { border-left-color: var(--amber); background: rgba(252, 211, 77, 0.04) }
#mission-progress { width: 100%; height: 5px; accent-color: var(--pip) }
.empty-state {
  padding: 26px 16px; text-align: center; color: var(--muted); font-size: 13px;
  background: var(--surface); border: 1px dashed var(--line-strong); border-radius: 12px;
}
details summary { cursor: pointer; color: var(--muted); font-size: 12px; font-weight: 500 }
details[open] > summary { margin-bottom: 8px; color: var(--text) }
`;
