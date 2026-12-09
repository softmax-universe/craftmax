#!/usr/bin/env node
// Disposable reference village host. Never loads an unfiltered fixture transport.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {Connector,WireError,endpointConfig} from '../driver/src/client.mjs';
import {VillageDirector} from '../minds/village-director/index.js';
import {dialogue} from '../minds/village-director/dialogue.js';
import {createModelPort} from '../minds/model-port/index.js';
import {grantHostVillageText} from '../minds/reply-filter/provenance.js';
import {openAIBackend} from './village-model.mjs';
import {pollVillagePresence} from './village-presence.mjs';

export function createVillageSession({roster,port,root,endpoint,now=()=>performance.now(),ConnectorClass=Connector}) {
  const session=randomUUID(), contexts=new Map();
  let director, stopped=false, welcomePending=false;
  const client=new ConnectorClass({...endpoint,pace:true,textSafety:{root,context:body=>{
    const c=contexts.get(body);
    if(!c || stopped || !c.current())return null;
    const {current,until,...safe}=c;
    return now()<until?safe:null;
  }}});
  const act=(...args)=>client.act(...args);
  const speak=async(body,text,{current,click=null})=>{
    if(stopped || !current())return null;
    const context={owner:click?.player??'village-ambient',custody:`${session}:${director.epoch}`,
      available:true,villager:body,ops:['villager.say','villager.say_local'],
      ...(click?{click:click.click}:{}),
      policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:160,adult:160}},
      current,until:now()+(click?1_500:2_000)};
    contexts.set(body,context);
    const {current:_,until:__,...safe}=context;
    const kind=click?'villager.say':'villager.say_local';
    const payload=click?{villager:body,player:click.player,click:click.click,text}:{text};
    const grant=grantHostVillageText(root,{kind,body,payload},safe);
    try {
      if(!current())return null;
      return await act(kind,body,payload,{id:grant.action.correlation_id,deadline_s:2});
    } catch(error) {
      // A durable policy refusal is an undelivered turn, not a broken session.
      // Only known pre-send refusals are benign. A changed epoch cannot hide
      // uncertainty after dispatch. Never retry or erase durable custody.
      if(error instanceof WireError && ['text_suppressed','text_busy',
        'text/session authority changed before send'].includes(error.message))return null;
      throw error;
    } finally {grant.release();if(contexts.get(body)===context)contexts.delete(body);}
  };
  director=new VillageDirector({villagers:roster.villagers,port,act,speak,now});
  return {client,director,
    async start() {await client.connect();},
    async receive(message) {
      const visit=director.observe(message);
      if(!visit || welcomePending)return;
      const current=()=>!director.closed&&director.epoch===visit.epoch;
      // Immediate bounded welcome preserves the click deadline even with a hung
      // ambient model. Subsequent conversations incorporate this anonymous visit.
      welcomePending=true;
      try {await speak(visit.villager.id,dialogue.welcome,{current,click:message.params.data});}
      finally {welcomePending=false;}
    },
    close() {stopped=true;contexts.clear();director.close();client.close();},
  };
}

export async function main() {
  if(!process.env.VILLAGE_ROSTER || !process.env.VILLAGE_LEDGER)throw Error('Use demo/village.sh up (or supply VILLAGE_ROSTER and VILLAGE_LEDGER)');
  const roster=JSON.parse(readFileSync(process.env.VILLAGE_ROSTER,'utf8'));
  const port=createModelPort({backend:openAIBackend(),mode:'live'});
  const host=createVillageSession({roster,port,root:resolve(process.env.VILLAGE_LEDGER),endpoint:endpointConfig()});
  const receives=new Set();
  let timer, presence;
  const stop=()=>{clearInterval(timer);presence?.close();host.close();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try {
    await host.start();
    presence=pollVillagePresence(host.director);await presence.ready;
    timer=setInterval(()=>{
      try {host.director.tick();} catch(error) {host.director.failure=error;stop();}
    },250);
    console.log('Village Director ready. Right-click a townsfolk or address them by name nearby.');
    while(!host.director.closed) {
      let event;
      try {event=await host.client.next(m=>typeof m.method==='string',{timeoutMs:60_000});}
      catch(error) {
        if(host.director.closed)break;
        if(!host.client.closed && /^no matching message/.test(error.message))continue;
        throw error;
      }
      // Keep the event pump independent of paced welcome sends/model calls.
      const receive=host.receive(event).catch(error=>{host.director.failure=error;stop();});
      receives.add(receive);
      receive.finally(()=>receives.delete(receive));
    }
  } finally {
    stop();
    // Closing the event pump is not proof that issued speech settled. Observe
    // both ambient and private deliveries before deciding the process outcome.
    await Promise.allSettled([host.director.idle(),...receives]);
    process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
  }
  if(host.director.failure)throw host.director.failure;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Village Director stopped; check adapter availability and model configuration.');process.exitCode=1;});
