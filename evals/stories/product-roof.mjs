// Paired private product paths at real injected RTT; no operator I/O in timing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {once} from 'node:events';
import {productFixture} from './product-fixture.mjs';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {scene} from '../../driver/src/job-paths.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {readStorage} from '../../driver/conformance/inventory-fixture.mjs';
import {until} from '../../driver/conformance/fixture.mjs';
import {assertRoofLaunchGate,productRoofExpectations} from './product-roof-contract.mjs';
import {readStoryWireTrace,rotateStoryWireTrace} from './story-wire-trace.mjs';
import {RoofCapture} from '../replay/roof-capture.mjs';
const rows=file=>fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);
export async function closeRoofResources(cleanup){
 const errors=[];
 for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
 if(errors.length)throw new AggregateError(errors,'roof cleanup failed');
}
export function productRoofSession(story,{dataClass='minor',replayPath}={}) {
 const capture=replayPath===undefined?undefined:new RoofCapture(replayPath);
 productRoofExpectations(story.id);let preparation,closed=false;const cleanup=[];
 const run=async signal=>{
  const endpoint=endpointConfig();assert(['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint.url).hostname),'disposable loopback roof only');
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-roof-')),trace=path.join(dir,'wire.jsonl');
  const previousTrace=process.env.CRAFTMAX_KIT_TRACE,previousProxy=process.env.CRAFTMAX_PROXY_URL;
  cleanup.push(()=>{for(const [k,v] of [['CRAFTMAX_KIT_TRACE',previousTrace],['CRAFTMAX_PROXY_URL',previousProxy]])if(v===undefined)delete process.env[k];else process.env[k]=v;fs.rmSync(dir,{recursive:true,force:true});});
  const measurements=[];
  for(const mode of ['required','optional']) {
   signal.throwIfAborted();const local=[];
   try {
    const proxy=await new FaultProxy({upstream:endpoint.url,rules:['up','down'].map(direction=>({direction,action:'delay',ms:75,repeat:true}))}).start();local.push(()=>proxy.close());
    process.env.CRAFTMAX_PROXY_URL=proxy.url;process.env.CRAFTMAX_KIT_TRACE=trace;
    const rotation=rotateStoryWireTrace(trace);local.push(()=>rotation.close());
    const f=await productFixture({after:fn=>local.push(fn)},{dataClass});
    const messages=[];f.o.bot.on('messagestr',s=>messages.push(s));
    const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl');
    const baseline=rows(auditFile).length,traceStart=readStoryWireTrace(trace).length;
    await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
    assert.equal((await f.session.act('mc.goto',f.body,{x:6,y:84,z:0,r:1},60)).status,'done');
    await f.r.run('fill -7 80 -7 7 80 6 stone');await f.r.run('setblock -6 83 0 chest');
    await f.r.run('data merge block -6 83 0 {Items:[{Slot:0b,id:"minecraft:dirt",count:64},{Slot:1b,id:"minecraft:dirt",count:64},{Slot:2b,id:"minecraft:dirt",count:64},{Slot:3b,id:"minecraft:dirt",count:8}]}');
    for(const {pos,block} of scene('roof'))await blockViews(f,pos,block);
    const h=await f.session.createRoofHost(f.body,{mode,observeTransition:capture?.observer(mode)}),done=await h.start();signal.throwIfAborted();
    const rate=assertRoofLaunchGate({mode,placed:done.changed.length,wallMs:done.wallMs,addedRttMs:150});
    const text='Build complete: 200 / 200 cells verified.';
    await until(()=>messages.includes(`${f.data.name}: ${text}`));
    for(const {pos,block} of scene('roof',true))await blockViews(f,pos,block);
    const inventory=await f.session.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(inventory.evidence.inventory,[]);
    assert.deepEqual(await readStorage(f.r,f.e.uuid,f.data),[]);await handViews(f,null);
    for(let slot=0;slot<27;slot++)assert.match(await f.r.run(`data get block -6 83 0 Items[{Slot:${slot}b}]`),/Found no elements|No elements/);
    await Promise.all([once(f.o.bot,'forcedMove',{signal:AbortSignal.timeout(10000)}),f.r.run('tp Owner -6 83 -2')]);
    const V=f.o.bot.entity.position.constructor,win=await f.o.bot.openContainer(f.o.bot.blockAt(new V(-6,83,0)));
    try{await until(()=>win.containerItems().length===0);}finally{await win.close();}
    assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);await until(()=>f.o.entities('item').length===0);
    rotation.poll();
    const all=readStoryWireTrace(trace).slice(traceStart),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline);
    assert.equal(new Set(sent.map(r=>r.message.id)).size,sent.length);
    for(const s of sent){const result=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),record=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(result.length,1);assert.equal(record.length,1);assert.deepEqual(record[0].result,result[0].message.result);assert.equal(result[0].message.result.status,'done');}
    const replies=sent.filter(r=>r.message.method==='mc.reply');assert.equal(replies.length,1);assert.equal(replies[0].message.params.args.text,text);
    const receipt=all.find(r=>r.direction==='in'&&r.message.id===replies[0].message.id).message.result;assert.equal(receipt.code,'shown');assert.equal(receipt.evidence.shown,text);assert.equal(messages.filter(s=>s===`${f.data.name}: ${text}`).length,1);
    assert(proxy.events.some(e=>e.direction==='up')&&proxy.events.some(e=>e.direction==='down'));
    assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);
    measurements.push({mode,wallMs:done.wallMs,blocksPerMin:rate,actions:done.outcomes.length,addedRttMs:150});
   } finally {await closeRoofResources(local);}
  }
  const views=productRoofExpectations(story.id);views.wire.measurements=measurements;return views;
 };
 return {async collect(step,{signal}){if(closed)throw Error('roof story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}try{await closeRoofResources(cleanup);}finally{capture?.finish();}},replay:()=>capture?.info()};
}
