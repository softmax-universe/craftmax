// All helper effects use the shipped private product host, never fixture-client/RCON.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews,setHand} from '../../driver/conformance/blocks-fixture.mjs';
import {productTransferExpectations} from './product-transfer-contract.mjs';
import {StoryCapture,capturePath} from '../replay/story-capture.mjs';
import {isDeepStrictEqual} from 'node:util';
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
async function ownerInventory(r) {
  const out=[];
  for(let slot=0;slot<36;slot++) {
    const p=`Inventory[{Slot:${slot}b}]`,id=await r.run(`data get entity Owner ${p}.id`);
    if(/Found no elements matching/.test(id))continue;
    const item=id.match(/has the following entity data: "([a-z0-9_.-]+:[a-z0-9_./-]+)"$/)?.[1];
    const count=Number((await r.run(`data get entity Owner ${p}.count`)).match(/has the following entity data: (\d+)$/)?.[1]);
    assert(item&&Number.isInteger(count)&&count>0);out.push({slot,item,count});
  }
  return out;
}
export function productTransferSession(story,{dataClass='minor',replayPath}={}) {
  if(replayPath)replayPath=capturePath(replayPath);
  productTransferExpectations(story.id);const cleanup=[];let preparation,closed=false,passed=false,capture;
  const observeTransition=replayPath?(event,before,actual)=>{
    capture??=new StoryCapture(replayPath,{body:event.body,initialMemory:before,mind:'small-jobs-product'});
    if(!isDeepStrictEqual(capture.advance(event),actual)){capture.invalidate();throw Error('product transfer capture binding mismatch');}
  }:undefined;
  const run=async signal=>{
    const dir=fs.mkdtempSync(path.join(tmpdir(),'product-transfer-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
    cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;if(passed&&process.env.CRAFTMAX_KEEP_TRANSFER_TRACE!=='1')fs.rmSync(dir,{recursive:true,force:true});else console.error(`transfer trace retained: ${trace}`);});process.env.CRAFTMAX_KIT_TRACE=trace;
    const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
    const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE??path.join(homedir(),'.cache/craftmax/server'),'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
    assert(f.data.capabilities.ops.includes('mc.give'),'required owner-transfer capability missing');
    const collect=story.id==='US-OWN-07',item=collect?'minecraft:oak_log':'minecraft:cobblestone',count=collect?3:16;
    await f.r.run('clear Owner');await until(()=>f.o.bot.inventory.items().length===0);
    await f.r.run('kill @e[type=minecraft:item,x=-24,y=60,z=-24,dx=48,dy=40,dz=48]');
    const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'TransferWitness',signal});cleanup.push(()=>witness.quit());
    await f.r.run('gamemode creative TransferWitness');await f.r.run('tp TransferWitness -3 78 -3');
    const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
    const cells=[2,3,4].map(x=>({x,y:78,z:0})),outside={x:8,y:78,z:0};
    if(collect) {
      for(const p of [...cells,outside]){await f.r.run(`setblock ${p.x} ${p.y} ${p.z} oak_log`);await blockViews(f,p,item);}
    } else await setHand(f,item,count);
    const before=await ownerInventory(f.r);assert.deepEqual(before,[]);
    const host=await f.session.createSmallJobsHost(f.body,{observeTransition,claim:[{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}}]});
    const job={id:'product-owner-transfer',kind:collect?'collect':'give',params:collect?{block:item,count:16}:{item,count}};
    assert.equal(host.start(job).disposition,'admitted');
    await until(()=>{signal.throwIfAborted();return host.snapshot().job?.status==='done';},120000);
    assert.equal(host.start(job).disposition,'suppressed','typed admission replay must not transfer again');
    await until(()=>f.o.bot.inventory.items().filter(s=>s.name===item.slice(10)).reduce((n,s)=>n+s.count,0)===count);
    await handViews(f,null);
    const after=await ownerInventory(f.r);assert.equal(after.reduce((n,s)=>n+(s.item===item?s.count:0),0),count);assert(after.every(s=>s.item===item));
    if(collect) {
      const text='I collected 3 of 16 oak_log. That is all I could collect from the visible blocks in your claim.';
      await until(()=>messages.includes(`${f.data.name}: ${text}`));
      for(const p of cells)await blockViews(f,p,'minecraft:air');await blockViews(f,outside,item);
    }
    // Completion enables idle follow. Revoke the controller before the physical
    // stop so its cancelled/deadline follow receipt cannot renew during grading.
    host.close();
    await f.session.act('mc.stop',f.body,{},10);
    await until(()=>{
      const log=rows(trace),audit=rows(auditFile).slice(baseline);
      return log.filter(r=>r.direction==='out'&&r.message.params?.body===f.body).every(s=>
        log.some(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result)&&audit.some(r=>(r.id??r.action?.id)===s.message.id));
    });await sleep(100);
    const all=rows(trace),sent=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),gives=sent.filter(r=>r.message.method==='mc.give');
    assert.equal(gives.length,1);assert.deepEqual(gives[0].message.params.args,{item,count});
    const audit=rows(auditFile).slice(baseline);
    for(const s of sent){const received=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),record=audit.filter(r=>(r.id??r.action?.id)===s.message.id);assert.equal(received.length,1);assert.equal(record.length,1);assert.deepEqual(record[0].result,received[0].message.result);}
    const wanted=collect?['I collected 3 of 16 oak_log. That is all I could collect from the visible blocks in your claim.']:[];
    const text=sent.filter(r=>r.message.method==='mc.reply');assert.deepEqual(text.map(r=>r.message.params.args.text),wanted);
    assert.deepEqual(messages.filter(s=>s.startsWith(`${f.data.name}: `)),wanted.map(s=>`${f.data.name}: ${s}`));
    assert.deepEqual(foreign.filter(s=>s.startsWith(`${f.data.name}: `)),[]);
    for(const frame of text){const result=all.find(r=>r.direction==='in'&&r.message.id===frame.message.id&&r.message.result).message.result;assert.equal(result.code,'shown');assert.equal(result.evidence.shown,frame.message.params.args.text);assert.ok(frame.message.params.args.text.length<=f.c.hello.limits.reply_chars[dataClass]);}
    assert.equal(witness.lastError,null);
    const receipt=all.find(r=>r.direction==='in'&&r.message.id===gives[0].message.id&&r.message.result).message.result;
    assert.equal(receipt.status,'done');assert.equal(receipt.code,'given');assert.equal(receipt.evidence.given,count);assert.equal(receipt.evidence.item,item);
    assert(sent.every(r=>['mc.query','mc.goto','mc.dig','mc.give','mc.reply','mc.follow','mc.stop'].includes(r.message.method)));
    assert.match(await f.r.run('execute if entity @e[type=minecraft:item,x=-24,y=60,z=-24,dx=48,dy=40,dz=48]'),/Test failed/);await until(()=>f.o.entities('item').length===0);
    assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);
    const views=productTransferExpectations(story.id);views.wire.giveActions=gives.length;views.owner.observedInventory=after;passed=true;return views;
  };
  return {async collect(step,{signal}){if(closed)throw Error('transfer story closed');preparation??=run(signal);return (await preparation)[step.view];},async close(){closed=true;try{await preparation;}catch{}const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
    try{capture?.finish();}catch(e){errors.push(e);}
    if(errors.length)throw new AggregateError(errors,'transfer cleanup/capture failed');
  },replay:()=>capture?.info()??(replayPath?{status:'incomplete'}:undefined)};
}
