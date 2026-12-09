// Public Node entrypoint. RCON is setup/verification only.
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { options } from './start.mjs';
import { createSession, until, attachEndpoint } from './session.mjs';
import { fastPolicy } from './policy.mjs';
import { benchmark } from './bench.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AIDE fast loop</title>
<style>body{max-width:56rem;margin:2rem auto;font:16px system-ui;padding:1rem}pre{white-space:pre-wrap;overflow-wrap:anywhere}textarea{width:100%;min-height:5rem}button,input{padding:.5rem;margin:.3rem}</style>
<h1>AIDE fast loop</h1><p>Protocol-only reference stub: structured commands use the subscribed policy. No Speaker, builder or model runs here.</p>
<button data-command="follow">Follow owner (1s)</button><button data-command="stop">Stop</button>
<form id="dig">Dig one block: <input name="x" type="number" placeholder="x" required><input name="y" type="number" placeholder="y" required><input name="z" type="number" placeholder="z" required><button>Dig</button></form>
<form id="chat" hidden><textarea name="text"></textarea></form><pre id="out">Connecting…</pre>
<script>const out=document.querySelector('#out');const show=x=>{out.textContent+='\\n'+JSON.stringify(x,null,2)};async function post(path,p){try{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(p)});show(await r.json())}catch(e){show({error:e.message})}};document.querySelectorAll('[data-command]').forEach(b=>b.onclick=()=>post('/command',{command:b.dataset.command}));document.querySelector('#dig').onsubmit=e=>{e.preventDefault();post('/command',{command:'dig',args:Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,Number(v)]))})};document.querySelector('#chat').onsubmit=e=>{e.preventDefault();post('/chat',{text:new FormData(e.target).get('text')})};fetch('/state').then(r=>r.json()).then(x=>out.textContent=JSON.stringify(x,null,2));</script></html>`;

export async function runLive(opts) {
  let owner, rcon, session, stopping = false;
  const state = process.env.CRAFTMAX_STATE;
  const cleanup = async () => { if (stopping) return; stopping = true; await session?.close(); owner?.quit(); rcon?.close(); };
  const signal = () => cleanup().finally(() => process.exit(0));
  process.once('SIGTERM', signal); process.once('SIGINT', signal);
  try {
    const config = { id: 'paper', url: `ws://127.0.0.1:${process.env.ADAPTER_PORT}`, token: readFileSync(process.env.ADAPTER_TOKEN_FILE, 'utf8').trim() };
    if (opts.platformUrl) {
      session = attachEndpoint({ serverConfig: config, platformURL: opts.platformUrl, workspaceId: opts.workspace,
        token: readFileSync(opts.tokenFile, 'utf8').trim(), body: opts.body, player: opts.player });
      await until(() => session.bridge.ready, 30000);
      console.log('AIDE 2 frontend attached. External harness owns policy, chat and model configuration.');
      await new Promise(() => {});
    }
    if (opts.benchmark) {
      rcon = await Rcon.connect({ port: Number(process.env.RCON_PORT), password: readFileSync(join(state, 'rcon.secret'), 'utf8').trim() });
      owner = await joinOwner({ port: Number(process.env.MC_PORT), username: 'FastLoopOwner' });
      await rcon.run('op FastLoopOwner'); await rcon.run('tp FastLoopOwner 0 78 0');
      owner.bot.chat('/helper claim'); await delay(600); owner.bot.chat('/helper spawn Pip'); await delay(600);
      return await benchmark({ ...opts, live: {
        config,
        prepareDig: async p => { await rcon.run(`setblock ${p.x} ${p.y} ${p.z} dirt`); },
        verifyDig: p => until(() => owner.blockAt(p.x, p.y, p.z) === 'air'),
      } });
    }
    let policy;
    const port = Number(process.env.FAST_LOOP_PORT ?? 28800);
    const origin = `http://127.0.0.1:${port}`;
    console.log(`Join Paper 1.21.8 at 127.0.0.1:${process.env.MC_PORT}; /helper claim then /helper spawn Pip. Open ${origin}`);
    session = await createSession({ serverConfig: config, body: opts.body, player: opts.player, port, discoveryTimeout: 600000,
      handler: async (req, res) => {
        const json = (status, data) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
        try {
          if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) throw Error('Foreign host/origin');
          if (req.method === 'GET' && req.url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
          if (req.method === 'GET' && req.url === '/state') return json(200, { selected: session?.selected, state: session && [...session.latest.values()], metrics: session?.metrics, backend: 'protocol-only-stub' });
          if (!policy || !session?.healthy()) throw Error('Waiting for an unambiguous live helper');
          if (req.method !== 'POST' || !['/command', '/chat'].includes(req.url) || req.headers['content-type'] !== 'application/json') throw Error('Expected JSON command');
          let text = ''; for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > 4096) throw Error('Request too large'); }
          const p = JSON.parse(text);
          if (req.url === '/command') return json(200, await policy.command(p.command, p.args));
          if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 2000) throw Error('Expected bounded chat text');
          throw Error('Protocol-only stub has no Speaker; attach a separately provisioned AIDE 2 harness for chat');
        } catch (e) { json(400, { error: e.message }); }
      } });
    policy = await fastPolicy(session, opts.cogletDir);
    console.log(JSON.stringify({ ready: true, url: origin, body: session.selected.body, backend: 'protocol-only-stub' }));
    await new Promise(resolve => session.once('stop', resolve));
  } finally { process.off('SIGTERM', signal); process.off('SIGINT', signal); await cleanup(); }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const benchmark = process.argv.includes('--benchmark');
  runLive({ ...options(process.argv.slice(2).filter(a => a !== '--benchmark')), benchmark }).catch(e => { console.error(e.stack); process.exitCode = 1; });
}
