#!/usr/bin/env node
// Run alongside a prepared, stopped v4 workspace. No native CraftMax coglet or shadow app.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge } from '../../connector/aide2.mjs';
import { localRelay } from './relay.mjs';
import { Sidecar, createSidecarHandler, observeController } from './sidecar.mjs';
import { sidecarHTML } from './ui.mjs';
import { factorySnapshot } from './factory.mjs';
import { deckControls } from './controls.mjs';
import { configuredVoice } from './voice.mjs';

export async function launch(env = process.env) {
  const harness = resolve(required(env,'AIDE2_HARNESS_V4'));
  const directory = resolve(required(env,'AIDE_WORKSPACE'));
  const body = required(env,'CRAFTMAX_BODY'), owner = required(env,'CRAFTMAX_OWNER');
  const adapterToken = readFileSync(required(env,'ADAPTER_TOKEN_FILE'),'utf8').trim();
  const registry = JSON.parse(readFileSync(join(directory,'registry.json'),'utf8'));
  if (registry.craftmax) throw Error('Remove the retired native craftmax registry entry first');
  const sidecar = new Sidecar();
  const workspace = randomUUID(), token = randomUUID();
  const privateDir = mkdtempSync(join(tmpdir(),'craftmax-deck-'));
  let handler, controller, bridge, relay, refreshTimer;
  const server = createServer(async(req,res) => {
    if (handler && await handler(req,res)) return;
    res.writeHead(404);res.end();
  });
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  let closing;
  const close = () => closing ??= (async() => {
    clearInterval(refreshTimer);sidecar.close();bridge?.stop();controller?.stop();relay?.close();
    server.closeAllConnections();await new Promise(resolve => server.close(resolve));
    rmSync(privateDir,{recursive:true,force:true});
  })();
  try {
    await once(server.listen(port,'127.0.0.1'),'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    relay = localRelay(server,workspace,token,{onThread:t=>sidecar.pinThread(t),onNotice:m=>sidecar.notice(m)});
    const bootstrap = join(privateDir,'bootstrap.json');
    writeFileSync(bootstrap,JSON.stringify({workspace_id:workspace,credential:token,platform_url:origin}),{mode:0o600});
    const connector = new Connector({servers:[{id:'paper',url:env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`,token:adapterToken}],
      textSafety:{root:join(directory,'owner-text'),context:id=>{
        const metadata = bridge?.bodies.get(id), current = bridge?.states.get(id);
        const live = id === body && metadata?.owner?.player === owner && bridge?.ready && connector.routes.has(id);
        return {owner:metadata?.owner?.player,available:!!live,
          custody:`deck:${workspace}:${bridge?.epoch}:${connector.routes.get(id)?.generation}:${id}`,
          policy:{data_class:metadata?.owner?.data_class,
          owner_online:current?.data?.owner?.online === true,reply_allowed:!!live,mode:replyModeForClass(metadata?.owner?.data_class)}};
      }}});
    bridge = new Aide2Bridge({connector,platformURL:origin,workspaceId:workspace,token,chatBody:body,chatOwner:owner,
      ownerChat:{send:p=>relay.request('chat.send',p),live:t=>relay.ready && relay.thread===t}});
    const controls = deckControls({sidecar,relay,connector,bridge,body,owner});
    handler = createSidecarHandler(sidecar,{html:sidecarHTML,origin,...controls,voice:configuredVoice(env),
      getState:()=>sidecar.snapshot().state,getTasks:()=>sidecar.snapshot().tasks,
      selectHelper:requested=>{if(requested!==body)throw Error('This deck is host-pinned; restart with another CRAFTMAX_BODY');return {body};}});
    const { Controller } = await import(pathToFileURL(join(harness,'controller/controller.ts')));
    const before = process.env.AIDE_BOOTSTRAP;
    try {process.env.AIDE_BOOTSTRAP = bootstrap;controller = new Controller(directory,observeController(sidecar));}
    finally {if(before===undefined)delete process.env.AIDE_BOOTSTRAP;else process.env.AIDE_BOOTSTRAP=before;}
    // Relay credentialSource reads the private bootstrap on reconnect; never overwrite the user's file.
    bridge.on('status', status=>{if(status.state==='ready')controls.history().catch(e=>sidecar.error({message:e.message}));});
    bridge.start();
    let refreshing = false;
    const refresh = async() => {
      if(refreshing)return;refreshing=true;
      try {
        const live = bridge.ready && connector.routes.has(body);
        sidecar.emit('state.update',{status:{...sidecar.view.status,body,connected:!!live,mode:'aide2',
          adapter:env.ADAPTER_URL ?? 'local Paper',speaker_model:env.AIDE_SPEAKER_MODEL ?? 'workspace configured',factory_model:env.AIDE_PI_MODEL ?? 'workspace configured'},
          bodies:live?[...bridge.bodies.values()]:[],state:controls.projectState()});
        if(existsSync(join(directory,'data/factory/orchestrator/orchestrator.sqlite')))sidecar.emit('task.update',await factorySnapshot(directory));
      }catch(e){sidecar.error({message:e.message});}finally{refreshing=false;}
    };
    refreshTimer = setInterval(refresh,1000);await refresh();
    console.log(JSON.stringify({url:origin,body,mode:'aide2'}));
    return {origin,close,bridge,sidecar,relay};
  }catch(e){await close();throw e;}
}
export function replyModeForClass(dataClass) {return dataClass === 'adult' ? 'blocklist-moderation' : 'strict-allowlist';}
function required(env,key) {if(!env[key])throw Error(`${key} required`);return env[key];}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch().then(runtime=>{
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>runtime.close().then(()=>process.exit(0)));
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
