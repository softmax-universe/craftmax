// Pure Node runner/IO simulation; not live Paper or client acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftRunner } from '../runner.mjs';
import { validateContract } from '../schema.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';
const id = s => `minecraft:${s}`;
class StorageAide extends SurvivalAide {
  constructor() {
    super(); this.items = {}; this.blocks.clear(); this.chests.clear();
    for (const [x, items] of [[1,{[id('oak_log')]:70,[id('carrot')]:3}], [4,{[id('carrot')]:30,[id('oak_log')]:2}], [7,{[id('oak_log')]:5}]]) {
      this.blocks.set(`${x},64,0`,'minecraft:chest'); this.chests.set(`${x},64,0`,items);
    }
  }
  state() { const s=super.state(); if(this.truncated) s.data.truncated=true; return s; }
  async act(name,payload,app) {
    const kind=name.slice('fixture_'.length);
    let r;
    if(kind==='view_container') {
      validateContract(payload,'ops/mc.view_container.json');
      this.calls.push({ method:'act',name,payload:structuredClone(payload),app });
      const a=payload.args, items=Object.entries(this.chests.get(`${a.x},${a.y},${a.z}`)).flatMap(([item,count])=>{
        const out=[]; for(let n=count;n>0;n-=64) out.push({item,count:Math.min(n,64)}); return out;
      }).map((s,slot)=>({...s,slot}));
      r={status:'done',code:'container_viewed',note:'',evidence:{items}};
    } else r=await super.act(name,payload,app);
    if(this.mutateReceipt) r=this.mutateReceipt(kind,r);
    this.after?.(kind,payload,r);
    return r;
  }
  acts() { return this.calls.filter(c=>c.method==='act'); }
}
function runner(io,options={}) { return new MinecraftRunner({io,config:fullConfig,task:{id:'sort',skill:'sort-chests'},...options}); }
async function finish(r, afterTick=()=>{}) {
  for(let i=0;i<1024 && r.state.status==='running';i++) { await r.tick(); await afterTick(r); }
  assert.notEqual(r.state.status,'running','bounded simulation must terminate'); return r.result();
}
const total=(io,item)=>(io.items[item]||0)+[...io.chests.values()].reduce((n,c)=>n+(c[item]||0),0);
test('sort production runner validates canonical views and partial transfers with checkpoint resumption every tick',async()=>{
  const io=new StorageAide(); io.transferLimit=2;
  const before=total(io,id('oak_log')); let r=runner(io), checkpoints=0;
  while(r.state.status==='running') {
    await r.tick(); checkpoints++;
    r=runner(io,{snapshot:r.state}); assert.ok(checkpoints<1024);
  }
  assert.equal(r.state.status,'done',r.state.error); assert.equal(total(io,id('oak_log')),before);
  assert.equal(io.chests.get('1,64,0')[id('oak_log')],77);
  assert.equal(io.chests.get('4,64,0')[id('carrot')],33);
  assert.equal(r.state.mem.carry,0); assert.equal(r.state.mem.moved,10);
});
for(const kind of ['take','store']) test(`sort runner reconciles ${kind} then stops on truncated fresh state`,async()=>{
  const io=new StorageAide(); io.after=k=>{if(k===kind) io.truncated=true;};
  const r=runner(io); assert.equal((await finish(r)).status,'failed'); assert.match(r.state.error,/truncated/);
  assert.equal(io.acts().at(-1).name,`fixture_${kind}`);
  assert.equal(r.state.mem.carry,kind==='take'?3:0); assert.equal(r.state.mem.moved,kind==='store'?3:0);
  assert.equal(r.state.mem.action._tag,undefined);
});
for(const kind of ['take','store']) test(`sort partial failed ${kind} receipt keeps confirmed progress without retry`,async()=>{
  const io=new StorageAide(); io.transferLimit=1;
  io.mutateReceipt=(k,r)=>k===kind?{...r,status:'failed',code:'interrupted'}:r;
  const r=runner(io); await finish(r);
  assert.equal(r.state.status,'failed',r.state.error); assert.match(r.state.error,/interrupted/);
  assert.equal(r.state.mem.carry,kind==='take'?1:0); assert.equal(r.state.mem.moved,kind==='store'?1:0);
  const n=io.acts().length; await r.tick(); assert.equal(io.acts().length,n);
});
for(const change of [r=>({...r,evidence:{...r.evidence,item:id('stone')}}),r=>({...r,evidence:{...r.evidence,count:65}})]) test('sort invalid transfer receipt is unknown and never replays on resume',async()=>{
  const io=new StorageAide(); io.mutateReceipt=(k,r)=>k==='take'?change(r):r;
  const r=runner(io); await finish(r); assert.equal(r.state.status,'outcome_unknown',r.state.error);
  const n=io.acts().length; const restored=runner(io,{snapshot:r.state}); await restored.tick(); assert.equal(io.acts().length,n);
});
test('sort lost take receipt and saved in-flight intent cannot replay',async()=>{
  const io=new StorageAide(); let saved;
  const r=runner(io,{save:async s=>{if(s.status==='in_flight' && s.intent.op==='mc.take') saved=structuredClone(s);}});
  io.after=k=>{if(k==='take') throw new Error('lost receipt');}; await finish(r);
  assert.equal(r.state.status,'outcome_unknown'); assert.ok(saved);
  const n=io.acts().length; const restored=runner(io,{snapshot:saved}); await restored.tick(); assert.equal(io.acts().length,n);
});
test('sort revocation before dispatch prevents view/take/store effects',async()=>{
  const io=new StorageAide();
  const r=runner(io,{save:async s=>{if(s.status==='in_flight') io.reg.apps[0].actuators=[];}});
  await r.tick(); assert.equal(r.state.status,'outcome_unknown'); assert.equal(io.acts().length,0);
});
test('sort refuses protected container and initially truncated state without further effects',async()=>{
  const io=new StorageAide(); io.failures.push({status:'rejected',code:'not_in_claim',note:'',evidence:{}});
  const r=runner(io); await finish(r); assert.equal(r.state.status,'failed'); assert.match(r.state.error,/not_in_claim/); assert.equal(io.acts().length,1);
  const truncated=new StorageAide(); truncated.truncated=true; const t=runner(truncated); await finish(t); assert.match(t.state.error,/truncated/); assert.equal(truncated.acts().length,0);
});
