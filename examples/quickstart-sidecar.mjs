#!/usr/bin/env node
// Explicitly opt-in, disposable reference host; never a production mind service.
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {AgentSession} from '../driver/src/agent-session.mjs';
import {accountCall} from '../minds/model-port/usage.js';

export const FALLBACK = 'I can help with Minecraft jobs inside your claim.';
const block = 'minecraft:oak_planks';
const same = (a,b) => a.x===b.x && a.y===b.y && a.z===b.z;

const refusal=(message,reason)=>Object.assign(Error(message),{reason});
// Deliberate endings: Stop, switch-off, departure or helper loss. The owner hears nothing.
const silentCodes=['no_owner_online','owner_away','unknown_body','killed','switched_off'];
function failureReason(op,status,code) {
  if(status==='cancelled' || silentCodes.includes(code))return null;
  if(['no_item','missing_materials'].includes(code))return 'material';
  if(op==='mc.take' && ['not_a_container','not_in_claim','out_of_reach'].includes(code))return 'source';
  return 'other';
}

// Bottom-up supported shell, hollow interior and a two-high doorway: 54 planks.
export function cozyHouse(origin) {
  const cells=[];
  for(let y=0;y<4;y++) for(let x=0;x<4;x++) for(let z=0;z<4;z++) {
    if(y>0 && y<3 && x>0 && x<3 && z>0 && z<3)continue;
    if(y>0 && y<3 && x===1 && z===0)continue;
    cells.push({x:origin.x+x,y:origin.y+y,z:origin.z+z});
  }
  return cells;
}

export function createChat(env=process.env, {fetchImpl=globalThis.fetch, usageLogger}={}) {
  const key=env.OPENAI_API_KEY?.trim();
  if(!key)return async()=>FALLBACK;
  const url=new URL(`${(env.OPENAI_BASE_URL||'https://api.openai.com/v1').replace(/\/$/,'')}/chat/completions`);
  if(!['https:','http:'].includes(url.protocol) || url.username || url.password)throw Error('invalid model endpoint');
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.protocol==='http:' && !loopback && !(url.hostname==='host.docker.internal' && key==='ollama'))
    throw Error('remote model endpoints require HTTPS; local Docker Ollama requires placeholder key ollama');
  const model=env.LLM_MODEL||'gpt-4o-mini';
  return async (text,{signal,timeoutMs=5000}={}) => {
    if(signal?.aborted)return FALLBACK;
    return accountCall({component:'quickstart-sidecar',provider:env.LLM_PROVIDER ?? (url.hostname==='api.openai.com'?'openai':'openai-compatible'),
      model,billing_mode:env.LLM_BILLING_MODE ?? 'api'}, async report => {
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,timeoutMs);
    try {
      signal?.throwIfAborted();
      const r=await fetchImpl(url,{method:'POST',redirect:'error',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
        body:JSON.stringify({model,max_tokens:80,messages:[
          {role:'system',content:`You are a Minecraft helper. Answer briefly about Minecraft only. Never claim to have performed actions. The demo's strict text gate may replace your answer with: ${FALLBACK}`},
          {role:'user',content:String(text).slice(0,512)}]})});
      if(!r.ok){await r.body?.cancel();throw Error('model HTTP failure');}
      // Bound bodies even when a provider ignores max_tokens or streams forever.
      const reader=r.body.getReader();let bytes=0,parts=[];
      try {
        while(true){const {done,value}=await reader.read();if(done)break;
          bytes+=value.length;if(bytes>16384)throw Error('model response too large');parts.push(value);}
      } finally {await reader.cancel().catch(()=>{});}
      const responseBody=JSON.parse(Buffer.concat(parts));
      report({usage:responseBody.usage,model:responseBody.model ?? model});
      const answer=responseBody.choices?.[0]?.message?.content;
      if(typeof answer!=='string' || answer.length>160)throw Error('invalid model answer');
      return answer;
    }
    finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    }, {logger:usageLogger}).catch(()=>FALLBACK);
  };
}

export function command(text,name) {
  const plain=name.replace(/^\[AI\]\s*/,'');
  const prefix=text.slice(0,plain.length);
  if(prefix.toLowerCase()===plain.toLowerCase() && /^[\s,:]/.test(text.slice(plain.length)))
    text=text.slice(plain.length).replace(/^[\s,:]+/,'');
  // Players shout commands ("stop!"); only the command match loses the punctuation.
  return text.trim().replace(/[\s.!?]+$/,'').toLowerCase();
}

// The ordinary AgentSession constructs the real Connector and private
// TextAuthority. Local admission can only restrict it; no raw transport bypass.
export class QuickstartSession extends AgentSession {
  constructor({chat=createChat(),log=console.log}={}) {
    super();this.chat=chat;this.log=log;this.bodies=new Map();this.records=new WeakMap();
    this.pending=new Set();this.lastSeq=null;
  }
  revoke(b) {
    b.epoch++;b.job?.abort();b.talk?.abort();b.talk=null;b.menu=null;
  }
  ingest(m) {
    super.ingest(m);
    if(this.records.has(m))return;
    const {method,params:p}=m;
    if(this.lastSeq!==null && p.seq!==this.lastSeq+1) {
      this.fault=Error('adapter event gap');this.close();return;
    }
    this.lastSeq=p.seq;
    let b=this.bodies.get(p.body);
    const owner=method==='body.appeared'?p.data.owner:
      method==='mc.state' && b?{player:b.owner.player,online:p.data.owner.online}:
      (['mc.heard','mc.clicked','menu.chosen'].includes(method) && b?.owner.player===p.data.player) || method==='villager.clicked'?
        {player:p.data.player,data_class:p.data.data_class}:null;
    const stops=[];
    if(owner)for(const [id,other] of this.bodies) {
      if(other.owner.player!==owner.player || (method==='body.appeared' && id===p.body))continue;
      if((owner.online!==undefined && owner.online!==other.owner.online) ||
        (owner.data_class!==undefined && owner.data_class!==other.owner.data_class)) {
        const active=other.job;this.revoke(other);
        if(owner.online!==undefined)other.owner.online=owner.online;
        if(owner.data_class!==undefined)other.owner.data_class=owner.data_class;
        if(active && other.kind!=='villager')stops.push([id,{b:other,epoch:other.epoch}]);
      }
    }
    if(method==='body.appeared') {
      if(b)this.revoke(b);
      b={...structuredClone(p.data),epoch:0,job:null,talk:null,menu:null};this.bodies.set(p.body,b);
    } else if(method==='body.gone') {
      if(b)this.revoke(b);this.bodies.delete(p.body);
    } else if(method==='villager.clicked') {
      if(b)this.revoke(b);
      b={kind:'villager',owner:{player:p.data.player,online:true,data_class:p.data.data_class},epoch:0,
        capabilities:{ops:['villager.say']},job:null,talk:null,menu:null};
      this.bodies.set(p.body,b);
    } else if(method==='mc.state' && b) {
      if(b.owner.online!==p.data.owner.online)this.revoke(b);
      b.owner.online=p.data.owner.online;
    } else if(method==='mc.heard' && b && p.data.player===b.owner.player) {
      if(b.owner.data_class!==p.data.data_class)this.revoke(b);
      b.owner.data_class=p.data.data_class;
      const c=command(p.data.text,b.name);
      // Revoke synchronously before resolving next(), including inbox read-ahead.
      if(['stop','follow','build','build drops','menu'].includes(c))this.revoke(b);
    } else if(method==='mc.clicked' && b && p.data.player===b.owner.player) {
      this.revoke(b);
    }
    this.records.set(m,{b,epoch:b?.epoch});
    // Queue only after recording this observation: final admission catches up
    // inbox events and must not recursively ingest the same unrecorded frame.
    for(const [id,record] of stops) {
      const task=Promise.resolve().then(()=>this.send('mc.stop',id,{},record,{safetyStop:true})).catch(()=>{
        if(!this.closed && this.bodies.get(id)===record.b) {
          this.fault=Error('custody Stop failed');this.close(); // Disconnect cancels Paper work.
        }
      });
      this.pending.add(task);task.finally(()=>this.pending.delete(task));
    }
  }
  current(body,record,safetyStop=false) {
    // Catch queued Stop/departure/replacement observations at the final send.
    for(const m of this.connector.inbox)if(m.method)this.ingest(m);
    return !this.closed && this.bodies.get(body)===record.b &&
      (safetyStop || (record.b?.epoch===record.epoch && record.b.owner.online));
  }
  async send(op,body,args,record,{signal,deadline_s=10,until=Infinity,safetyStop=false}={}) {
    safetyStop=safetyStop && op==='mc.stop';
    const admit=()=> (safetyStop || !signal?.aborted) && performance.now()<until && this.current(body,record,safetyStop);
    if(!admit())throw Error('quickstart superseded');
    if(!record.b.capabilities.ops.includes(op))throw Error(`unsupported ${op}`);
    try {
      const r=await this.connector.act(op,body,args,{id:`quickstart-${randomUUID()}`,deadline_s,admit});
      this.connector.ops.delete(r.id);
      if(r.error || r.result?.status!=='done')throw refusal(`quickstart action refused: ${r.result?.code??'protocol'}`,
        failureReason(op,r.result?.status,r.result?.code));
      return r.result;
    } catch(error) {
      // A local AbortController does not cancel an accepted server action.
      // Unconfirmed Stop must disconnect, never leave a live follow behind.
      if(op==='mc.stop' && !this.closed && this.bodies.get(body)===record.b &&
        (safetyStop || (record.b.epoch===record.epoch && !signal?.aborted))) {
        this.fault=Error('Stop unconfirmed');this.close();
      }
      throw error;
    }
  }
  // One fixed line per failed owner command. Nothing is retried, and neither
  // error nor world text is ever part of the reply.
  async tellFailure(body,record,error,signal) {
    const reason=error.reason===undefined?'other':error.reason;
    const admit=()=>!signal?.aborted && this.current(body,record);
    if(!reason || !admit() || !record.b.capabilities.ops.includes('mc.reply'))return;
    try {await this.sayCommandFailed(body,reason,admit);}
    catch {this.log('Quickstart could not show the failure reply.');}
  }
  observe(m) {
    super.observe(m);
    const record=this.records.get(m);
    const task=this.handle(m,record).catch(()=>{this.log('Quickstart request ended; check materials, claim and adapter audit.');});
    this.pending.add(task);task.finally(()=>this.pending.delete(task));
  }
  async handle(m,record) {
    const {method,params:{body,data,at}}=m,b=record?.b;
    const explicitStop=method==='mc.heard' && b && data.player===b.owner.player && command(data.text,b.name)==='stop';
    if(!b || !this.current(body,record,explicitStop))return;
    const send=(op,args,opts)=>this.send(op,body,args,record,opts);
    if(method==='body.appeared') {
      if(b.kind!=='villager')await send('mc.reply',{text:FALLBACK});
      return;
    }
    if(method==='villager.clicked') {
      b.talk?.abort();const talk=b.talk=new AbortController();
      const until=performance.now()+Math.max(0,1800-Math.max(0,Date.now()-at));
      if(Date.now()-at < -1000 || performance.now()>=until)return;
      // No model latency in the click path: immediate reviewed welcome, bounded
      // final paced admission well inside Paper's three-second click window.
      await send('villager.say',{villager:body,player:data.player,click:data.click,text:'Welcome to the village.'},
        {signal:talk.signal,deadline_s:1,until});
      return;
    }
    if(method==='mc.clicked' && data.player===b.owner.player)return this.runCommand('menu',body,data,record);
    if(!['mc.heard','menu.chosen'].includes(method) || data.player!==b.owner.player)return;
    const c=method==='menu.chosen'?data.job:command(data.text,b.name);
    if(method==='menu.chosen') {
      const menu=b.menu;
      if(!menu || !['follow','build','wait'].includes(c))return;
      if(!menu.ready){menu.choice??={data,record};return;}
      return this.chooseMenu(body,data,record,menu);
    }
    if(c==='status') {
      if(b.statusPending)return;
      b.statusPending=true;
      try {
        const result=await send('mc.query',{what:'inventory'});
        this.log(JSON.stringify({status:b.job?'working':'ready',inventory:result.evidence.inventory}));
        await send('mc.reply',{text:FALLBACK});
      }
      catch(error) {await this.tellFailure(body,record,error);throw error;}
      finally {b.statusPending=false;}return;
    }
    if(['stop','follow','build','build drops','menu'].includes(c))return this.runCommand(c,body,data,record);
    if(b.talk)return; // One bounded model request per helper, independent of physical work.
    const talk=b.talk=new AbortController();
    try {
      const text=await this.chat(data.text,{signal:talk.signal,timeoutMs:5000});
      await send('mc.reply',{text},{signal:talk.signal});
    } finally {if(b.talk===talk)b.talk=null;}
  }
  chooseMenu(body,data,record,menu) {
    const b=record.b;
    if(b.menu!==menu || !this.current(body,record))return;
    this.revoke(b);
    return this.runCommand(data.job==='wait'?'stop':data.job,body,data,{b,epoch:b.epoch});
  }
  async runCommand(c,body,data,record) {
    const b=record.b,job=b.job=new AbortController();
    const send=(op,args,opts={})=>this.send(op,body,args,record,{signal:job.signal,...opts});
    try {
      // Every job replacement/menu is a confirmed stop barrier. Menus never
      // coexist with physical continuations: baseline Paper emits no Stop event.
      // Explicit Stop survives class/presence epochs, but never body replacement
      // or session close. Ordinary job barriers remain revocable.
      await send('mc.stop',{}, {safetyStop:c==='stop'});
      if(c==='stop')return;
      if(c==='menu') {
        const menu=b.menu={ready:false,choice:null};
        try {
          await send('menu.open',{title:'Helper jobs',items:[
            {slot:0,icon:'minecraft:feather',label:'Choose follow',job:'follow',params:{}},
            {slot:1,icon:block,label:'Choose build',job:'build',params:{}},
            {slot:2,icon:'minecraft:barrier',label:'Choose wait',job:'wait',params:{}}]});
          if(!this.current(body,record) || b.menu!==menu)return;
          menu.ready=true;
          if(menu.choice)await this.chooseMenu(body,menu.choice.data,menu.choice.record,menu);
        } catch(error) {if(b.menu===menu)b.menu=null;throw error;}
      } else if(c==='follow')await send('mc.follow',{player:b.owner.player,dist:2,seconds:30},{deadline_s:30});
      else if(c==='build' || c==='build drops')await this.build(body,data,record,send,c==='build drops');
    } catch(error) {await this.tellFailure(body,record,error,job.signal);throw error;}
    finally {if(b.job===job)b.job=null;}
  }
  async build(body,data,record,send,allowPickup=false) {
    if(record.b.kind!=='allay')throw Error('demo house requires a flying Allay');
    const origin={x:data.owner_pos.x+3,y:data.owner_pos.y,z:data.owner_pos.z};
    const cells=cozyHouse(origin);
    const inventory=async()=>(await send('mc.query',{what:'inventory'})).evidence.inventory;
    let held=await inventory();
    if(held.some(s=>s.item!==block))throw refusal('empty unrelated carried items first','material');
    const count=()=>held.reduce((n,s)=>n+s.count,0);
    if(count()<cells.length) {
      if(allowPickup)await send('mc.pickup',{}); // Explicit dropped-material path never withdraws from containers.
      else {
        const blocks=(await send('mc.query',{what:'nearest_blocks'})).evidence.blocks;
        const chests=blocks.filter(v=>['minecraft:chest','minecraft:barrel'].includes(v.block));
        const selected=chests.find(v=>data.looking_at && same(v.pos,data.looking_at) && v.block===data.looking_at.block);
        if(['minecraft:chest','minecraft:barrel'].includes(data.looking_at?.block) && !selected)
          throw refusal('selected container is not currently visible; no fallback transfer','source');
        const source=selected??(blocks.length<256 && chests.length===1?chests[0]:null);
        if(chests.length && !source)throw refusal('look at the intended source chest','source');
        if(source) {
          await send('mc.goto',{...source.pos,y:source.pos.y+1,r:1});
          const fresh=(await send('mc.query',{what:'nearest_blocks'})).evidence.blocks;
          if(!fresh.some(v=>same(v.pos,source.pos) && v.block===source.block))
            throw refusal('source changed during navigation; select the source again','source');
          await send('mc.take',{...source.pos,item:block,count:cells.length-count()});
        } else throw refusal('no source chest; use build drops only for intentional nearby drops','source');
      }
      held=await inventory();
    }
    if(held.some(s=>s.item!==block) || count()<cells.length)throw refusal('need 54 oak planks; carried items preserved','material');
    for(const cell of cells) {
      await send('mc.goto',{...cell,y:cell.y+2,r:1});
      await send('mc.place',{...cell,block});
    }
    this.log('Cozy house: 54 placement receipts confirmed.');
  }
  close() {
    for(const b of this.bodies?.values()??[])this.revoke(b);
    super.close();
  }
}

export async function main() {
  const session=new QuickstartSession();let stopped=false;
  const stop=()=>{stopped=true;session.close();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try {
    await session.connect();
    console.log('Quickstart ready. Join, /helper claim, /helper spawn Pip; say Pip, menu.');
    await session.pump;
    await Promise.allSettled([...session.pending]);
    if(session.fault && !stopped)throw session.fault;
  } finally {stop();process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Quickstart disconnected. Check Paper/token configuration; no work is replayed.');process.exitCode=1;});
