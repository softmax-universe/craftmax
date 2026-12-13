// Optional browser audio ingress. No action/reply path: Paper alone emits mc.heard.
import {createServer} from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdir, open, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {WebSocketServer, WebSocket} from 'ws';

import {MAX_STT_BYTES,STT_DEADLINE_MS} from './limits.mjs';
import {properNamePrompt,isASRPromptEcho} from './transcript-guard.mjs';

const TTL = 300_000;
const secret = () => randomBytes(32).toString('hex');
const send = (ws, value) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(value)); };
const equal = (a,b) => typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function allowedOrigin(origin, origins) {
  return typeof origin === 'string' && origin !== 'null' && origins.has(origin);
}

/** Private, serialized fsync + atomic rename + directory fsync. Recovery is
 * deliberately fail-closed: old grants are never reactivated on process restart. */
export function durableStore(directory) {
  let tail = Promise.resolve();
  const records = new Map();
  return record => {
    const write = tail.then(async () => {
      await mkdir(directory, {recursive:true,mode:0o700});
      // A bounded snapshot, not one permanent file per short-lived pairing.
      // Old snapshots are intentionally never loaded after restart.
      for(const [id,r] of records)if(Date.now()>=r.expiresAt)records.delete(id);
      if(!records.has(record.id) && records.size>=1000)throw Error('persistence capacity');
      records.set(record.id,record);
      const path=join(directory,'pairings.json'), temp=`${path}.tmp`;
      const f=await open(temp,'w',0o600);
      try { await f.writeFile(JSON.stringify([...records.values()])); await f.sync(); } finally { await f.close(); }
      await rename(temp,path);
      const d=await open(directory,'r'); try { await d.sync(); } finally { await d.close(); }
    });
    tail=write.catch(()=>{}); return write;
  };
}

export class Pairings {
  constructor({persist,now=Date.now,maxSessions=1000}) {
    if(typeof persist!=='function')throw Error('durable persistence required');
    this.persist=persist;this.now=now;this.maxSessions=maxSessions;
    this.sessions=new Map();this.codes=new Map();
  }
  create() {
    for(const s of this.sessions.values())if(this.now()>=s.expiresAt)this.remove(s);
    if(this.sessions.size>=this.maxSessions)throw Error('session capacity');
    let code;
    do { const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const raw=[...randomBytes(8)].map(b=>alphabet[b%alphabet.length]).join('');code=`${raw.slice(0,4)}-${raw.slice(4)}`; } while(this.codes.has(code));
    const s={id:secret(),token:secret(),code,expiresAt:this.now()+TTL,state:'waiting',epoch:0};
    this.sessions.set(s.token,s);this.codes.set(code,s);return s;
  }
  remove(s) {
    this.codes.delete(s.code);this.sessions.delete(s.token);s.state='revoked';s.epoch++;
    send(s.ws,{type:'unpaired'});s.ws?.close();
  }
  async pair(code, binding, peer) {
    const s=this.codes.get(code);
    if(!s || this.now()>=s.expiresAt || s.state!=='waiting')throw Error('invalid code');
    // Consume synchronously BEFORE awaiting persistence; even failed writes burn it.
    this.codes.delete(code);s.state='persisting';s.binding=binding;s.peer=peer;
    const epoch=s.epoch;
    try {
      await this.persist({id:s.id,state:'paired',expiresAt:s.expiresAt,body:binding.body,grant:binding.grant});
      if(s.epoch!==epoch || peer.readyState!==WebSocket.OPEN || this.now()>=s.expiresAt)throw Error('pair revoked');
      s.state='committed';return s;
    } catch(e) { this.remove(s);throw e; }
  }
  byGrant(grant,peer) { return [...this.sessions.values()].find(s=>s.binding?.grant===grant && s.peer===peer); }
  ready(grant,peer) {
    const s=this.byGrant(grant,peer);
    if(!s || s.state!=='committed' || this.now()>=s.expiresAt)return;
    s.state='paired';send(s.ws,{type:'paired',expiresAt:s.expiresAt});
  }
  revoke(grant,peer) { const s=this.byGrant(grant,peer);if(s)this.remove(s); }
}

export async function createVoiceSidecar({origins,adapterToken,persist,transcribe,now=Date.now}) {
  const allow=new Set(origins);
  if(!allow.size || [...allow].some(o=>{try{return new URL(o).origin!==o || o==='null' || !['https:','http:'].includes(new URL(o).protocol);}catch{return true;}}))throw Error('exact origins required');
  if(typeof adapterToken!=='string' || adapterToken.length<32 || typeof transcribe!=='function')throw Error('server configuration required');
  const pairs=new Pairings({persist,now});
  const page=await readFile(new URL('./index.html',import.meta.url));
  const peers=new Set();let adapter=null;
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.url==='/session' || req.method==='OPTIONS') {
      if(!allowedOrigin(req.headers.origin,allow)){res.writeHead(403).end();return;}
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST');res.writeHead(204).end();return;}
      if(req.method!=='POST'){res.writeHead(405).end();return;}
      if(req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0){res.writeHead(413).end();return;}
      try { const s=pairs.create();res.writeHead(201,{'Content-Type':'application/json'}).end(JSON.stringify({token:s.token,code:s.code,expiresAt:s.expiresAt})); }
      catch {res.writeHead(429).end();}return;
    }
    if(req.method==='GET' && req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(page);return;}
    if(req.method==='GET' && req.url==='/client.js'){
      readFile(new URL('./client.js',import.meta.url)).then(b=>res.writeHead(200,{'Content-Type':'text/javascript'}).end(b)).catch(()=>res.writeHead(500).end());return;
    }
    res.writeHead(404).end();
  });
  server.requestTimeout=5000;server.headersTimeout=5000;server.maxConnections=128;
  const wss=new WebSocketServer({noServer:true,maxPayload:MAX_STT_BYTES,perMessageDeflate:false});
  server.on('upgrade',(req,socket,head)=>{
    const internal=req.url==='/adapter';
    const authorized=internal ? !req.headers.origin && equal(req.headers.authorization,`Bearer ${adapterToken}`) && !adapter
      : req.url==='/audio' && allowedOrigin(req.headers.origin,allow);
    if(!authorized){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return;}
    if(peers.size>=128){socket.destroy();return;}
    wss.handleUpgrade(req,socket,head,ws=>{
      peers.add(ws);ws.on('error',()=>{});
      if(internal) {
        adapter=ws;send(ws,{type:'hello'});
        ws.on('message',(data,binary)=>{
          if(binary || data.length>4096){ws.close();return;}
          let m;try{m=JSON.parse(data);}catch{ws.close();return;}
          if(m.type==='pair') {
            if(!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(m.code) || !/^[0-9a-f-]{36}$/.test(m.grant) || !/^h_[0-9a-f-]{36}$/.test(m.body))return;
            pairs.pair(m.code,{body:m.body,grant:m.grant},ws).then(()=>send(ws,{type:'committed',grant:m.grant}))
              .catch(()=>send(ws,{type:'denied',grant:m.grant}));
          } else if(m.type==='ready')pairs.ready(m.grant,ws);
          else if(m.type==='revoke')pairs.revoke(m.grant,ws);
        });
      } else {
        let session=null,busy=false,count=0,last=0;
        const authTimer=setTimeout(()=>ws.close(),5000);authTimer.unref();
        ws.on('message',async(data,binary)=>{
          try {
            if(!session) {
              if(binary || data.length>256)throw Error('auth');
              const m=JSON.parse(data);session=pairs.sessions.get(m.token);
              if(m.type!=='session' || !session || session.ws || now()>=session.expiresAt)throw Error('auth');
              session.ws=ws;clearTimeout(authTimer);
              send(ws,{type:session.state==='paired'?'paired':'waiting',expiresAt:session.expiresAt});return;
            }
            if(!binary) {
              if(data.length>100 || JSON.parse(data).type!=='unpair')throw Error('message');
              send(session.peer,{type:'unpair',grant:session.binding?.grant});pairs.remove(session);return;
            }
            if(busy || session.state!=='paired' || now()>=session.expiresAt || now()-last<1000 || ++count>120)throw Error('turn denied');
            busy=true;last=now();const epoch=session.epoch,peer=session.peer;
            // Recheck after asynchronous recognition. Paper rechecks again at actual mc.heard emission.
            const text=await transcribe(Buffer.from(data),{signal:AbortSignal.timeout(STT_DEADLINE_MS)});
            if(session.epoch!==epoch || session.state!=='paired' || now()>=session.expiresAt || adapter!==peer || ws.readyState!==WebSocket.OPEN)return;
            if(typeof text!=='string' || !text.trim() || text.length>256 || isASRPromptEcho(text))return;
            send(peer,{type:'turn',grant:session.binding.grant,text});
            // This is a transcript, not a helper reply or an action confirmation.
            send(ws,{type:'transcript',text});
          } catch {ws.close();} finally {busy=false;}
        });
        ws.on('close',()=>{clearTimeout(authTimer);if(session){send(session.peer,{type:'unpair',grant:session.binding?.grant});pairs.remove(session);}});
      }
      ws.on('close',()=>{
        peers.delete(ws);
        if(adapter===ws){adapter=null;for(const s of pairs.sessions.values())if(s.peer===ws)pairs.remove(s);}
      });
    });
  });
  const sweep=setInterval(()=>{for(const s of pairs.sessions.values())if(now()>=s.expiresAt){send(s.peer,{type:'unpair',grant:s.binding?.grant});pairs.remove(s);}},1000);sweep.unref();
  return {server,pairs,async close(){clearInterval(sweep);for(const ws of peers)ws.terminate();wss.close();await new Promise(r=>server.close(r));}};
}

/** OpenAI-compatible STT stays server-side; endpoint/model are host configuration. */
// Linear RMS (0..1) of 16-bit PCM WAV audio; undefined when the container is not parseable.
// Near-silent captures (for example a Bluetooth HFP route switch) make cloud STT hallucinate text.
export function wavRms(audio) {
  if(!Buffer.isBuffer(audio) || audio.length<44 || audio.toString('ascii',0,4)!=='RIFF' || audio.toString('ascii',8,12)!=='WAVE')return undefined;
  let offset=12,bits;
  while(offset+8<=audio.length) {
    const id=audio.toString('ascii',offset,offset+4),size=audio.readUInt32LE(offset+4),body=offset+8;
    if(id==='fmt ' && size>=16)bits=audio.readUInt16LE(body+14);
    if(id==='data') {
      if(bits!==16)return undefined;
      const end=Math.min(audio.length,body+size),count=Math.floor((end-body)/2);
      if(!count)return 0;
      let sum=0;for(let i=0;i<count;i++){const v=audio.readInt16LE(body+i*2)/32768;sum+=v*v;}
      return Math.sqrt(sum/count);
    }
    offset=body+size+(size&1);
  }
  return undefined;
}
// Proper names only: ASR treats this as transcript tokens, not instructions.
export const STT_PROMPT='Pip, Dot.';
export function providerSTT({key,endpoint='https://api.openai.com/v1/audio/transcriptions',model='gpt-4o-mini-transcribe',language='en',prompt=STT_PROMPT,silenceRms=0.003,transport=fetch}) {
  if(!key || new URL(endpoint).protocol!=='https:')throw Error('HTTPS STT and server key required');
  return async(audio,{signal,contentType='audio/webm',prompt:turnPrompt,asrPrompt}={})=>{
    if (!['audio/webm','audio/wav'].includes(contentType)) throw Error('Unsupported STT audio');
    if(contentType==='audio/wav' && silenceRms>0 && (wavRms(audio)??Infinity)<silenceRms)return ''; // silent capture: skip the provider
    const form=new FormData();form.set('model',model);if(language)form.set('language',language);const biased=typeof asrPrompt==='string' && Buffer.byteLength(asrPrompt)<=64?asrPrompt:properNamePrompt(typeof turnPrompt==='string'?turnPrompt:prompt);if(biased)form.set('prompt',biased);form.set('file',new Blob([audio],{type:contentType}),contentType==='audio/wav'?'turn.wav':'turn.webm');
    const r=await transport(endpoint,{method:'POST',headers:{Authorization:`Bearer ${key}`},body:form,signal,redirect:'error'});
    if(!r.ok){await r.body?.cancel();throw Error('STT failed');}
    const reader=r.body.getReader();let bytes=0,parts=[];
    try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>8192)throw Error('STT response limit');parts.push(value);}}
    finally{await reader.cancel().catch(()=>{});}
    const text=JSON.parse(Buffer.concat(parts)).text;
    return isASRPromptEcho(text,biased)?'':text;
  };
}
