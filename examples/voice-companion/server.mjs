import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {routeTurn,VILLAGERS} from './routing.mjs';
import {VOICES,volume} from './spatial.mjs';
const secret=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const assets=new Map([['/','index.html'],...['client','routing','spatial','duplex','turns'].map(n=>[`/${n}.mjs`,`${n}.mjs`])]);
async function json(req) {
  if(req.headers['content-type']!=='application/json')throw Error('JSON required');
  let size=0,parts=[];
  for await(const part of req){size+=part.length;if(size>4096)throw Error('request limit');parts.push(part);}
  const value=JSON.parse(Buffer.concat(parts));if(!value||typeof value!=='object'||Array.isArray(value))throw Error('object required');return value;
}
/** Only local launcher capabilities can implement host. No browser-provided locations/grants. */
export async function createCompanion({host,provider,now=Date.now}) {
  for(const key of ['snapshot','dispatch','subscribe'])if(typeof host?.[key]!=='function')throw Error('trusted host required');
  if(typeof provider?.mint!=='function'||typeof provider?.speech!=='function')throw Error('provider required');
  const bootstrap=secret();let session=null,origin=null,live=true;const speech=new Map();let sequence=0;
  const current=()=>{
    const s=host.snapshot();
    if(!live||s?.player?.data_class!=='adult'||s.player.online!==true)throw Error('adult player unavailable');
    return s;
  };
  const detach=host.subscribe(event=>{
    try {
      const s=current();
      if(!session||now()>=session.expiresAt||event.op!=='villager.said'||!VILLAGERS.includes(event.name)||
          !['passed','rewritten'].includes(event.moderation)||typeof event.text!=='string'||!event.text.length||event.text.length>1000||
          !volume(s.player.location,{world:event.world,pos:event.position}))return;
      // Source is confirmed ambient Surface output, NEVER raw browser text/private say.
      if(sequence>=10000)return;
      const id=String(++sequence),item={id,name:event.name,text:event.text,location:{world:event.world,pos:structuredClone(event.position)},expiresAt:now()+8000};
      for(const [id,item] of speech)if(item.expiresAt<=now())speech.delete(id);
      if(speech.size>=32)return;
      speech.set(id,item);
    }catch{/* No authority means no audio. */}
  });
  const send=(res,status,value)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; connect-src 'self' https://api.openai.com; media-src 'self' blob:; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    try {
      // Exact Host + Origin fences prevent DNS rebinding and cross-origin credential spending.
      if(!origin||req.headers.host!==new URL(origin).host)return send(res,403,{error:'origin refused'});
      if(req.method==='GET'&&assets.has(req.url)) {
        const data=await readFile(new URL(assets.get(req.url),import.meta.url));
        res.writeHead(200,{'Content-Type':req.url==='/'?'text/html; charset=utf-8':'text/javascript'}).end(data);return;
      }
      if(req.method!=='POST'||req.headers.origin!==origin)return send(res,403,{error:'origin refused'});
      if(req.url==='/session') {
        if(!equal(req.headers.authorization,`Bearer ${bootstrap}`))return send(res,401,{error:'authentication required'});
        const body=await json(req);if(body.consent!==true||Object.keys(body).length!==1)throw Error('explicit audio consent required');
        const s=current();
        // One browser session per owned run, no parallel mint race or refresh abuse.
        if(session)return send(res,409,{error:'session already created; restart companion to pair again'});
        session={token:secret(),player:s.player.id,expiresAt:now()+10*60_000,turns:new Map(),count:0,minting:true};
        try {
          const credential=await provider.mint();current();
          if(!live||host.snapshot()?.player?.id!==session.player)throw Error('player replaced');
          session.minting=false;
          send(res,201,{token:session.token,expiresAt:session.expiresAt,realtime:credential});
        }catch {session=null;throw Error('session mint failed');}return;
      }
      if(!session||session.minting||now()>=session.expiresAt||!equal(req.headers.authorization,`Bearer ${session.token}`))
        return send(res,401,{error:'session expired or unauthorized'});
      const s=current();if(s.player.id!==session.player)throw Error('player changed');
      const body=await json(req);
      if(req.url==='/state') {
        for(const [id,item] of speech)if(item.expiresAt<=now())speech.delete(id);
        const events=[...speech.values()].filter(e=>Number(e.id)>Number(body.cursor??0)).map(({text,...item})=>item);
        return send(res,200,{listener:s.player.location,events,cursor:sequence});
      }
      if(req.url==='/turn') {
        if(typeof body.id!=='string'||!/^[-A-Za-z0-9_]{1,128}$/.test(body.id)||
            Object.keys(body).some(k=>!['id','text','address','command'].includes(k)))throw Error('invalid turn');
        if(session.turns.has(body.id))return send(res,200,await session.turns.get(body.id));
        if(session.turns.size>=256||++session.count>120)return send(res,429,{error:'voice turn limit'});
        const route=routeTurn(body,s);
        // Store the promise BEFORE entering host dispatch. Barge-in has no route here.
        const pending=Promise.resolve().then(()=>{current();return host.dispatch(route);})
          .then(result=>({result}),()=>({error:'work refused or outcome unknown; do not retry'}));
        session.turns.set(body.id,pending);
        return send(res,200,await pending);
      }
      if(req.url==='/speech') {
        const item=speech.get(body.id);
        if(!item||item.expiresAt<=now()||!volume(s.player.location,item.location)||item.consumed)throw Error('speech expired');
        item.consumed=true; // Possibly spent synthesis is never retried.
        const audio=await provider.speech(item.text,VOICES[item.name]);
        const latest=current();
        if(now()>=session.expiresAt||item.expiresAt<=now()||!volume(latest.player.location,item.location))throw Error('speech retired');
        res.writeHead(200,{'Content-Type':'audio/wav'}).end(audio);return;
      }
      send(res,404,{error:'not found'});
    }catch {if(!res.headersSent)send(res,400,{error:'request unavailable'});else res.end();}
  });
  server.requestTimeout=5000;server.headersTimeout=5000;server.maxConnections=16;
  return {server,async listen(port=0){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});origin=`http://127.0.0.1:${server.address().port}`;return `${origin}/#${bootstrap}`;},
    async close(){live=false;session=null;speech.clear();detach();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}};
}
