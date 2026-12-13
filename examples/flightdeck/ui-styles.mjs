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
.topbar {position:relative;z-index:2;display:flex;align-items:center;gap:4px;padding:3px 6px;background:var(--panel);border-bottom:1px solid var(--line);min-width:0}
.topbar > button {white-space:nowrap;flex:none}
#roster {display:flex;align-items:center;gap:4px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none}
#helper-picker {position:absolute;top:100%;right:10px;z-index:6;display:grid;gap:6px;padding:10px;width:min(260px,90vw)}
#helper-picker[hidden] {display:none}
#helper-spawn-status {position:absolute;top:100%;right:10px;z-index:5;padding:5px 8px;background:var(--panel);font-size:.75rem}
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
#instrument-rack {display:flex;flex-direction:column;overflow:hidden;background:var(--panel)}
#current-work {flex:none;padding:10px 12px;display:grid;gap:4px;border-bottom:1px solid var(--line)}
#current-work .row {justify-content:space-between}
#current-goal,#current-verb {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
#current-verb {flex:1;color:var(--muted)}
#current-count {font-variant-numeric:tabular-nums;flex:none}
#current-progress {width:100%;height:5px;accent-color:var(--accent)}
#rack-tabs {display:flex;flex:none;overflow-x:auto;gap:2px;padding:6px 6px 0;border-bottom:1px solid var(--line)}
#rack-tabs [role=tab] {flex:none;white-space:nowrap;border:0;border-bottom:2px solid transparent;border-radius:5px 5px 0 0;background:transparent;color:var(--muted);padding:6px}
#rack-tabs [aria-selected=true] {border-bottom-color:var(--accent);color:var(--text);background:var(--raised)}
.rack-badge {font-size:.75rem;border-radius:999px;padding:1px 4px;background:var(--raised);margin-left:4px}
.rack-badge:empty {display:none}
.rack-badge[data-health=error] {color:#ff8998;background:#391f2b}
#rack-content {flex:1;min-height:0;overflow:hidden}
.instrument-body {height:100%;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:12px;overflow-wrap:break-word;font-variant-numeric:tabular-nums}
.instrument-body > * {flex:none}
.instrument-body > * {min-width:0}
.preview-bar {display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:4px 6px;border:1px solid #56d8ea;border-radius:5px;background:var(--raised)}
.badge.warn {color:#ffd178;border:1px solid #ffd178}
.part-list {display:flex;gap:4px;overflow-x:auto;scrollbar-width:thin}
.part-list button {white-space:nowrap}
.build-tools {gap:12px;justify-content:space-between}
.viewport-hint {flex:1;min-width:120px;color:var(--muted);font-size:.85rem;white-space:normal;overflow:visible}
#view-reset {font-size:.8rem;color:var(--muted);background:transparent;border-color:var(--line);border-radius:999px}
canvas {display:block;width:100%;height:auto;background:#0e1822;border-radius:4px}
#build-iso {cursor:grab;touch-action:none;user-select:none}
#build-iso:active {cursor:grabbing}

figcaption {font-size:.85rem;color:var(--muted)}
#materials ul {margin:4px 0;padding-inline-start:19px}
.worker,#task-inspector:not(:empty),#coglet-inspector {padding:6px;background:var(--base);border-radius:5px}
.worker dl {margin-top:4px}
.phase-track,.dag-row {display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:3px 0}
.phase-track span,.badge {padding:1px 5px;border-radius:4px;background:var(--raised);color:var(--muted)}
.phase-track [aria-current],.badge {color:var(--accent)}
.dag-row button,.bus-hop button {max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left}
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
.mem-head {align-items:center}
.mem-tabs {display:flex;gap:4px;overflow-x:auto;scrollbar-width:thin;padding:2px 0 4px;border-bottom:1px solid var(--line)}
.mem-tab {display:inline-flex;align-items:center;gap:5px;flex:none;white-space:nowrap;border-radius:6px 6px 0 0;border-color:transparent;background:transparent;color:var(--muted);border-bottom:2px solid transparent}
.mem-tab[aria-selected=true] {color:var(--text);background:var(--mem-tint,var(--raised));border-bottom-color:var(--mem,var(--accent))}
.mem-tab:hover {background:var(--mem-tint,var(--raised))}
[data-mem=timeline] {--mem:#87d8ed;--mem-tint:#47afce1c}
[data-mem=world],[data-mem=build] {--mem:#85dfb0;--mem-tint:#3cbd761c}
[data-mem=skills] {--mem:#b9acff;--mem-tint:#8070db22}
[data-mem=profile] {--mem:#f0c27a;--mem-tint:#d99a3a1e}
[data-mem=minecraft] {--mem:#f6a36d;--mem-tint:#db873322}
.mem-search input {flex:1;min-width:100px}
.mem-search {position:sticky;top:0;background:var(--surface,var(--bg));z-index:1;padding:5px 0}
.mem-card:not([open]) > :not(summary),.mem-row:not([open]) > :not(summary) {display:none}
.mem-row summary {display:flex;gap:8px;align-items:center}
.mem-card summary,.mem-row summary {cursor:pointer}
.mem-pane [hidden],.mem-pane[hidden] {display:none!important}
[data-mem=updates] {--mem:#ff9ec1;--mem-tint:#e0508a1e}
.mem-pill {display:inline-block;border-radius:999px;padding:0 8px;font-size:.78rem;line-height:1.5;color:var(--mem,var(--muted));background:var(--mem-tint,var(--raised));border:1px solid color-mix(in srgb,var(--mem,var(--line)) 40%,transparent)}
.mem-pill.ok {--mem:#85dfb0;--mem-tint:#3cbd7620}.mem-pill.warn {--mem:#e8bc71;--mem-tint:#b3791725}.mem-pill.bad {--mem:#ffa1ac;--mem-tint:#f0607822}
.mem-count {font-variant-numeric:tabular-nums;min-width:1.7em;text-align:center}
.mem-pane {display:grid;gap:6px;padding:6px 0;min-width:0}
.mem-pane-head {display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px}
.mem-pane-head h3 {flex:1;min-width:0}
.mem-pane-head .badge {order:3;margin-inline-start:auto}
.mem-group {display:grid;gap:4px}
.mem-group > h4 {margin:2px 0 0;font-size:.8rem;text-transform:uppercase;letter-spacing:.04em;color:var(--mem,var(--muted))}
.mem-card,.mem-row,.skill-row,.update-row {background:var(--mem-tint,var(--raised));border-inline-start:3px solid var(--mem,var(--line));border-radius:5px;padding:4px 8px;min-width:0;overflow-wrap:anywhere}
.mem-card {display:block}
.mem-card-head,.update-head {display:flex;flex-wrap:wrap;align-items:center;gap:3px 8px}
.mem-icon {flex:none}
.mem-meta,.mem-detail {color:var(--muted)}
.mem-time {color:var(--muted);font-size:.78rem;white-space:nowrap;margin-inline-start:auto}
.mem-chips {display:flex;flex-wrap:wrap;gap:4px}
.mem-empty {display:flex;align-items:center;gap:6px;padding:4px 8px;color:var(--muted);border:1px dashed var(--line);border-radius:5px}
.mem-status {color:var(--danger);font-size:.88rem}
.skill-row {padding:0}
.skill-row > summary {display:flex;align-items:center;gap:8px;padding:3px 8px;list-style:none;min-width:0}
.skill-row > summary::-webkit-details-marker {display:none}
.skill-row > summary::before {content:'▸';color:var(--mem);flex:none}
.skill-row[open] > summary::before {content:'▾'}
.skill-row > summary b {flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere}
.op-pill {flex:none;font-family:ui-monospace,monospace;font-size:.78rem;border-radius:999px;padding:0 8px;color:var(--op);background:var(--op-tint);border:1px solid color-mix(in srgb,var(--op) 40%,transparent)}
.skill-row {--op:#a9b6c6;--op-tint:#a9b6c61a;border-inline-start-color:var(--op)}
.skill-row[data-op=move] {--op:#87d8ed;--op-tint:#47afce20}
.skill-row[data-op=query] {--op:#b9acff;--op-tint:#8070db22}
.skill-row[data-op=dig] {--op:#e8bc71;--op-tint:#b3791725}
.skill-row[data-op=build] {--op:#85dfb0;--op-tint:#3cbd7622}
.skill-row[data-op=give] {--op:#ff9ec1;--op-tint:#e0508a22}
.skill-row[data-op=stop] {--op:#ffa1ac;--op-tint:#f0607822}
.skill-row > summary .op-pill {--op:inherit}
.verify-badge {flex:none;font-size:.72rem;color:var(--muted);opacity:.85}
.verify-badge[data-state=verified] {color:#85dfb0;opacity:1}
.verify-badge::before {content:'○ '}.verify-badge[data-state=verified]::before {content:'✓ '}
.skill-detail {padding:4px 8px 6px 22px;border-top:1px solid var(--line);font-size:.88rem}
.skill-detail .mono {font-family:ui-monospace,monospace;color:#aed9ee}
.update-log {list-style:none;margin:0;padding:0;display:grid;gap:4px;max-height:360px;overflow:auto}
.update-row {display:grid;gap:1px}
.update-kind {color:var(--mem);font-weight:700}
.update-summary {flex:1;min-width:0}
.update-diff {color:var(--muted);font-family:ui-monospace,monospace;font-size:.78rem}
.coglet-summary {display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:4px 0;font-variant-numeric:tabular-nums}
.coglet-summary .copy-json {margin:0 0 0 auto;white-space:nowrap}
.coglet-summary strong {color:var(--text)}
.coglet-last-error {font-size:.8rem;color:var(--danger);overflow-wrap:anywhere}
.coglet-sparks {display:grid;grid-template-columns:auto minmax(60px,1fr) auto minmax(60px,1fr);align-items:center;gap:8px;font-size:.75rem;color:var(--muted);margin:12px 0}
.coglet-spark {display:block;width:100%;height:28px}
.spark-baseline {stroke:var(--line);fill:none}.spark-line {stroke:#7dd3fc;fill:none;stroke-width:1.5}
.spark-point {fill:var(--tone,#85dfb0)}
/* Shared instrument surfaces, aligned data, and semantic status chips. */
.instrument-body h3 {font-size:.88rem;letter-spacing:.04em;color:#bae6fd;margin:4px 0}
.instrument-body dl {display:grid;grid-template-columns:minmax(88px,28%) minmax(0,1fr);gap:8px 12px;align-items:start}
.instrument-body dt {color:var(--muted);font-size:.85rem;word-break:normal}
.instrument-body dd {margin:0;min-width:0;overflow-wrap:anywhere}
.instrument-body details {min-width:0}
.instrument-body details > summary {padding:8px 0;font-weight:600;white-space:normal;overflow-wrap:anywhere}
#slow-layers {display:grid;gap:12px}
#slow-layers > details,.native-xray > details {border:1px solid var(--line);border-radius:8px;background:var(--base);padding:4px 12px}
.grounding {gap:12px}.grounding details {padding:4px 12px}
.policy-prose {line-height:1.65;color:var(--text);display:grid;gap:12px;white-space:pre-wrap}
.policy-prose ul {margin:0;padding-left:20px;white-space:normal}
.inspection {padding:12px 0}.structured {gap:8px 12px}
.status-pill {display:inline-block;border-radius:999px;padding:2px 8px;font-size:.75rem;font-weight:600;background:var(--tint,#38bdf81a);color:var(--tone,#7dd3fc);font-variant-numeric:tabular-nums}
.status-pill[data-tone=info] {--tone:#7dd3fc;--tint:#38bdf81a}
.instrument-body .skill-row > summary {padding:8px 12px;flex-wrap:wrap}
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
.coglet-summary {display:flex;flex-wrap:nowrap;align-items:center;gap:8px;overflow-x:auto;white-space:nowrap}
.coglet-status,.coglet-errors {border-radius:10px;padding:2px 6px;background:#203b34;color:#6ee7b7}
.coglet-status[data-health=error],.coglet-errors[data-health=error] {color:#ff6577;background:#391f2b}
.coglet-status[data-health=warning] {color:#ffc568;background:#392e20}
.coglet-charts {display:flex;gap:12px;align-items:center}
.coglet-sparkline {display:inline-block;max-width:45%}
`;
