// Model selection is a workspace setting, not an inference credential.
import {readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {sanitize} from './diagnostic-sanitize.mjs';

function replaceRegistry(path,source) {
  const temporary=path+'.command-deck-'+randomUUID()+'.tmp';
  try {
    writeFileSync(temporary,source,{flag:'wx',mode:0o600});
    renameSync(temporary,path);
  } finally {try{unlinkSync(temporary);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
export function recoverModelSettings(directory) {
  const path=join(directory,'registry.json'),recovery=path+'.command-deck-accepted.json';
  let accepted;
  try {accepted=readFileSync(recovery,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(accepted!==undefined) {JSON.parse(accepted);replaceRegistry(path,accepted);unlinkSync(recovery);}
}

const fallback = 'openrouter/anthropic/claude-sonnet-5.5';
const keys = {speaker_model:'AIDE_SPEAKER_MODEL',speaker_thinking:'AIDE_SPEAKER_THINKING',factory_model:'AIDE_PI_MODEL'};
export function validateModelIdentifier(value, label, maxLength = 512, env = process.env) {
  if (typeof value !== 'string' || !value.isWellFormed() || !value.trim() ||
      value.length > maxLength || /[\x00-\x1f\x7f]/.test(value))
    throw Error('Expected nonempty well-formed ' + label + ' (at most ' + maxLength + ' characters)');
  const model = value.trim();
  if (sanitize(model) !== model || (env !== process.env && sanitize(model, env) !== model))
    throw Error('Model identifiers must not contain credentials or credential-like text');
  return model;
}
export function validateSettings(value) {
  if(!value || typeof value !== 'object' || Array.isArray(value))throw Error('Expected model settings object');
  const result = {};
  for(const key of ['speaker_model','factory_model']) result[key] = validateModelIdentifier(value[key], key);
  if(!['off','low','medium'].includes(value.speaker_thinking))throw Error('Expected speaker_thinking: off, low or medium');
  result.speaker_thinking = value.speaker_thinking;
  return result;
}
export function modelSettings({directory,env=process.env,sidecar,controller}) {
  const path=join(directory,'registry.json'), pending=new Set(), builders=new Set(), busyThreads=new Set(), admissions=new Map(), speakerSequences=new Map();
  const covered=receipt=>typeof receipt?.thread==='string' && Number.isSafeInteger(receipt.seq) && receipt.seq>0 && receipt.seq<=(speakerSequences.get(receipt.thread) ?? 0);
  let reloading=false, speakerStarted=false, startup, unavailable, closed=false, pendingSource;
  const startupEvent=event=>event?.params?.coglet==='speaker' && event?.params?.instance===undefined;
  const read=()=>JSON.parse(readFileSync(path,'utf8'));
  const recovery=path+'.command-deck-accepted.json';
  // The write-ahead copy is removed only after qualification commits. Recovery
  // must precede Controller startup; unreadable/unwritable recovery fails closed.
  recoverModelSettings(directory);
  const registry=read();
  let current=validateSettings(registry.speaker?.command_deck_models ?? {
    speaker_model:env.AIDE_SPEAKER_MODEL ?? env.AIDE_PI_MODEL ?? fallback,
    speaker_thinking:env.AIDE_SPEAKER_THINKING ?? 'off',factory_model:env.AIDE_PI_MODEL ?? fallback});
  const before=Object.fromEntries(Object.values(keys).map(key=>[key,process.env[key]]));
  const setEnv=value=>{for(const [key,name] of Object.entries(keys))process.env[name]=value[key];};
  const publish=()=>sidecar.emit('state.update',{status:{...sidecar.view.status,...current}});
  // Controller reads the parent's env, even when launch received a separate env object.
  setEnv(current);publish();
  return {
    get:()=>({...current}),
    admit(id) {
      if(closed)throw Error('Model settings are closed');
      if(unavailable)throw Error(unavailable);
      if(reloading)throw Error('Model settings are being applied; send chat after completion');
      // Each transport attempt owns its reservation, even when its routed ID is
      // duplicated. A refusal must not retire an earlier uncertain attempt.
      const token=Symbol(),reservation={id};admissions.set(token,reservation);
      const settle=receipt=>{
        if(!reservation.uncertain && (receipt===undefined || covered(receipt)))admissions.delete(token);
        else reservation.receipt=receipt; // ACK alone can precede Router outbox publication.
      };
      // A lost reply is not a refusal: preserve custody until the matching
      // Controller start, or an explicit Deck restart (never restart Paper).
      settle.uncertain=()=>{reservation.uncertain=true;};
      return settle;
    },
    observe({kind,name,call_id,health,event}) {
      if(closed)return;
      if(name==='speaker' && kind==='event' && event?.type==='chat.state') {
        const {thread,busy}=event.params ?? {};
        if(typeof thread==='string' && busy===true)busyThreads.add(thread);
        else if(busy===false)busyThreads.delete(thread);
      }
      if(reloading && kind==='coglet.status' && name==='speaker' && health==='running')speakerStarted=true;
      // Only Controller-owned readiness counts, not the spawn-attempt status.
      if(reloading && speakerStarted && kind==='event' && name==='controller' && startupEvent(event)) {
        if(event.type==='coglet.started')startup?.resolve();
        if(event.type==='coglet.failing')startup?.reject(Error('Replacement Speaker failed to start'));
      }
      if(name==='speaker' || name?.startsWith('factory/')) {
        if(kind==='call.start') {
          pending.add(call_id);
          if(name==='speaker') {
            // Router's durable outbox publishes FIFO, awaiting each event ACK.
            // A Speaker message start therefore covers earlier receipts in that
            // thread, including cached duplicate successes with no new event.
            if(event?.type==='message')for(const [thread,seq] of Object.entries(event.sequences ?? {})) {
              if(Number.isSafeInteger(seq) && seq>0)speakerSequences.set(thread,Math.max(seq,speakerSequences.get(thread) ?? 0));
            }
            for(const [token,reservation] of admissions)if(reservation.id===event?.id || (!reservation.uncertain && covered(reservation.receipt)))admissions.delete(token);
          }
        }
        if(kind==='call.result')pending.delete(call_id);
      }
      if(name?.startsWith('factory/builder/')) {
        if(kind==='coglet.status') {
          if(['stopped','exited','failed'].includes(health))builders.delete(name);else builders.add(name);
        }
      }
    },
    async apply(value) {
      if(closed)throw Error('Model settings are closed');
      const next=validateSettings(value);
      if(unavailable)throw Error(unavailable);
      if(reloading)throw Error('Model settings are already being applied');
      if(JSON.stringify(next)===JSON.stringify(current))return {...current};
      if([...admissions.values()].some(r=>r.uncertain))throw Error('Chat outcome unknown; wait for its Speaker event or restart the Command Deck to recover model controls. Do not replay chat; Paper can stay running');
      // Reload fences/replaces Speaker's warm Pi. Never deliberately interrupt admitted work.
      if(admissions.size || sidecar.view.status.busy || busyThreads.size || pending.size || builders.size || sidecar.view.tasks.some(t=>['pending','running','working','in_progress'].includes(t.status)))throw Error('Wait for Speaker and Factory work to finish before applying models');
      const runtime=controller();
      if(typeof runtime?.reload!=='function')throw Error('Live model settings require an AIDE Controller with Registry reload support');
      const source=read(), updated=structuredClone(source);
      if(!updated.speaker || !updated.factory?.members?.builder)throw Error('Expected v4 Speaker and Factory registry');
      // A registration-local revision changes Controller reload identity without
      // changing namespace config (which would restart orchestrator and memory).
      updated.speaker.command_deck_models=next;
      updated.factory.members.builder.command_deck_models={factory_model:next.factory_model};
      for(const [record,names] of [[updated.speaker,Object.values(keys)],[updated.factory.members.builder,['AIDE_PI_MODEL']]]) {
        record.environment=[...new Set([...(record.environment ?? []),...names])];
      }
      const temporary=path+'.command-deck.tmp';
      const acceptedSource=structuredClone(source);
      acceptedSource.speaker.command_deck_models=current;
      writeFileSync(recovery,JSON.stringify(acceptedSource,null,2)+'\n',{flag:'wx',mode:0o600});
      try {
        writeFileSync(temporary,JSON.stringify(updated,null,2)+'\n',{flag:'wx',mode:0o600});
        renameSync(temporary,path);
      } catch(error) {try{unlinkSync(temporary);}catch{}unlinkSync(recovery);throw error;}
      // Speaker needs tentative settings to qualify its replacement. Factory
      // builders may still start during that wait: keep their accepted model
      // until commit, so a refused Apply never launches work on a rejected model.
      setEnv({...next,factory_model:current.factory_model});
      // A spawn attempt is synchronous; readiness is a separate Controller event.
      reloading=true;speakerStarted=false;
      pendingSource=source;
      // Other producers (e.g. housekeeping) may call Speaker during startup.
      // Keep these calls admitted but undispatched until commit or rollback.
      const originalCall=runtime.call;
      let release;
      const settled=new Promise(resolve=>{release=resolve;});
      let rollbackFailure;
      if(originalCall)runtime.call=function(name,...args) {
        if(name==='speaker')return settled.then(()=>{
          // Controller.call resolves a Reply even when delivery is unavailable;
          // publication consumers do not install rejection handlers.
          if(closed || rollbackFailure)return {error:{code:-32000,message:'Speaker is unavailable after model settings rollback',data:{code:'unavailable'}}};
          return originalCall.call(this,name,...args);
        });
        return originalCall.call(this,name,...args);
      };
      let timer;
      try {
        const ready=new Promise((resolve,reject)=>{startup={resolve,reject};});
        runtime.reload();
        if(!speakerStarted)throw Error('Controller did not restart Speaker with the selected models');
        timer=setTimeout(()=>startup?.reject(Error('Timed out waiting for replacement Speaker')),8000);
        await ready;
        if(closed)throw Error('Model settings are closed');
        unlinkSync(recovery); // Commit only the qualified selection.
      }
      catch(error) {
        if(closed)throw Error('Model settings are closed');
        // Builders may have been admitted while Speaker readiness was pending.
        // Keep their registration identity: rolling it back would kill that work.
        // The marker is only a reload identity; restored env owns future models.
        source.factory.members.builder=updated.factory.members.builder;
        setEnv(current);clearTimeout(timer);speakerStarted=false;
        try {
          replaceRegistry(path,JSON.stringify(source,null,2)+'\n');
          unlinkSync(recovery);
          const restored=new Promise((resolve,reject)=>{startup={resolve,reject};});
          runtime.reload();
          if(speakerStarted) {
            timer=setTimeout(()=>startup?.reject(Error('Timed out waiting for restored Speaker')),8000);
            await restored;
          } else rollbackFailure=Error('Restored Speaker is unavailable');
        } catch(failure) {rollbackFailure=failure;}
        throw error;
      } finally {
        clearTimeout(timer);startup=undefined;reloading=false;pendingSource=undefined;
        // Failed restoration leaves the qualified runtime unknown. Keep the
        // delivery fence for future calls too, not only calls already waiting.
        if(rollbackFailure && !closed) {
          unavailable='Speaker unavailable after settings rollback; restart the Command Deck to recover';
          sidecar.emit('state.update',{status:{...sidecar.view.status,settings_error:unavailable}});
        } else if(originalCall && !closed)runtime.call=originalCall;
        release();
      }
      setEnv(next);current=next;publish();return {...current};
    },
    close() {
      if(closed)return;closed=true;
      startup?.reject(Error('Model settings are closed'));
      try {
        if(pendingSource) {
          replaceRegistry(path,JSON.stringify(pendingSource,null,2)+'\n');
          try{unlinkSync(recovery);}catch(error){if(error.code!=='ENOENT')throw error;}
        }
      } finally {
        for(const [key,value] of Object.entries(before)) {if(value===undefined)delete process.env[key];else process.env[key]=value;}
      }
    }
  };
}
