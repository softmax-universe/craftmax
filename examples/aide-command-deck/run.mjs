#!/usr/bin/env node
// Run alongside a prepared, stopped v4 workspace. No native CraftMax coglet or shadow app.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../../connector/index.mjs';
import { Aide2Bridge, registration } from '../../connector/aide2.mjs';
import { SkillController } from '../../connector/skill-controller.mjs';
import { playProfile, replyModeForBody } from '../../connector/play-profile.mjs';
import { localRelay } from './relay.mjs';
import { Sidecar, createSidecarHandler, observeController } from './sidecar.mjs';
import { sidecarHTML } from './ui.mjs';
import { factorySnapshot, factoryTask } from './factory.mjs';
import {createCapabilityTicketStore} from './factory-tickets.mjs';
import { deckControls } from './controls.mjs';
import { configuredVoice } from './voice.mjs';
import { createHudSync } from './hud.mjs';
import { modelSettings, recoverModelSettings } from './model-settings.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { localBuildApproval, localBuildConsentGuide } from './build-approval.mjs';
import {configuredWorldMemory} from './world-memory.mjs';
import {observeTraceConnector} from './trace.mjs';
import {redactor} from '../../connector/security.mjs';
import {prepareWatchdogControl,watchdogControllerClass,watchdogPause,ownerWatchdogs} from './watchdog-control.mjs';
import {workspaceIdentity} from './workspace.mjs';

// Trusted selection boundary shared by the HTTP lock and host startup.
export function selectOwnerHelper(bridge,owner,body) {
  if(!bridge?.ready || !bridge.connector.routes.has(body) || bridge.bodies.get(body)?.owner?.player!==owner)
    throw Error('Helper is not live or is owned by another player');
  bridge.chatBody=body;return body;
}

// Resolve the requested helper at admission; each returned lease keeps its
// original body/route/epochs even if the Deck lock changes during that job.
export function ownerBuildApproval({env,owner,connector,getBridge}) {
  if(env.CRAFTMAX_AUTO_APPROVE_BUILD!=='1')return undefined;
  return input=>localBuildApproval({env,body:input.body,owner,connector,getBridge})(input);
}

export function ownerSkillControllers({create,isOwned}) {
  const controllers=new Map();
  return {
    run:input=>{const body=input?.body;if(!isOwned(body))throw Error('Helper is not live or owned');
      if(!controllers.has(body))controllers.set(body,create(body));return controllers.get(body).run(input);},
    active:body=>controllers.get(body)?.active(body)??false,
    cancel:body=>{if(body!==undefined)return controllers.get(body)?.cancel(body);
      for(const controller of controllers.values())controller.cancel();},
    close:()=>{for(const c of controllers.values())c.close();controllers.clear();},
  };
}
export function ownerTraceConnector(sidecar,ownedRoute) {
  const observers=new Map();sidecar.transportTrace=true;
  return {
    log:event=>{const body=event.message?.params?.body;if(!ownedRoute(body))return;
      if(!observers.has(body))observers.set(body,observeTraceConnector(sidecar,body,ownedRoute));observers.get(body).log(event);},
    outcome:value=>observers.get(value.body)?.outcome(value),
  };
}

export async function launch(env = process.env, {startWatchdog} = {}) {
  const harness = resolve(required(env,'AIDE2_HARNESS_V4'));
  const directory = resolve(required(env,'AIDE_WORKSPACE'));
  let body=env.CRAFTMAX_BODY || undefined;
  const owner=required(env,'CRAFTMAX_OWNER');
  if(!/^p_[\w-]+$/.test(owner) || body!==undefined && !/^h_[\w-]+$/.test(body))throw Error('Invalid pinned helper/owner');
  const worldMemory=configuredWorldMemory(env,directory,owner);
  const adapterToken = readFileSync(required(env,'ADAPTER_TOKEN_FILE'),'utf8').trim();
  recoverModelSettings(directory);
  const registry = JSON.parse(readFileSync(join(directory,'registry.json'),'utf8'));
  if (registry.craftmax) throw Error('Remove the retired native craftmax registry entry first');
  const sidecar = new Sidecar();
  const controllerName = env.AIDE_COGLET_NAME ?? process.env.AIDE_COGLET_NAME ?? 'controller';
  const workspace = workspaceIdentity(directory, controllerName), token = randomUUID();
  const privateDir = mkdtempSync(join(tmpdir(),'craftmax-deck-'));
  let handler, controller, bridge, relay, refreshTimer, hud, watchdog, settings;
  const beforeBootstrap=process.env.AIDE_BOOTSTRAP;
  const isOwned=id=>!!bridge?.ready && bridge.connector.routes.has(id) && bridge.bodies.get(id)?.owner?.player===owner;
  const traceConnector=ownerTraceConnector(sidecar,id=>isOwned(id) ? bridge.connector.routes.get(id) : undefined);
  const ownerRoster=()=>bridge?.ready ? [...bridge.bodies.values()].filter(b=>bridge.connector.routes.has(b.body) && b.owner?.player===owner) : [];
  const selectHelper=requested=>{
    body=selectOwnerHelper(bridge,owner,requested);hud?.retarget(body);
    sidecar.emit('state.update',{status:{...sidecar.view.status,body},bodies:ownerRoster(),state:controls?.projectState()});
    syncHud();return {body};
  };
  let controls;
  const syncHud = () => {
    sidecar.projectPresence('tick');
    if(bridge?.ready && bridge.connector.routes.has(body) && bridge.bodies.get(body)?.owner?.player === owner) hud?.syncHud(sidecar.view);
    else hud?.invalidate();
  };
  if(env.RCON_PORT && env.RCON_PASSWORD) {
    const rconPort = Number(env.RCON_PORT);
    if(!Number.isSafeInteger(rconPort) || rconPort < 1 || rconPort > 65535) throw Error('Invalid RCON_PORT');
    // Old adapters accept --mood as literal text: never probe them with it.
    hud = createHudSync({body,supportsMood:env.CRAFTMAX_HUD_MOODS==='1',onUpdate:update=>sidecar.emit('hud.update',update),onError:()=>sidecar.error({message:'HUD sync failed; check RCON and pinned helper ownership'}),send:async command=>{
      const target=/^helper hud (h_[\w-]+) /.exec(command)?.[1];
      if(!target) throw Error('Invalid HUD target');
      if(!bridge?.ready || !bridge.connector.routes.has(target)) return;
      const liveBody = bridge.bodies.get(target);
      if(liveBody?.owner?.player !== owner) throw Error('HUD helper not live');
      if(liveBody?.owner?.online === false) return;
      const rcon = await Rcon.connect({host:env.MC_HOST ?? '127.0.0.1',port:rconPort,password:env.RCON_PASSWORD,timeoutMs:1000});
      try {
        if(!bridge?.ready || !target || !bridge.connector.routes.has(target) || bridge.bodies.get(target)?.owner?.player !== owner) throw Error('HUD helper not live');
        if(bridge.bodies.get(target)?.owner?.online === false) return;
        const response = await rcon.run(command);
        const trimmed = response.trim();
        if(trimmed && trimmed !== 'helper: HUD updated' && trimmed !== 'helper: HUD body unavailable') throw Error('HUD command rejected');
      } finally {rcon.close();}
    }});
  }
  const server = createServer(async(req,res) => {
    if (handler && await handler(req,res)) return;
    res.writeHead(404);res.end();
  });
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  let closing;
  const close = () => closing ??= (async() => {
    clearInterval(refreshTimer);await watchdog?.close();
    try {settings?.close();} catch {console.error('Could not restore pending model settings during shutdown');}
    await hud?.close();sidecar.close();bridge?.skillController?.close();bridge?.stop();controller?.stop();relay?.close();
    if(beforeBootstrap===undefined)delete process.env.AIDE_BOOTSTRAP;else process.env.AIDE_BOOTSTRAP=beforeBootstrap;
    server.closeAllConnections();await new Promise(resolve => server.close(resolve));
    rmSync(privateDir,{recursive:true,force:true});
  })();
  try {
    await once(server.listen(port,'127.0.0.1'),'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    relay = localRelay(server,workspace,token,{admitChat:id=>settings.admit(id),onThread:t=>sidecar.pinThread(t),onNotice:m=>{sidecar.notice(m);syncHud();}});
    const bootstrap = join(privateDir,'bootstrap.json');
    writeFileSync(bootstrap,JSON.stringify({workspace_id:workspace,credential:token,platform_url:origin}),{mode:0o600});
    const connector = new Connector({log:traceConnector.log,servers:[{id:'paper',url:env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`,token:adapterToken}],
      textSafety:{root:join(directory,'owner-text'),context:id=>{
        const metadata = bridge?.bodies.get(id), current = bridge?.states.get(id);
        const live = metadata?.owner?.player === owner && bridge?.ready && connector.routes.has(id);
        return {owner:metadata?.owner?.player,available:!!live,
          custody:`deck:${workspace}:${bridge?.epoch}:${connector.routes.get(id)?.generation}:${id}`,
          policy:{data_class:metadata?.owner?.data_class,
          owner_online:current?.data?.owner?.online === true,reply_allowed:!!live,mode:replyModeForBody(metadata)}};
      }}});
    connector.on('action-outcome',value=>traceConnector.outcome(redactor([...connector.credentials])(value)));
    const buildApproval=ownerBuildApproval({env,owner,connector,getBridge:()=>bridge});
    bridge = new Aide2Bridge({connector,platformURL:origin,workspaceId:workspace,token,chatBody:body,chatOwner:owner,worldMemory,
      ownerChat:{send:p=>relay.request('chat.send',p),live:t=>relay.ready && relay.thread===t},
      factoryTicketStore:createCapabilityTicketStore(directory),
      buildApproval,...(buildApproval?{buildConsentGuide:localBuildConsentGuide}:{})});
    // Always wired for this launch. Typed route composition needs no separate
    // provider credentials and never substitutes simulation for live proof.
    bridge.skillController = ownerSkillControllers({isOwned,create:body=>new SkillController({connector,body,owner,
      synthesizedDir:join(directory,'skill-memory','routes'),approve:bridge.buildApproval,
      registration:()=>registration(connector),
      isLive:()=>isOwned(body)})});

    // Observation only: admission is not proof of a model reply or world success.
    bridge.on('job-ended',event=>sidecar.emit('controller.job.ended',event));
    settings = modelSettings({directory,env,sidecar,controller:()=>controller});
    controls = deckControls({sidecar,relay,connector,bridge,body,owner,settings,getBody:()=>body});
    handler = createSidecarHandler(sidecar,{html:sidecarHTML,origin,...controls,
      voiceHud:value=>hud?.voiceHud(value),
      chat:async (text,options,turn)=>{const receipt=await controls.chat(text,options);if(receipt.accepted===true)hud?.admitTurn(turn);return receipt;},
      voice:configuredVoice(env),
      getState:()=>sidecar.snapshot().state,getTasks:()=>sidecar.snapshot().tasks,
      selectHelper});
    const { Controller } = await import(pathToFileURL(join(harness,'controller/controller.ts')));
    const watchdogControl = prepareWatchdogControl(directory);
    const DeckController = watchdogControllerClass(Controller,watchdogControl);
    const beforeName = process.env.AIDE_COGLET_NAME;
    const observe = observeController(sidecar);
    // Replacement Speaker and future builders also need the private bootstrap.
    process.env.AIDE_BOOTSTRAP = bootstrap;
    try {process.env.AIDE_COGLET_NAME = controllerName;controller = new DeckController(directory,event=>{settings.observe(event);observe(event);syncHud();});}
    finally {
      if(beforeName===undefined)delete process.env.AIDE_COGLET_NAME;else process.env.AIDE_COGLET_NAME=beforeName;
    }
    // The detector owns evidence/thresholds; its only producer-control authority
    // is this scoped, acknowledged request to our registered local coglet.
    startWatchdog ??= (await import('./watchdog.mjs')).startWatchdog;
    watchdog = ownerWatchdogs({sidecar,startWatchdog,bridge,owner,isOwned,
      pause:retireJobs=>watchdogPause(controller,{token:watchdogControl.token,getThread:()=>sidecar.thread,retireJobs}),
      resolveTask:id=>factoryTask(directory,id)});
    // Relay credentialSource reads the private bootstrap on reconnect; never overwrite the user's file.
    bridge.on('status', status=>{
      syncHud();
      if(status.state==='world-memory-write-failed')sidecar.error({message:'World-Memory could not be persisted; inspect the host memory path/permissions. No action was retried.'});
      if(status.state==='ready')controls.history().then(syncHud).catch(e=>sidecar.error({message:e.message}));
    });
    bridge.start();
    let refreshing = false, lastStateJson = '', lastTasksJson = '';
    const refresh = async() => {
      if(refreshing)return;refreshing=true;
      try {
        const roster=ownerRoster();
        if(!body && roster.length)selectHelper(roster[0].body);
        const live = roster.some(b=>b.body===body);
        const metadata = live ? bridge.bodies.get(body) : undefined;
        const nextState = {status:{...sidecar.view.status,body,connected:!!live,mode:'aide2',
          play_profile:metadata ? playProfile(metadata) : null,reply_mode:metadata ? replyModeForBody(metadata) : null,
          adapter:env.ADAPTER_URL ?? 'local Paper',...settings.get()},
          bodies:roster,state:controls.projectState()};
        const stateJson = JSON.stringify(nextState);
        if (stateJson !== lastStateJson) { lastStateJson = stateJson; sidecar.emit('state.update', nextState); }
        await watchdog.sync(roster);
        const nextTasks = await factorySnapshot(directory);
        const tasksJson = JSON.stringify(nextTasks);
        if (tasksJson !== lastTasksJson) { lastTasksJson = tasksJson; sidecar.emit('task.update', nextTasks); }

        syncHud();
      }catch(e){sidecar.error({message:e.message});}finally{refreshing=false;}
    };
    refreshTimer = setInterval(refresh,1000);await refresh();
    console.log(JSON.stringify({url:origin,body,mode:'aide2'}));
    return {origin,close,bridge,sidecar,relay,watchdog};
  }catch(e){await close();throw e;}
}
// Compatibility for callers that have classification only; no creative inference.
export function replyModeForClass(dataClass) {return replyModeForBody({owner:{data_class:dataClass}});}
function required(env,key) {if(!env[key])throw Error(`${key} required`);return env[key];}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  launch().then(runtime=>{
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>runtime.close().then(()=>process.exit(0)));
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
