// Benchmark-only adapter bridge. No server/plugin changes, no production shim.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

import {connector,rcon,command,until} from '../../driver/conformance/fixture.mjs';
import {replay} from './contract.mjs';
export const stamp=()=>performance.timeOrigin+performance.now();
export function offsetFor(i){
  assert.ok(Number.isSafeInteger(i)&&i>=0);
  return {x:(i%20)*20,y:14,z:Math.floor(i/20)*20};
}
export function translate(value,offset,direction=1){
  if(Array.isArray(value))return value.map(v=>translate(v,offset,direction));
  if(!value||typeof value!=='object')return value;
  const out=Object.fromEntries(Object.entries(value).map(([k,v])=>[k,translate(v,offset,direction)]));
  if(['x','y','z'].every(k=>typeof value[k]==='number'))for(const k of ['x','y','z'])out[k]+=direction*offset[k];
  return out;
}
export function checkedResult(response,id){
  assert.equal(response.id,id,'wire correlation mismatch');
  assert.ok(!response.error,JSON.stringify(response.error));
  assert.equal(response.result?.status,'done',JSON.stringify(response.result));
  return response.result;
}
export class ReferenceAdapter {
  constructor(){this.owners=[];this.mapping=[];this.receipts=[];this.instructions=[];this.views=[];this.audit=[];this.n=0;}
  async open(count,{signal}={}){
    this.check(signal);
    // This must be an isolated, operator-owned disposable world. Grid plots are reset.
    assert.equal(process.env.AIDE_SCALE_DISPOSABLE_WORLD,'yes','explicit disposable-world consent required');
    assert.ok(process.env.CRAFTMAX_STATE,'explicit operator-owned state path required');
    this.logPath=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`;
    this.provenance={adapterJarSha256:createHash('sha256').update(readFileSync(`${process.env.CRAFTMAX_STATE}/paper/plugins/craftmax-adapter.jar`)).digest('hex'),
      serverProperties:Object.fromEntries(readFileSync(`${process.env.CRAFTMAX_STATE}/paper/server.properties`,'utf8').split('\n').filter(l=>/^(max-players|view-distance|simulation-distance|online-mode|level-type|server-port)=/.test(l)).map(l=>l.split('=')))};
    this.baseline=this.logRows().length;
    const {PlayerOwner}=await import('../../evals/owner/player.mjs');this.check(signal);
    this.r=await rcon();this.check(signal);this.c=await connector();this.check(signal);
    this.keepalive=setInterval(()=>{if(this.c.ws?.readyState===1&&this.mapping[0])this.c.act('mc.query',this.mapping[0].body,{what:'inventory'},{timeoutMs:5000}).then(r=>{assert.equal(r.result?.code,'queried');this.prune();}).catch(e=>{this.failure=e;});},10000);
    for(let i=0;i<count;i++){
      const username=`Scale${String(i).padStart(4,'0')}`,offset=offsetFor(i);
      // Stationary observers: RCON positions them; no owner locomotion is in this workload.
      // Mineflayer still receives chunks/entities/chat, acknowledges teleports and sends position updates.
      // Avoid per-tick PlayerState/minecraft-data Version work; default owners keep physics on.
      // Two chunks contain the entire local plot (+/-7 blocks); request less unrelated terrain, not fake views.
      const o=new PlayerOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username,physicsEnabled:false,viewDistance:2});
      this.owners.push(o);await this.io(signal,()=>o.logOn({},{signal}));
      assert.equal(o.bot.physicsEnabled,false,'refresh evals local driver installation: stationary physics option not applied');
      assert.equal(o.bot.settings.viewDistance,2,'refresh evals local driver installation: bounded view option not applied');
      await this.io(signal,()=>this.r.run(`gamemode creative ${username}`));
      // Align the straight-line fixture on integer z=1. The pure reducer checks
      // integer-block arrival evidence; diagonal radius-boundary rounding is not
      // the workload being measured here. Preserve actual adapter evidence.
      await this.io(signal,()=>this.r.run(`tp ${username} ${offset.x}.0 77.0 ${offset.z+1}.0`));
      await this.io(signal,()=>until(()=>Math.hypot(o.bot.entity.position.x-offset.x,o.bot.entity.position.z-offset.z-1)<.2));
      await this.io(signal,()=>this.r.run(`fill ${offset.x-6} 76 ${offset.z-6} ${offset.x+7} 76 ${offset.z+7} stone`));
      await this.io(signal,()=>this.r.run(`fill ${offset.x-6} 77 ${offset.z-6} ${offset.x+7} 84 ${offset.z+7} air`));
      for(const x of [1,4])await this.io(signal,()=>this.r.run(`setblock ${offset.x+x} 77 ${offset.z+1} stone`));
      await this.io(signal,()=>this.r.run(`tp ${username} ${offset.x}.0 77.0 ${offset.z+1}.0`));
      await this.io(signal,()=>until(()=>Math.abs(o.bot.entity.position.y-77)<.1));
      await this.io(signal,()=>command(o.client,'/helper claim','claimed'));
      await this.io(signal,()=>command(o.client,'/helper spawn Pip','spawned'));
      const appeared=await this.io(signal,()=>this.c.next(m=>m.method==='body.appeared'));
      assert.equal(appeared.params.data.name,'[AI] Pip');
      assert.ok(!this.mapping.some(m=>m.body===appeared.params.body||m.player===appeared.params.data.owner.player),'duplicate actual identity');
      const entity=await this.io(signal,()=>until(()=>o.client.entities('allay').find(e=>o.client.customName(e)===appeared.params.data.name&&Math.hypot(e.position.x-offset.x-2,e.position.y-78,e.position.z-offset.z-1)<1)));
      this.mapping.push({logical:`h_${i}`,body:appeared.params.body,player:appeared.params.data.owner.player,uuid:entity.uuid,username,offset});
      // Keep state bounded without changing the driver or masking schema violations.
      this.prune();
    }
    assert.equal(this.mapping.length,count);
    for(const o of this.owners)assert.ok(o.client&&!o.bot._client.ended,`owner ${o.connection.username} disconnected during setup`);
    this.assertHealthy();
  }
  check(signal){
    if(signal?.aborted||this.stopped){this.stop();throw signal?.reason??new Error('reference fixture stopped');}
  }
  async io(signal,operation){this.check(signal);const result=await operation();this.check(signal);return result;}
  assertHealthy(){this.check();if(this.cancelled)throw this.cancelled;if(this.failure)throw this.failure;assert.deepEqual(this.c.violations,[]);assert.equal(this.c.closed,null);}
  logRows(){try{return readFileSync(this.logPath,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}}
  prune(){this.c.inbox=this.c.inbox.filter(m=>!['mc.state','mc.stuck'].includes(m.method));}
  async instruction(i,run,tick,{signal}={}){
    this.check(signal);
    const preparing=stamp();
    this.assertHealthy();const m=this.mapping[i],o=this.owners[i],from=translate({x:1,y:64,z:1},m.offset),to=translate({x:4,y:64,z:1},m.offset);
    // Reset source/destination outside policy timing, but retain it in scheduled end-to-end latency.
    await this.io(signal,()=>this.r.run(`setblock ${from.x} ${from.y} ${from.z} air`));
    await this.io(signal,()=>this.r.run(`setblock ${to.x} ${to.y} ${to.z} air`));
    const resetId=`reset-${run}-${i}-${tick}`,reset=await this.io(signal,()=>this.c.act('mc.goto',m.body,{x:m.offset.x-2,y:78,z:m.offset.z+1,r:1},{id:resetId}));
    assert.equal(checkedResult(reset,resetId).code,'arrived');
    await this.io(signal,()=>this.r.run(`setblock ${from.x} ${from.y} ${from.z} stone`));
    const text=`Pip, move the stone block ${run}-${i}-${tick}.`,sent=stamp();
    await this.io(signal,()=>o.say({text}));
    const heard=await this.io(signal,()=>this.c.next(v=>v.method==='mc.heard'&&v.params.body===m.body&&v.params.data.text===text));
    assert.equal(heard.params.data.player,m.player);
    this.instructions.push({logical:m.logical,run,tick,preparing,sent,received:stamp(),heard,reset});this.prune();return heard;
  }
  async action(action,index,logical,run){
    this.assertHealthy();replay(action,index,logical); // validate exact authored plan; NEVER use its fake result
    const m=this.mapping.find(m=>m.logical===logical);assert.ok(m,'unknown logical helper');
    const id=`scale-${run}-${++this.n}`,args=translate(action.payload,m.offset),sent=stamp();
    const lines=[],onMessage=line=>lines.push(line),o=this.owners[Number(logical.slice(2))];
    if(action.kind==='mc.reply')o.bot.on('messagestr',onMessage);
    let response;
    try{
      this.assertHealthy();response=await this.c.act(action.kind,m.body,args,{id,deadline_s:30});
      this.assertHealthy();checkedResult(response,id);
      if(action.kind==='mc.reply')await until(()=>lines.some(l=>l.includes(args.text)));
    }finally{o.bot.off('messagestr',onMessage);}
    const received=stamp(),result=checkedResult(response,id);
    this.receipts.push({logical,body:m.body,run,index,correlation:action.correlation_id,method:action.kind,id,args,sent,received,response,ownerReplyLines:lines});
    assert.equal(result.code,['arrived','broken','arrived','placed','shown'][index]);
    this.prune();return translate(result,m.offset,-1);
  }
  async verifyRound(count,run,tick,{signal}={}){
    this.check(signal);
    for(let i=0;i<count;i++){
      const m=this.mapping[i],o=this.owners[i],from=translate({x:1,y:64,z:1},m.offset),to=translate({x:4,y:64,z:1},m.offset);
      for(const [p,block] of [[from,'air'],[to,'stone']]){
        const server=await this.io(signal,()=>this.r.run(`execute if block ${p.x} ${p.y} ${p.z} minecraft:${block}`));assert.match(server,/Test passed/);
        await this.io(signal,()=>until(()=>o.client.blockAt(p.x,p.y,p.z)===block));
        this.views.push({logical:m.logical,run,tick,pos:p,block,server,client:o.client.blockAt(p.x,p.y,p.z),at:stamp()});
      }
      const inventory=checkedResult(await this.io(signal,()=>this.c.act('mc.query',m.body,{what:'inventory'},{id:`view-${run}-${i}-${tick}`})),`view-${run}-${i}-${tick}`);
      assert.deepEqual(inventory.evidence.inventory,[],'move must conserve the single held block');
      this.views.push({logical:m.logical,run,tick,inventory,at:stamp()});
      this.prune();
    }
    const rows=this.logRows().slice(this.baseline);
    this.provenance.session=rows.find(r=>r.id===this.receipts[0]?.id)?.session;
    for(const receipt of this.receipts){
      const matches=rows.filter(r=>r.id===receipt.id);assert.equal(matches.length,1,'unique operator receipt');
      const row=matches[0];assert.equal(row.helper,receipt.body);assert.equal(row.op,receipt.method);assert.deepEqual(row.args,receipt.args);assert.deepEqual(row.result,receipt.response.result);this.audit.push(row);
    }
    this.assertHealthy();
  }
  evidence(){return {kind:'actual Paper reference adapter + PlayerOwner + existing driver Connector',provenance:this.provenance,mapping:this.mapping,instructions:this.instructions,receipts:this.receipts,views:this.views,audit:this.audit};}
  cancel(reason=new Error('reference workload cancelled')){
    this.cancelled??=reason;clearInterval(this.keepalive);this.c?.close();
  }
  stop(){
    this.cancel();this.stopped=true;clearInterval(this.keepalive);this.c?.close();this.r?.close();
    for(const o of this.owners){o.pending?.abort();o.client?.quit();}
  }
  async close({signal}={}){
    this.cancel();if(this.stopped)return;
    clearInterval(this.keepalive);
    try{
      // Independent owner sockets permit bounded parallel cleanup. Serial dismiss
      // round trips alone can exceed the unchanged 30s diagnostic budget at 300.
      let next=0;
      const worker=async()=>{
        while(next<this.owners.length){
          const o=this.owners[next++];this.check(signal);
          try{if(o.client)await this.io(signal,()=>command(o.client,'/helper dismiss','dismissed'));}catch(e){if(signal?.aborted)throw e;}
          await this.io(signal,()=>o.logOff());
        }
      };
      await Promise.all(Array.from({length:Math.min(8,this.owners.length)},worker));
    }finally{this.stop();}
  }
}
