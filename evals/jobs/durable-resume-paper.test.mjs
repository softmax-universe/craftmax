// Real durable child SIGKILL + existing FaultProxy + owned Paper restart matrix.
// Explicit opt-in; never runs against a partner/production endpoint.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fork,execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {fixture,connector,rcon,owner,until} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews,setHand,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {configuration} from '../../minds/test-support/recovery-endpoint.js';
const enabled=process.env.CRAFTMAX_DURABLE_RECOVERY_PAPER==='1';
const families=['build','haul','mine','move-block','collect','come','follow','wait','give'];
const selected=process.env.CRAFTMAX_RECOVERY_FAMILY;
if(selected&&!families.includes(selected))throw new Error('unknown recovery family');
const start=Number(process.env.CRAFTMAX_RECOVERY_START??0),count=Number(process.env.CRAFTMAX_RECOVERY_COUNT??20);
if(!Number.isInteger(start)||!Number.isInteger(count)||start<0||count<1||start+count>20)throw new Error('invalid recovery trial range');
const faults=['drop','sigkill','server-restart'];
const fault=process.env.CRAFTMAX_RECOVERY_FAULT;
if(fault&&!faults.includes(fault))throw new Error('unknown recovery fault');
const worker=fileURLToPath(new URL('../../minds/test-support/recovery-worker.js',import.meta.url));
const dirt='minecraft:dirt',source={x:-6,y:78,z:7},from={x:0,y:78,z:0},to={x:6,y:78,z:0};
const configPath=process.env.CRAFTMAX_CONFIG??new URL('../../driver/conformance/config.demo.json',import.meta.url);
function processRun(config,deliver,state) {
  return new Promise((resolve,reject)=>{
    const child=fork(worker,[],{stdio:['ignore','pipe','pipe','ipc']});let final,error,stderr='';
    const timer=setTimeout(()=>{error=new Error('durable Paper worker timed out');child.kill('SIGKILL');},180000);
    child.stderr.on('data',b=>stderr+=b);
    child.on('message',async m=>{
      try {
        if(m.action) {const receipt=await deliver(m.action,child);if(child.connected&&receipt)child.send(receipt);}
        else if(m.state){const observation=await state();if(child.connected)child.send(observation);}
        else if(m.error)error=new Error(m.error);
        else final=m.final;
      }catch(e){error=e;child.kill('SIGKILL');}
    });
    child.once('error',reject);
    child.once('exit',(code,signal)=>{clearTimeout(timer);if(error)reject(error);else resolve({code,signal,final,stderr});});
    child.send(config);
  });
}
async function chestSlots(f,p) {
  const out=[];
  for(let slot=0;slot<27;slot++) {
    const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
    if(/Found no elements|No elements/.test(text))continue;
    const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
    assert.ok(item&&count,text);out.push({slot,item,count});
  }
  await ownerChest(f,p,out);return out;
}
async function setup(f,kind) {
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  await f.r.run(`tp Owner ${['come','follow'].includes(kind)?20:-6} 78 -6`);
  if(['build','haul','mine'].includes(kind)) {
    for(const [p,n] of (kind==='haul'?[[from,66],[to,5]]:[[source,kind==='build'?12:0]])) {
      await f.r.run(`setblock ${xyz(p)} chest`);
      const items=Array.from({length:Math.ceil(n/64)},(_,slot)=>`{Slot:${slot}b,id:"${dirt}",count:${Math.min(64,n-slot*64)}}`);
      const merged=await f.r.run(`data merge block ${xyz(p)} {Items:[${items.join(',')}]}`);
      assert.match(merged,/Modified block data|Nothing changed|already has these values/i,'fixture inventory must actually be seeded');
      await blockViews(f,p,'minecraft:chest');
    }
  }
  if(['mine','collect','move-block'].includes(kind))for(let x=0;x<1;x++) {
    await f.r.run(`setblock ${x} 78 0 ${dirt}`);await blockViews(f,{x,y:78,z:0},dirt);
  }
  if(kind==='give')await setHand(f,dirt,1);
}
function jobConfig(root,f,kind) {
  const c=configuration(kind);c.root=root;c.body=f.body;c.movementChunks=2;
  if(kind==='build')c.event.payload.params.source=source;
  if(kind==='mine')c.event.payload.params.drops_to=source;
  if(kind==='mine')c.event.payload.params.box.max={...from};
  if(kind==='collect')c.event.payload.params.count=1;
  if(c.context.kind==='resume.context')c.context.payload.owner=f.data.owner.player;
  return c;
}
async function proof(f,kind,sent,memory) {
  if(kind==='follow')assert.equal(memory.core.job.status,'running',JSON.stringify(memory.core.job));
  else assert.equal(memory.outcome?.status,kind==='give'?'unsupported':'done',JSON.stringify(memory.core.job));
  const blocks={};
  const cells=kind==='build'?Array.from({length:8},(_,i)=>({x:i%4,y:78,z:Math.floor(i/4)})):
    ['mine','collect'].includes(kind)?[from]:kind==='move-block'?[from,to]:[];
  for(const p of cells) {
    const b=kind==='build'||kind==='move-block'&&p===to?dirt:'minecraft:air';
    await blockViews(f,p,b);blocks[xyz(p)]=b;
    await blockViews(f,{...p,y:77},'minecraft:stone');
  }
  const chests={};
  for(const p of kind==='haul'?[from,to]:['mine','build'].includes(kind)?[source]:[])chests[xyz(p)]=await chestSlots(f,p);
  const total=p=>(chests[xyz(p)]??[]).reduce((n,s)=>{assert.equal(s.item,dirt,'no unrelated fixture stock');return n+s.count;},0);
  if(kind==='build')assert.equal(total(source),4,'12 initial = 8 world + 4 source');
  if(kind==='mine')assert.equal(total(source),1,'one source block = one destination item');
  if(kind==='haul') {
    assert.equal(total(from),1,'source loss exactly65');
    assert.equal(total(to),70,'5 preexisting + 65 delivered, total71 conserved');
  }
  const held=['collect','give'].includes(kind)?{item:dirt,count:1}:null;
  await handViews(f,held);
  assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,held?[held]:[]);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
  await until(()=>f.o.entities('item').length===0);
  for(const k of ['mc.place','mc.dig']) {
    const positions=sent.filter(a=>a.kind===k).map(a=>xyz(a.payload));assert.equal(new Set(positions).size,positions.length,'no duplicate committed block effects');
    assert.ok(positions.every(p=>cells.some(cell=>xyz(cell)===p)),'no block mutation outside fixed goal cells');
  }
  assert.equal(new Set(sent.map(a=>a.correlation_id)).size,sent.length,'no uncertain ID replay across fresh sessions');
  if(kind==='haul'){assert.equal(memory.core.job.moved,65);assert.equal(memory.core.job.total,65);}
  if(['come','follow'].includes(kind)) {
    // The vanilla owner sees current helper proximity, independently of receipts.
    await until(()=>{const p=f.o.entityByUuid(f.e.uuid)?.position,o=f.o.bot.entity.position;return p&&p.distanceTo(o)<5;});
  }
  assert.deepEqual(f.c.violations,[]);
  return {blocks,chests,held};
}
for(const kind of selected?[selected]:families)test(`durable Paper full matrix: ${kind}`,{skip:!enabled,timeout:7200000},async t=>{
  const endpoint=endpointConfig(JSON.parse(fs.readFileSync(configPath,'utf8')));
  assert.ok(['127.0.0.1','localhost','::1','[::1]'].includes(new URL(endpoint.url).hostname),'disposable loopback only');
  const proxy=await new FaultProxy({upstream:endpoint.url,tls:endpoint.tls}).start();t.after(()=>proxy.close());
  let expected,cuts;
  for(const scenario of [{fault:'baseline',trial:0},...(fault?[fault]:faults).flatMap(f=>Array.from({length:count},(_,i)=>({fault:f,trial:start+i})))]) {
    await t.test(`${kind} ${scenario.fault} trial${scenario.trial+1}`,{timeout:240000},async sub=>{
      const f=await fixture(sub,{url:proxy.url});await setup(f,kind);
      const root=fs.mkdtempSync(path.join(os.tmpdir(),'craftmax-paper-recovery-'));sub.after(()=>fs.rmSync(root,{recursive:true,force:true}));
      const c=jobConfig(root,f,kind),sent=[];let applied=0,injected=false;
      const cut=cuts?.[scenario.trial]??0;
      let cutKind=null;
      const state=async()=>{
        f.c.inbox=f.c.inbox.filter(m=>m.method!=='mc.state');
        const refreshed=await f.c.act('mc.query',f.body,{what:'inventory'});
        assert.equal(refreshed.result?.status,'done','fresh host observation query');
        const m=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body);
        const p=f.o.bot.entity.position;
        return {pos:m.params.data.pos,owner:{online:true,pos:{x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)}},scan:m.params.data.scan};
      };
      const deliver=async(a,child)=>{
        sent.push(a);applied++;
        const inject=!injected&&scenario.fault!=='baseline'&&applied===cut;
        if(inject)cutKind=a.kind;
        if(inject&&scenario.fault==='drop')proxy.rules=[{direction:'down',id:a.correlation_id,action:'drop'}];
        let response;
        if(inject&&scenario.fault==='drop') {
          const before=proxy.events.length;
          await assert.rejects(f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10}),/closed/);
          assert.deepEqual(proxy.events.slice(before).map(e=>({action:e.action,direction:e.direction})),[{action:'drop',direction:'down'}]);
        }else {
          response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
          assert.equal(response.result?.status,'done',JSON.stringify(response));
        }
        if(inject){injected=true;child.kill('SIGKILL');return null;}
        return {kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result};
      };
      let result=await processRun(c,deliver,state);
      if(scenario.fault!=='baseline') {
        assert.equal(injected,true,'selected real action reached');assert.equal(result.signal,'SIGKILL','actual process death, not JSON restore');
        f.c.close();proxy.rules=[];
        if(scenario.fault==='server-restart') {
          const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;f.r.close();
          for(const command of ['down','up'])await promisify(execFile)('bash',['demo/server.sh',command],{timeout:120000,env:process.env});
          f.r=await rcon();f.o=await owner();f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
        }
        f.c=await connector({url:proxy.url});await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
        const before=sent.length;result=await processRun(c,deliver,state);
        if(sent.length>before)assert.equal(sent[before].kind,'mc.stop','fresh stop before observations/mutations');
      }
      assert.equal(result.code,0,result.stderr);assert.ok(result.final);
      const observed=await proof(f,kind,sent,result.final);
      if(scenario.fault==='baseline'){
        expected=observed;assert.ok(sent.length>0);
        // Seeded shuffle without replacement, with one mandatory cut per
        // mutation class before filling the remaining slots. Short jobs cycle.
        let seed=56;const shuffled=sent.map((_,i)=>i+1);
        for(let i=shuffled.length-1;i>0;i--){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          const j=seed%(i+1);[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
        }
        const required=['mc.dig','mc.place','mc.take','mc.store'].map(k=>shuffled.find(i=>sent[i-1].kind===k)).filter(Boolean);
        const ordered=[...required,...shuffled.filter(i=>!required.includes(i))];
        cuts=Array.from({length:20},(_,i)=>ordered[i%ordered.length]);
        assert.equal(new Set(cuts).size,Math.min(20,sent.length));
        for(const k of ['mc.dig','mc.place','mc.take','mc.store'])if(sent.some(a=>a.kind===k))assert.ok(cuts.some(i=>sent[i-1].kind===k),`missing ${k} cut`);
        sub.diagnostic(JSON.stringify({kind,cuts:cuts.map(i=>({index:i,action:sent[i-1].kind}))}));
      }
      else assert.deepEqual(observed,expected,'identical uninterrupted world and conserved items');
      sub.diagnostic(JSON.stringify({kind,...scenario,cut,cutKind,actions:sent.length,signal:scenario.fault==='baseline'?null:'SIGKILL',proof:observed}));
    });
    if(scenario.fault==='baseline')assert.ok(expected,'baseline failed; do not count fault trials against an unproved reference');
  }
});
