export const styles = `
:root {
  color-scheme: dark;
  --base:#10151d; --panel:#161f2b; --raised:#202d3b; --line:#354455;
  --text:#edf3f8; --muted:#a5b4c5; --accent:#85dfcb; --danger:#ffa1ac;
  font: 13px/1.4 system-ui,sans-serif;
}
* {box-sizing:border-box}
[hidden] {display:none !important}
body {margin:0;color:var(--text);background:var(--base)}
button,input,select,textarea {font:inherit;color:inherit}
button,select {background:var(--raised);border:1px solid var(--line);border-radius:5px;padding:3px 7px}
button {cursor:pointer}
button:disabled {cursor:default;opacity:.55}
button:focus-visible, select:focus-visible, [tabindex]:focus-visible {outline:2px solid var(--accent);outline-offset:1px}
button[aria-pressed=true],button[data-correlated=true] {border-color:var(--accent);color:var(--accent);background:#183333}
p,h2,h3,figure,dl {margin:0}
h2 {font-size:1.08rem} h3 {font-size:1rem}
pre {white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;font-size:.88rem}
summary {cursor:pointer}
small,.muted,.empty {color:var(--muted)}
.empty {padding:8px}
.model-table {width:100%;table-layout:fixed;border-collapse:collapse;font-size:.88rem}
.model-table th,.model-table td {padding:6px 4px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.model-table th:first-child {width:20%}.model-table th:last-child {width:25%}
.model-table select,.model-table input {width:100%;min-width:0;max-width:100%}
.model-table label {display:block;font-size:.8rem;color:var(--muted)}
.inspection {padding:6px 0;min-width:0}
.copy-json {display:block;width:auto !important;border-radius:999px;font-size:.78rem;padding:2px 8px;margin:0 0 6px auto;color:var(--accent)}
.structured {font-size:.88rem;min-width:0;gap:4px 10px}
ol.structured {padding-left:20px;margin:0}
.structured dd {min-width:0;border-bottom:1px solid #35445555;padding-bottom:3px}
.structured-scalar {white-space:pre-wrap;overflow-wrap:anywhere}
.policy-text {white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0;line-height:1.45}
.coordinate-chips {display:flex;flex-wrap:wrap;gap:4px;padding:4px 0}
.coordinate-chip {border:1px solid var(--line);border-radius:5px;padding:2px 5px}
[data-tone] {--tone:#e8bc71;--tint:#b3791720}
[data-tone=success] {--tone:#85dfb0;--tint:#3cbd7620}
[data-tone=error] {--tone:#ffa1ac;--tint:#f0607820}
[data-tone=thinking] {--tone:#b9acff;--tint:#8070db22}
[data-tone=listening] {--tone:#87d8ed;--tint:#47afce20}
[data-tone=user] {--tone:#a9d3f8;--tint:#4885b322}
[data-tone=reply] {--tone:#85dfcb;--tint:#50ab9420}
.bubble[data-tone],.receipt[data-tone],.hud-chip[data-tone],.bus-hop[data-tone] {background:var(--tint);border-inline-start:2px solid var(--tone)}
.feed-icon,.status-dot {color:var(--tone,var(--accent));display:inline-block;margin-inline-end:6px;font-size:.85em}
.status-dot {margin-inline:6px 0}
.hud-chip {display:flex;gap:3px;align-items:center;align-self:flex-start;border-radius:999px;padding:3px 9px;max-width:100%}
.bus-hop > button {background:transparent;border-color:transparent}
.bubble header {color:var(--tone,var(--accent))}

.row {display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0}
.flightdeck {height:100dvh;display:grid;grid-template-rows:36px minmax(0,1fr)}
.topbar {display:flex;align-items:center;gap:4px;padding:3px 6px;background:var(--panel);border-bottom:1px solid var(--line);min-width:0}
.topbar > button {white-space:nowrap;flex:none}
#roster {display:flex;align-items:center;gap:4px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none}
#roster button {flex:none;max-width:145px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#stop,.bad,.unread {color:var(--danger)}
#workspace {
  display:grid;min-width:0;min-height:0;
  grid-template-columns:minmax(0,var(--split,50%)) 8px minmax(0,1fr);
}
#splitter {cursor:col-resize;touch-action:none;background:var(--base);border-inline:1px solid var(--line)}
#splitter:hover,#splitter:focus-visible {background:var(--raised)}
#conversation,#instrument-rack {min-width:0;min-height:0}
#conversation {display:flex;flex-direction:column}
.filter-strip {display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:6px;background:var(--panel);border-bottom:1px solid var(--line)}
.filter-strip {justify-content:space-between}
.disclosure {min-width:0;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.disclosure::before {content:'▸ ';color:var(--accent)}
.disclosure[aria-expanded=true]::before {content:'▾ '}
#vitals {padding:8px;max-height:30dvh;overflow:auto;background:var(--panel)}
#vitals .row {margin:5px 0}
dl {display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 8px;overflow-wrap:anywhere}
dt {color:var(--muted)} dd {margin:0}
#chat-list {flex:1;min-height:0;overflow:auto;overflow-anchor:none;padding:8px;display:flex;flex-direction:column;gap:6px}
#chat-list > * {flex:none}
.bubble {padding:6px 9px;background:var(--panel);border-radius:7px;overflow-wrap:anywhere}
.bubble.thought {font-style:italic;color:var(--muted);border:1px dashed var(--tone);background:var(--tint);margin-inline:8px}
.bubble.thought header {font-style:normal;font-size:.85rem}
.bubble.user {align-self:flex-end;background:#20363b;max-width:92%}
.bubble header {display:flex;gap:8px;align-items:baseline;color:var(--accent)}
.markdown p {margin:4px 0}.markdown ul {padding-inline-start:20px;margin:4px 0}
.mc-chip,code {font-family:ui-monospace,monospace;color:#aed9ee}
.receipt,.hud-chip {font-size:.88rem;background:#192431;border-radius:4px;padding:2px 6px}
.receipt summary,.hud-chip {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.receipt summary {display:block}
.receipt summary::before {content:'▸ '}
.receipt[open] > summary::before {content:'▾ '}
.burst > .receipt {margin-left:8px}
#voice-mirror {padding:2px 8px;font-size:.88rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#voice-mirror b {color:var(--accent,inherit)}
#hud-whisper {padding:2px 8px;font-size:.88rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.composer {padding:6px;background:var(--panel);border-top:1px solid var(--line)}
.composer-line {display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px;align-items:end}
.composer-line:has(#voice-record[hidden]) {grid-template-columns:minmax(0,1fr) auto}
#chat-input {width:100%;min-height:26px;max-height:120px;padding:3px 6px;resize:none;background:var(--base);border:1px solid var(--line);border-radius:5px}
#voice-record {max-width:112px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#voice-record,#voice-mic-mute {background:linear-gradient(90deg,#285a50 var(--mic,0%),var(--raised) var(--mic,0%))}
.primary {background:#286052;border-color:#45766a}
.voice-options {padding-top:5px;color:var(--muted)}
#voice-barge[data-active=false] {display:none}
.notice {overflow-wrap:anywhere;font-size:.88rem}.notice:empty {display:none}
#instrument-rack {overflow:auto;padding-bottom:8px}
.instrument {margin:6px;min-width:0;border:1px solid var(--line);border-radius:6px;background:var(--panel)}
.instrument > header {display:flex;align-items:center;gap:4px;padding:4px}
.instrument > header button:first-child {flex:1}
.instrument-body {border-top:1px solid var(--line);padding:7px;display:grid;gap:6px;overflow-wrap:anywhere}
.instrument-body > * {min-width:0}
.part-list {display:flex;gap:4px;overflow-x:auto;scrollbar-width:thin}
.part-list button {white-space:nowrap}
.build-tools input {max-width:110px;vertical-align:middle}
canvas {display:block;width:100%;height:auto;background:#0e1822;border-radius:4px}
#build-iso {cursor:grab;touch-action:none;user-select:none}
#build-iso:active {cursor:grabbing}
.view-zoom {display:inline-flex;gap:3px;align-items:center}
.view-zoom output {min-width:3.2em;text-align:center;font-variant-numeric:tabular-nums}
figcaption {font-size:.85rem;color:var(--muted)}
#materials ul {margin:4px 0;padding-inline-start:19px}
.worker,#task-inspector:not(:empty),#coglet-inspector {padding:6px;background:var(--base);border-radius:5px}
.worker dl {margin-top:4px}
.phase-track,.dag-row {display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:3px 0}
.phase-track span,.badge {padding:1px 5px;border-radius:4px;background:var(--raised);color:var(--muted)}
.phase-track [aria-current],.badge {color:var(--accent)}
.dag-row button,.bus-hop button {max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.grounding {display:grid;gap:4px}
.grounding details {background:var(--raised);padding:4px;border-radius:4px}
.badge {font-size:.78rem;margin-inline-start:5px}
.timeline {list-style:none;margin:6px 0 0;padding:0;max-height:260px;overflow:auto}
.timeline-entry {display:flex;gap:8px;align-items:baseline;padding:3px 0;border-bottom:1px solid var(--raised)}
.timeline-time {color:var(--muted);font-size:.78rem;white-space:nowrap}
.timeline-text {flex:1}
.kb-results,.kb-detail {display:grid;gap:6px;margin-top:6px;max-height:320px;overflow:auto}
.kb-row {display:flex;gap:8px}.kb-row dt {min-width:92px;color:var(--muted)}.kb-row dd {margin:0;flex:1;overflow-wrap:anywhere}
.kb-grid {font-family:monospace;margin:4px 0}
.pill {border-radius:999px;padding:1px 10px}
#topology svg {display:block;width:100%;height:auto;background:var(--base);border-radius:5px}
.topology-caption {font-size:10px;fill:var(--muted)}
.topology-node {cursor:pointer;--node-color:var(--accent);--node-bg:var(--raised)}
.topology-node[data-health=error] {--node-color:#ff6577;--node-bg:#391f2b}
.topology-node[data-health=warning] {--node-color:#ffc568;--node-bg:#392e20}
.topology-node .node-card {fill:var(--node-bg);stroke:var(--node-color)}
.topology-node[aria-pressed=true] .node-card,.topology-node:focus .node-card {stroke-width:2}
.topology-node text {fill:var(--text);font-size:10px}
.topology-node .status-dot {fill:var(--node-color)}
.topology-node .state-pill rect {fill:var(--node-color)}
.topology-node .state-pill text {fill:var(--base);font-size:9px;font-weight:700}
#bus-toggle[data-health=healthy] {color:var(--accent)}
#bus-toggle[data-health=error] {color:#ff8998;background:#391f2b;border-color:#ff6577}
.coglet-health {padding:7px;margin:5px 0;border-left:3px solid var(--accent);overflow-wrap:anywhere}
.coglet-health[data-health=error] {color:#ff8998;background:#391f2b;border-color:#ff6577}
.coglet-health[data-health=warning] {color:#ffc568;background:#392e20;border-color:#ffc568}
.topology-edge {fill:none;stroke:#7ea5bd}
.bus-hop {margin:3px 0}
.bus-hop button {width:100%;text-align:left}
.popover {position:fixed;z-index:3;inset:36px 5px auto auto;width:min(440px,calc(100% - 10px));
  max-height:calc(100dvh - 44px);overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:6px;
  padding:9px;box-shadow:0 8px 22px #0009;overflow-wrap:anywhere}
#copy-trace {margin-top:7px}
#errors details {border-bottom:1px solid var(--line);padding:4px 0}
#errors,#errors * {overflow-wrap:break-word;word-break:normal}
#errors .error-code {font-family:monospace;color:var(--accent)}
.popover-close {float:right;min-width:0;padding:0 8px;line-height:1.4;font-size:1.1rem}
@media (max-width:599px) {
  .flightdeck {height:auto;min-height:100dvh}
  .topbar {position:sticky;top:0;z-index:2}
  #workspace {grid-template-columns:minmax(0,1fr)}
  #conversation {height:max(370px,calc(76dvh - 36px))}
  #splitter {display:none}
  #instrument-rack {overflow:visible}
}
@media (max-width:365px) {
  .topbar {gap:2px;padding-inline:3px}
  .topbar > button {padding-inline:3px;font-size:.85rem}
}
`;
