// Shared layout and component styles, embedded without external resources.
// Pure source fragments: ui.mjs composes scripts in one browser IIFE.
// Browser names resolve in that shared scope, not in this server module.

export const styles = String.raw`    :root { color-scheme: dark; --bg:#0a0f18; --panel:#101724; --panel2:#141d2e; --line:rgba(148,163,184,0.18); --line-hi:rgba(52,211,153,0.36); --ink:#edf2f7; --muted:#94a3b8; --accent:#34d399; --cyan:#38bdf8; --amber:#fbbf24; --danger:#fb7185; }
    * { box-sizing:border-box; min-width:0; }
    body { margin:0; background:var(--bg); color:var(--ink); font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; overflow-wrap:anywhere; }
    button,input,select,textarea { font:inherit; color:inherit; background:var(--panel2); border:1px solid var(--line); border-radius:7px; max-width:100%; }
    button { cursor:pointer; padding:6px 11px; min-height:32px; transition:border-color .14s,background .14s; }
    button:hover { border-color:var(--accent); background:#182438; }
    button:disabled { cursor:not-allowed; opacity:.5; }
    :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    input,select,textarea { padding:7px 9px; width:100%; }
    textarea { resize:vertical; min-height:58px; max-height:180px; background:#0d1420; }
    h1,h2,h3,p { margin:0; }
    h1 { font-size:15px; font-weight:600; letter-spacing:.01em; }
    h2 { font-size:11px; text-transform:uppercase; letter-spacing:.09em; color:var(--muted); margin:12px 0 6px; }
    h3 { font-size:13px; }
    small,.muted { color:var(--muted); font-size:11px; }
    pre { font:11.5px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace; white-space:pre-wrap; overflow-wrap:anywhere; margin:6px 0 0; max-width:100%; }
    summary { cursor:pointer; color:var(--muted); padding:4px 0; font-size:12px; }
    details { max-width:100%; }
    [hidden] { display:none !important; }
    .row { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
    .spread { justify-content:space-between; }
    .tag { font-size:11px; padding:2px 8px; border:1px solid var(--line); border-radius:999px; color:var(--muted); background:var(--panel); }
    .good { color:var(--accent); border-color:var(--line-hi); background:rgba(52,211,153,0.08); }
    .bad { color:var(--danger); border-color:rgba(251,113,133,0.4); background:rgba(251,113,133,0.08); }
    .sidecar { max-width:1540px; height:100dvh; margin:0 auto; padding:10px 14px; display:grid; grid-template-columns:320px minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); gap:10px 14px; }
    .telemetry { grid-column:1/-1; background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:8px 12px; display:flex; flex-direction:column; gap:5px; }
    .telemetry h1 { font-size:14px; display:flex; align-items:center; gap:6px; }
    .telemetry p { font-size:11.5px; color:var(--muted); }
    .telemetry .meta-row { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; }
    .telemetry button { min-height:28px; padding:3px 9px; font-size:11.5px; }
    .telemetry button.unread { color:#ffe4e6; background:#5f1d2c; border-color:#fb7185; }
    .identity { margin:0; overflow:auto; border:1px solid var(--line); border-radius:10px; background:var(--panel); padding:10px 12px; }
    .identity dl { display:grid; grid-template-columns:76px minmax(0,1fr); margin:6px 0; gap:3px 8px; font-size:12px; }
    dt { color:var(--muted); } dd { margin:0; white-space:pre-wrap; }
    label { display:block; font-size:11.5px; color:var(--muted); }
    label select { margin-top:4px; color:var(--ink); }
    .identity .metrics { margin:6px 0; display:grid; grid-template-columns:auto minmax(0,1fr); gap:3px 10px; font-size:12px; }
    .metrics { display:grid; grid-template-columns:1fr 1fr; gap:4px 10px; font-size:12px; margin-top:6px; }
    .metrics span { color:var(--muted); }
    .vitals { border-block:1px solid var(--line); padding:8px 0; margin:8px 0; }
    .vitals h2 { margin:0 0 6px; }
    .vitals dl { grid-template-columns:82px minmax(0,1fr); }
    .vitals pre { max-height:110px; overflow:auto; background:#0b111c; border:1px solid var(--line); border-radius:6px; padding:6px 8px; }
    .quick-actions { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:8px 0; }
    .quick-actions button { font-size:11.5px; min-height:30px; padding:5px 8px; }
    .workspace { min-height:0; display:flex; flex-direction:column; border:1px solid var(--line); border-radius:10px; background:var(--panel); overflow:auto; }
    .dock-toolbar { display:flex; align-items:center; gap:8px; padding:3px 10px; flex-shrink:0; }
    .dock-toolbar button { min-height:26px; font-size:11px; padding:2px 8px; }
    #inspector-dock { display:flex; flex-direction:column; min-height:0; flex-shrink:0; overflow:hidden; }
    #dock-resizer { height:12px; flex-shrink:0; cursor:row-resize; touch-action:none; background:var(--panel2); border-block:1px solid var(--line); }
    #dock-resizer::after { content:''; display:block; width:48px; height:2px; background:var(--muted); margin:4px auto; }
    .slow-progress { display:flex; flex-wrap:wrap; align-items:center; gap:4px; font-size:10px; }
    .slow-progress progress { width:54px; height:5px; accent-color:var(--amber); }
    #mission-progress { grid-column:1/-1; }
    .loop-strip { flex-shrink:0; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1px; background:var(--line); border-bottom:1px solid var(--line); }
    .loop-cell { background:#0c1320; padding:6px 10px; display:flex; flex-wrap:wrap; align-items:center; gap:7px; min-height:36px; border:0; border-radius:0; text-align:left; font-size:11.5px; }
    .loop-cell:hover { background:#111c2e; }
    .loop-dot { width:7px; height:7px; border-radius:50%; flex-shrink:0; background:var(--muted); }
    .loop-cell[data-loop="fast"] .loop-dot { background:var(--cyan); }
    .loop-cell[data-loop="slow"] .loop-dot { background:var(--amber); }
    .loop-cell[data-loop="factory"] .loop-dot { background:var(--accent); }
    .loop-k { font-size:10px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); flex-shrink:0; }
    .loop-v { color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    nav { flex-shrink:0; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:4px; padding:6px 10px; background:#0d1421; border-bottom:1px solid var(--line); }
    nav button { min-height:30px; padding:4px 6px; background:transparent; border-color:transparent; font-size:12px; color:var(--muted); }
    nav button[aria-selected="true"] { color:var(--accent); background:rgba(52,211,153,0.12); border-color:var(--line-hi); font-weight:600; }
    .badge { display:inline-block; margin-left:3px; font-size:10px; color:var(--danger); font-weight:700; }
    #mission-strip { flex-shrink:0; background:#0d1720; border-bottom:2px solid var(--line-hi); padding:7px 12px; display:grid; grid-template-columns:1fr 1fr; gap:8px 16px; }
    #mission-strip small { display:block; color:var(--accent); font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:.08em; }
    #live-activity { grid-column:1/-1; text-align:left; width:100%; white-space:normal; overflow-wrap:anywhere; font-size:12px; }
    #introspection { flex-shrink:0; max-height:230px; overflow:auto; border-bottom:1px solid var(--line-hi); padding:8px 12px; }
    #introspection .entry { padding:6px; } #introspection ol { padding-left:20px; overflow-wrap:anywhere; }
    #mission-strip p { max-height:2.8em; overflow:auto; font-size:12.5px; color:var(--ink); }
    .panel { min-height:0; overflow:auto; flex:1; padding:10px 12px; overscroll-behavior:contain; }
    #panel-chat { display:flex; flex-direction:column; padding:0; min-height:300px; flex-shrink:0; }
    #chat-list { flex:1; min-height:0; overflow:auto; padding:10px 12px; }
    .empty { color:var(--muted); padding:14px 0; font-size:12.5px; }
    .entry { padding:8px 0; border-bottom:1px solid var(--line); }
    .entry .text { white-space:pre-wrap; margin-top:4px; }
    .bubble { border:1px solid var(--line); border-radius:10px; padding:9px 12px; margin:7px 0; background:#121b2b; }
    .bubble.user { margin-left:28px; background:rgba(52,211,153,0.11); border-color:var(--line-hi); }
    .bubble.cogent { margin-right:28px; }
    .hud-chip { width:fit-content; max-width:100%; margin:4px 0; padding:2px 8px; border:1px solid var(--line); border-radius:999px; color:var(--muted); background:#0c1320; font-size:11px; }
    .entry header { display:flex; flex-wrap:wrap; gap:7px; align-items:baseline; }
    .entry header strong { font-size:11.5px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); }
    .action { border:1px solid var(--line); border-radius:6px; padding:5px 9px; margin:6px 0; background:#0c1320; }
    .action summary { color:var(--accent); font:11.5px/1.4 ui-monospace,Consolas,monospace; }
    .action.bad summary { color:var(--danger); }
    .composer { flex-shrink:0; background:#0c1320; border-top:1px solid var(--line); padding:9px 12px; display:flex; flex-direction:column; gap:6px; }
    .voice-bar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; background:#101827; border:1px solid var(--line); }
    .voice-bar label { display:inline; font-size:11px; color:var(--muted); }
    .voice-bar select { width:auto; min-width:84px; padding:4px 8px; min-height:28px; font-size:12px; }
    .voice-bar button { min-height:28px; padding:4px 10px; font-size:12px; }
    .voice-bar input[type="checkbox"] { width:auto; min-height:0; }
    #voice-status[data-muted="true"] { color:var(--muted); }
    .voice-bar meter { width:64px; height:10px; }
    .primary { color:#062116; background:var(--accent); border-color:var(--accent); font-weight:600; }
    .primary:hover { background:#4ade80; border-color:#4ade80; }
    .filters { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:6px; margin-bottom:8px; }
    .filters input { grid-column:1/-1; }
    .notice { white-space:pre-wrap; color:var(--danger); font-size:11.5px; }
    .chips { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:8px; }
    .chips button { min-height:28px; padding:3px 9px; font-size:11.5px; }
    .chips button[aria-pressed="true"] { color:var(--accent); border-color:var(--line-hi); background:rgba(52,211,153,0.12); }
    .loop-fields { display:grid; grid-template-columns:70px minmax(0,1fr); gap:3px 8px; font-size:12px; }
    select { text-overflow:ellipsis; }
    pre,dd,.text,summary { word-break:break-word; }
    .markdown p { white-space:pre-wrap; margin:4px 0; }
    .markdown ul { padding-left:20px; margin:4px 0; }
    .markdown pre { background:#090e17; padding:8px; border-radius:6px; border:1px solid var(--line); }
    .markdown code,.mc-chip { font:12px/1.45 ui-monospace,Consolas,monospace; }
    .mc-chip { display:inline-block; color:var(--accent); border:1px solid var(--line-hi); border-radius:4px; padding:0 4px; background:rgba(52,211,153,0.1); }
    .diagnostics { flex-shrink:0; max-height:22vh; overflow:auto; border-top:1px solid var(--line); padding:4px 12px; background:#0b111c; }
    #voice-record { touch-action:none; user-select:none; }
    #voice-record[aria-pressed="true"] { color:#ffe4e6; border-color:#fb7185; background:#5f1d2c; }
    #drawer-open,#drawer-close,#drawer-scrim { display:none; }
    @media(min-width:860px) and (max-width:1100px) { .sidecar { grid-template-columns:248px minmax(0,1fr); gap:8px; padding:8px; } }
    @media(max-width:859px) {
      .sidecar { grid-template-columns:minmax(0,1fr); padding:8px; gap:6px; }
      #drawer-open,#drawer-close { display:inline-block; }
      .identity { position:fixed; inset:0 auto 0 0; width:min(340px,90vw); z-index:40; border-radius:0; padding:14px; background:#101724; transform:translateX(-100%); visibility:hidden; transition:transform .18s; }
      body.drawer-open .identity { transform:translateX(0); visibility:visible; }
      body.drawer-open #drawer-scrim { display:block; position:fixed; inset:0; width:100%; height:100%; z-index:30; background:rgba(0,0,0,.72); border:0; border-radius:0; }
      .telemetry #factory-status,.telemetry #owner-status { display:none; }
      #mission-strip { grid-template-columns:1fr; padding:6px 10px; gap:4px; }
    }
    @media(prefers-reduced-motion:reduce) { .identity { transition:none; } }
    @media(max-width:340px) { .sidecar { padding:6px; } nav button { font-size:11px; } }
`;