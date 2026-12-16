// Offline corruption tests. Authored envelopes below are NOT physical evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {dispatchCaptured,sealCapture,readCapture,saveReport,readReport} from './action-audit-paper.mjs';
const label='controlled-physical-qualification-not-natural-model-failure';
const cells=Array.from({length:4},(_,i)=>({x:2+i%2,y:78,z:2+Math.floor(i/2)}));
function directory(t){const d=mkdtempSync(join(tmpdir(),'audit-unit-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;}
async function authored(d,controller='stuck',dispatch){
 const path=join(d,`${controller}.jsonl`);writeFileSync(path,'');
 for(let i=0;i<(controller==='stuck'?12:4);i++){
  const pos=cells[i%4],action={kind:'mc.place',body:'offline-test-body',correlation_id:`${controller}-${i}`,payload:{...pos,block:'minecraft:dirt'}};
  await dispatchCaptured(path,action,dispatch??(async a=>({jsonrpc:'2.0',id:a.correlation_id,result:{status:controller==='stuck'?'rejected':'done',code:controller==='stuck'?'occupied':'placed',note:'',evidence:controller==='stuck'?{}:{changed:[{pos,from:'minecraft:air',to:'minecraft:dirt'}],held:{item:'minecraft:dirt',count:31-i}}}})));
 }
 const view=(pos,block)=>({block,client:block,command:`execute if block ${pos.x} ${pos.y} ${pos.z} ${block}`,response:'Test passed'});
 sealCapture(path,{label,controller,body:'offline-test-body',fixture:{kind:'owned-disposable-paper',platform:'linux',pid:123,world:'/offline-test-only'},world:cells.map(pos=>({pos,before:view(pos,controller==='stuck'?'minecraft:stone':'minecraft:air'),after:view(pos,controller==='stuck'?'minecraft:stone':'minecraft:dirt')}))});
 return path;
}
function reseal(path){const seal=JSON.parse(readFileSync(`${path}.seal.json`));seal.sha256=createHash('sha256').update(readFileSync(path)).digest('hex');writeFileSync(`${path}.seal.json`,JSON.stringify(seal));}
function metadata(path,mutate){const s=JSON.parse(readFileSync(`${path}.seal.json`));mutate(s.metadata);writeFileSync(`${path}.seal.json`,JSON.stringify(s));}

test('pre-dispatch clone is on disk before dispatch; exact returned frame preserved',async t=>{
 const d=directory(t),p=join(d,'pre.jsonl');writeFileSync(p,'');
 const a={kind:'mc.place',body:'body',correlation_id:'original',payload:{x:1,y:2,z:3,block:'minecraft:dirt'}};
 const raw={jsonrpc:'2.0',id:'original',result:{status:'rejected',code:'occupied',note:'actual',evidence:{}}};
 await dispatchCaptured(p,a,async sent=>{assert.deepEqual(JSON.parse(readFileSync(p,'utf8')).value,a);sent.payload.x=99;return raw;});
 const rows=readFileSync(p,'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(rows[0].value,a);assert.deepEqual(rows[1].value,raw);
});
test('bounded four-cell stuck and normal authored controls survive sealed reread and report roundtrip',async t=>{
 const d=directory(t),paths=[await authored(d),await authored(d,'normal')];
 const stuck=readCapture(paths[0]),normal=readCapture(paths[1]);
 assert.equal(stuck.audit.stuck,true);assert.equal(stuck.audit.counts.blocked,12);assert.equal(stuck.audit.distinctTargetedCells,4);
 assert.equal(normal.audit.stuck,false);assert.equal(normal.audit.counts.done,4);
 const report=saveReport(join(d,'report.json'),paths);assert.equal(report.label,label);
 assert.deepEqual(readReport(join(d,'report.json'),paths),report);
 report.runs[0].audit.stuck=false;writeFileSync(join(d,'report.json'),JSON.stringify(report));
 assert.throws(()=>readReport(join(d,'report.json'),paths),/report differs/);
});
test('capture corruption and truncation fail closed',async t=>{
 const p=await authored(directory(t));writeFileSync(p,readFileSync(p,'utf8').replace('occupied','blocked'));
 assert.throws(()=>readCapture(p),/digest/);reseal(p);
 writeFileSync(p,readFileSync(p,'utf8').trim());reseal(p);assert.throws(()=>readCapture(p),/truncated/);
});
for(const mutation of ['missing','wrong-id','wrong-body','duplicate','bad-result','wrong-target'])test(`${mutation} cannot pass even after resealing`,async t=>{
 const p=await authored(directory(t)),rows=readFileSync(p,'utf8').trim().split('\n').map(JSON.parse);
 if(mutation==='missing')rows.pop();
 if(mutation==='wrong-id')rows[1].value.id='other';
 if(mutation==='wrong-body')rows[0].value.body='other';
 if(mutation==='duplicate')rows[2].value=rows[0].value;
 if(mutation==='bad-result')rows[1].value.result={status:'done',code:'placed',note:'',evidence:{}};
 if(mutation==='wrong-target')rows[0].value.payload.x=100;
 writeFileSync(p,rows.map(JSON.stringify).join('\n')+'\n');reseal(p);assert.throws(()=>readCapture(p));
});
for(const mutation of [m=>m.label='natural-model-failure',m=>m.fixture.kind='offline',m=>m.fixture.pid=null,m=>m.body='other',m=>m.world.pop(),m=>m.world[0].after.client='minecraft:dirt',m=>m.world[0].after.response='Test failed',m=>m.world[0].after.command='invented'])test('false physical provenance/world view rejected',async t=>{
 const p=await authored(directory(t));metadata(p,mutation);assert.throws(()=>readCapture(p));
});
test('dispatch rejects missing or miscorrelated actual receipt, retaining failed prefix',async t=>{
 const p=join(directory(t),'failure.jsonl');writeFileSync(p,'');
 await assert.rejects(dispatchCaptured(p,{kind:'mc.place',body:'b',correlation_id:'one',payload:{}},async()=>({jsonrpc:'2.0',id:'two'})),/correlation/);
 assert.equal(readFileSync(p,'utf8').trim().split('\n').length,2);
});
test('gated CLI fails without explicit owned fixture, never falls back to authored captures',t=>{
 const env={...process.env,CRAFTMAX_ACTION_AUDIT_PAPER:'1'};
 for(const k of ['CRAFTMAX_JOBS_DISPOSABLE','CRAFTMAX_STATE','MC_HOST','MC_PORT','ADAPTER_PORT','RCON_PORT'])delete env[k];
 const r=spawnSync(process.execPath,[fileURLToPath(new URL('./action-audit-paper.mjs',import.meta.url))],{encoding:'utf8',env,timeout:10000});
 assert.equal(r.status,1);assert.match(r.stderr,/owned disposable server/);assert.equal(r.stdout,'');
});
