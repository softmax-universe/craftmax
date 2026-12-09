// First-party assets only: no CDN, inline handlers, HTML injection or credentials.
export const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>CraftMax Command Deck</title><style>
:root{color-scheme:dark;font:15px/1.5 system-ui,sans-serif;background:#10171b;color:#e5edea}
*{box-sizing:border-box}body{margin:0}header,main{max-width:1380px;margin:auto;padding:24px}
header{display:flex;gap:20px;justify-content:space-between;align-items:center;border-bottom:1px solid #34433e}
h1{font-size:25px;margin:0}h2{font-size:17px;margin:0 0 14px}p{margin:6px 0 16px}.muted,small{color:#a3b6ae}
.tag{border:1px solid #52695e;border-radius:30px;padding:5px 12px;color:#a9e5ca}main{display:grid;grid-template-columns:1fr 1.25fr;gap:20px}
section{background:#182226;border:1px solid #34433e;border-radius:12px;padding:20px;min-width:0}.wide{grid-column:1/-1}
label{display:block;margin:10px 0 5px}select,input,textarea,button{font:inherit;border-radius:6px;border:1px solid #52695e;background:#10191c;color:inherit;padding:9px}
input,select,textarea{width:100%}textarea{resize:vertical}button{cursor:pointer;background:#244b3e}button:hover{background:#32644f}button:disabled{opacity:.45;cursor:not-allowed}
.danger{background:#71382e;border-color:#a75c4d}.row{display:flex;gap:10px;align-items:center;margin-top:12px}.row>*{flex:1}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 ui-monospace,monospace;max-height:330px;overflow:auto;background:#10191c;padding:12px;border-radius:6px}
#messages{height:260px;overflow:auto;padding:4px}article{padding:10px 12px;margin:8px 0;background:#10191c;border-left:3px solid #638b78;white-space:pre-wrap;overflow-wrap:anywhere}
#notice{min-height:24px;color:#ffd3a9}summary{cursor:pointer}#health{white-space:pre-wrap}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #a9e5ca;outline-offset:2px}
@media(max-width:760px){main{grid-template-columns:1fr}header{align-items:flex-start;flex-direction:column}.wide{grid-column:auto}}
</style><script src="/ui.js" defer></script></head><body>
<header><div><h1>CraftMax <span class="muted">Command Deck</span></h1><small>Local operator console · Paper 1.21.8</small></div><span id="connection" class="tag" role="status">Connecting…</span></header>
<main>
<section><h2>Helper controls</h2><p class="muted">Select a live helper. Requests are never retried automatically.</p>
<label for="helper">Helper</label><select id="helper"><option value="">Choose a helper…</option></select>
<div class="row"><button id="query" disabled>Query inventory</button><button id="stop" class="danger" disabled>Stop helper</button></div>
<details><summary>Advanced action</summary><form id="action-form">
<label for="operation">Operation</label><select id="operation"><option>mc.goto</option><option>mc.follow</option><option>mc.dig</option><option>mc.place</option></select>
<label for="arguments">Arguments (JSON object)</label><textarea id="arguments" rows="3" spellcheck="false">{}</textarea>
<label for="deadline">Deadline (seconds, 1–60)</label><input id="deadline" type="number" min="1" max="60" value="10" required>
<div class="row"><button id="run" disabled>Dispatch once</button></div></form></details>
<label for="state">Latest observed state</label><pre id="state">No helper selected.</pre></section>
<section><h2>Conversation</h2><p id="chat-status" class="muted">Optional AIDE 2 relay is not configured.</p>
<div id="messages" role="log" aria-label="Live conversation"></div>
<form id="chat-form"><label for="text">Message</label><textarea id="text" rows="3" maxlength="4096" placeholder="Type an instruction…" required></textarea>
<div class="row"><button id="send" disabled>Send</button><button id="cancel" type="button" disabled>Cancel conversation</button></div></form>
<small>Cancel ends generation, not helper work. Use Stop helper for a running task. Voice input is not enabled in this version.</small></section>
<section class="wide"><h2>Receipts and connection health</h2><div id="notice" role="status" aria-live="polite"></div><p id="health" class="muted"></p>
<small>Only source: adapter is a world receipt. Local/protocol outcomes and chat acknowledgements are not world success. Unknown outcomes must be reconciled from fresh state, not replayed.</small>
<pre id="receipts">No receipts yet.</pre></section>
</main></body></html>`;

export function browserMain() {
  const $ = id => document.getElementById(id);
  let snapshot = null, live = false, pending = false, chatPending = false;
  const pretty = value => JSON.stringify(value, null, 2);
  const notice = text => { $('notice').textContent = text; };
  const selected = () => snapshot?.bodies.find(b => b.body === $('helper').value);
  function controls() {
    const body = selected(), ops = body?.capabilities?.ops ?? [];
    for (const [id, op] of [['query', 'mc.query'], ['stop', 'mc.stop'], ['run', $('operation').value]]) {
      // Stop remains usable while another request is awaiting its terminal receipt.
      $(id).disabled = !live || !body || !ops.includes(op) || (id !== 'stop' && pending);
    }
    const chat = live && snapshot?.relay.chat_enabled && $('helper').value === snapshot.relay.chat_body;
    $('send').disabled = !chat || chatPending;
    $('cancel').disabled = !live || !snapshot?.relay.ready;
    $('state').textContent = body ? pretty(body.state ?? 'Waiting for state…') : 'No live helper selected.';
  }
  function render(next) {
    snapshot = next;
    const previous = $('helper').value;
    $('helper').replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = ''; placeholder.textContent = 'Choose a helper…'; $('helper').append(placeholder);
    for (const body of next.bodies) {
      const option = document.createElement('option');
      option.value = body.body; option.textContent = `${body.name} · ${body.kind} · ${body.body}`;
      $('helper').append(option);
    }
    // No automatic switch to a different helper after disappearance.
    $('helper').value = next.bodies.some(b => b.body === previous) ? previous : '';
    $('connection').textContent = live ? 'Live observations' : 'Observation stream offline';
    $('health').textContent = next.servers.map(s => `${s.id}: ${s.ready ? 'connected' : 'offline'} · generation ${s.generation} · pending ${s.pending}`).join('\n');
    $('chat-status').textContent = !next.relay.configured ? 'Optional AIDE 2 relay is not configured.'
      : !next.relay.ready ? 'Relay unavailable. No offline queue.'
      : !next.relay.chat_enabled ? 'Chat disabled: waiting for the host-pinned live helper and owner.'
      : `Chat pinned to ${next.relay.chat_body} · ${next.relay.busy ? 'working' : 'ready'}`;
    $('messages').replaceChildren();
    for (const event of next.events.filter(e => e.type === 'chat.message')) {
      const item = document.createElement('article');
      item.textContent = `${event.data.role}: ${event.data.text}`; $('messages').append(item);
    }
    $('receipts').textContent = next.events.filter(e => e.type.endsWith('.receipt')).reverse().map(pretty).join('\n\n') || 'No receipts yet.';
    controls();
  }
  async function post(path, data) {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error ?? 'Request refused');
    return result;
  }
  async function act(op, args, deadline_s = 10) {
    const body = $('helper').value;
    if (!live || !body) return;
    pending = true; controls(); notice('Dispatched once; awaiting the actual outcome…');
    try {
      const receipt = await post('/api/action', { body, op, args, deadline_s });
      notice(`${op}: ${receipt.source ?? 'unknown'} / ${receipt.result?.status ?? 'no terminal status'} / ${receipt.result?.code ?? receipt.error?.code ?? 'unknown'}`);
    } catch (error) { notice(`${error.message}. Delivery may be unknown; inspect state before another action.`); }
    finally { pending = false; controls(); }
  }
  $('helper').addEventListener('change', controls);
  $('operation').addEventListener('change', controls);
  $('query').addEventListener('click', () => act('mc.query', { what: 'inventory' }));
  $('stop').addEventListener('click', () => act('mc.stop', {}));
  $('action-form').addEventListener('submit', event => {
    event.preventDefault();
    try { const args = JSON.parse($('arguments').value); void act($('operation').value, args, Number($('deadline').value)); }
    catch { notice('Arguments must be valid JSON. Nothing was dispatched.'); }
  });
  $('chat-form').addEventListener('submit', async event => {
    event.preventDefault();
    if ($('send').disabled) return;
    chatPending = true; controls();
    try {
      await post('/api/chat', { body: $('helper').value, text: $('text').value });
      $('text').value = ''; notice('Conversation input acknowledged; this is not a world receipt.');
    } catch (error) { notice(`${error.message}. Input was not retried.`); }
    finally { chatPending = false; controls(); }
  });
  $('cancel').addEventListener('click', async () => {
    try { await post('/api/cancel', {}); notice('Conversation cancellation acknowledged. Helper tasks need Stop helper.'); }
    catch (error) { notice(error.message); }
  });
  const stream = new EventSource('/api/stream');
  stream.addEventListener('snapshot', event => {
    try { live = true; render(JSON.parse(event.data)); }
    catch { live = false; notice('Invalid observation; controls disabled.'); controls(); }
  });
  stream.onerror = () => { live = false; $('connection').textContent = 'Observation stream offline'; controls(); };
}
export const script = `(${browserMain.toString()})();`;
