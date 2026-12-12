// Server-only Realtime minting and bounded, at-most-once transcript ingress.
import {randomUUID} from 'node:crypto';
import {sessionConfig} from '../voice-companion/provider.mjs';
import {unsupportedChatControl} from './native-chat-text.mjs';

export class StaleVoiceCapture extends Error {}
const ended = {code:'voice_session_ended',error:'Duplex session ended. Select Duplex again to rearm.'};

export function deckSessionConfig() {
  const config=sessionConfig();
  // The deck's existing AIDE chat remains the only reasoning/action authority.
  config.instructions='Read supplied helper replies verbatim. Never invent Minecraft actions or completion. Barge-in interrupts speech only.';
  config.tools=[];config.tool_choice='none';
  config.audio.input.turn_detection.create_response=false;
  return config;
}
export function realtimeRoutes({sidecar,chat,captureVoiceChat,realtime,now=Date.now,sessionMs=900_000,timeoutMs=15000}) {
  const sessions=new Map();let minting=false;
  return async(req,res,json)=>{
    if(req.method!=='POST')throw Error('Method not allowed');
    if((req.headers['content-type']??'').split(';')[0]!=='application/json')throw Error('Expected application/json');
    const abort=new AbortController(),signal=AbortSignal.any([abort.signal,AbortSignal.timeout(timeoutMs)]);
    const disconnected=()=>abort.abort();res.once('close',disconnected);
    const timer=setTimeout(()=>req.destroy(),5000);
    try {
      if(Number(req.headers['content-length'])>8192)throw Error('Request too large');
      let bytes=0;const chunks=[];
      for await(const chunk of req){bytes+=chunk.length;if(bytes>8192)throw Error('Request too large');chunks.push(chunk);}
      clearTimeout(timer);signal.throwIfAborted();
      const p=JSON.parse(Buffer.concat(chunks));
      if(!p || typeof p!=='object' || Array.isArray(p))throw Error('Expected object');
      for(const [id,s] of sessions)if(now()>=s.expiresAt || s.thread!==sidecar.thread)sessions.delete(id);
      if(req.url==='/api/voice/session') {
        if(p.consent!==true)throw Error('Explicit microphone consent required');
        if(!sidecar.thread)throw Error('CraftMax conversation not ready');
        if(!realtime){json(503,{error:'Realtime not configured on this server'});return;}
        if(minting || sessions.size>=8){json(429,{error:'Voice session capacity'});return;}
        minting=true;const thread=sidecar.thread;
        try {
          const admit=captureVoiceChat?.() ?? chat;
          let credential;
          try {credential=await realtime.mint();}catch{throw Error('Realtime session unavailable; check server configuration');}
          signal.throwIfAborted();
          if(thread!==sidecar.thread)throw Error('Conversation changed');
          if(typeof credential?.value!=='string' || !credential.value || !Number.isFinite(credential.expires_at) ||
              credential.expires_at*1000<=now() || credential.expires_at*1000>now()+65_000)throw Error('Invalid ephemeral session');
          const id=randomUUID(),expiresAt=now()+sessionMs;
          sessions.set(id,{thread,expiresAt,turns:new Set(),admit});
          // Deliberate allowlist: provider responses and permanent keys never leave here.
          json(200,{realtime:{value:credential.value,expires_at:credential.expires_at},id,expiresAt});
        } finally {minting=false;}
        return;
      }
      const s=sessions.get(p.session);
      if(!s){json(400,ended);return;}
      if(req.url==='/api/voice/end'){sessions.delete(p.session);json(200,{closed:true});return;}
      if(typeof p.id!=='string' || !p.id || p.id.length>128 || typeof p.text!=='string' || !p.text.trim() || p.text.length>4096 || unsupportedChatControl.test(p.text))throw Error('Invalid voice turn');
      if(s.turns.has(p.id))throw Error('Voice turn already consumed; do not replay');
      if(s.turns.size>=256)throw Error('Voice turn capacity; select Duplex again');
      // Burn before async admission, including uncertain failure. Never retry chat.
      s.turns.add(p.id);signal.throwIfAborted();
      try {
        json(200,await s.admit(p.text.trim(),{source:'voice'}));
      } catch(error) {
        if(!(error instanceof StaleVoiceCapture))throw error;
        sessions.delete(p.session);
        json(409,{...ended,error:'Helper selection or custody changed. Transcript discarded. Select Duplex again to rearm.'});
      }
    } finally {clearTimeout(timer);res.off('close',disconnected);}
  };
}
