// Literal storage memory acceptance: real owner chat/ray, fresh OS process, actual haul.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fixture,until,sleep} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {blockViews,handViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerInstruction} from '../../minds/instructions/index.js';
import {storageProcess} from '../../minds/test-support/storage-process.mjs';

test('T-MIND-memory: later-session put it in storage delivers into remembered chest, three views',{skip:process.env.CRAFTMAX_STORAGE_PAPER!=='1',timeout:120000},async t=>{
  const f=await fixture(t),source={x:-4,y:78,z:0},destination={x:4,y:78,z:0};
  const root=await mkdtemp(join(tmpdir(),'storage-paper-'));t.after(()=>rm(root,{recursive:true,force:true}));
  for(const p of [source,destination]){
    await f.r.run(`setblock ${xyz(p)} chest`);await blockViews(f,p,'minecraft:chest');
  }
  await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"minecraft:stone",count:3}]}`);
  await ownerChest(f,source,[{slot:0,item:'minecraft:stone',count:3}]);await ownerChest(f,destination,[]);
  const context={claim:{min:{x:-8,y:70,z:-8},max:{x:7,y:90,z:7}},capabilities:['haul']};
  async function heard(p,line,id){
    // ownerChest waits for a fresh teleport confirmation before opening the view.
    await ownerChest(f,p,p===source?[{slot:0,item:'minecraft:stone',count:3}]:[]);
    const V=f.o.bot.entity.position.constructor;
    await f.o.bot.lookAt(new V(p.x+.5,p.y+.5,p.z+.5),true);await sleep(200);
    f.o.bot.chat(`/msg Pip ${line}`);
    const frame=await f.c.next(m=>m.method==='mc.heard'&&m.params.data.text===line);
    assert.deepEqual(frame.params.data.looking_at,{...p,block:'minecraft:chest'});
    return ownerInstruction(frame,id);
  }
  const firstEvent=await heard(destination,"that's my storage chest",'storage:first:1');
  const first=await storageProcess({root,owner:firstEvent.payload.player,context,event:firstEvent,reply:{type:'remember',name:'storage'}},()=>{throw Error('unexpected action');});
  assert.deepEqual(first.outcome,{type:'remembered',name:'storage'});
  const secondEvent=await heard(source,'put it in storage','storage:second:1');
  const actions=[],receipts=[];
  const second=await storageProcess({root,owner:secondEvent.payload.player,context,event:secondEvent,reply:{type:'haul',name:'storage'}},async a=>{
    actions.push(a);
    const res=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id});
    assert.equal(res.result.status,'done',JSON.stringify(res));receipts.push(res.result);
    return {kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:res.result};
  });
  assert.notEqual(first.pid,second.pid);assert.equal(second.core.job.status,'done');assert.equal(second.core.job.moved,3);
  assert.equal(actions.filter(a=>a.kind==='mc.reply'&&a.payload.text.includes('?')).length,0);
  assert.equal(receipts.find(r=>r.code==='stored').evidence.count,3);
  await ownerChest(f,source,[]);await ownerChest(f,destination,[{slot:0,item:'minecraft:stone',count:3}]);
  assert.match(await f.r.run(`data get block ${xyz(destination)} Items[{Slot:0b}].count`),/3/);
  assert.match(await f.r.run(`data get block ${xyz(source)} Items`),/\[\]/);
  await handViews(f,null);assert.deepEqual(f.c.violations,[]);
  t.diagnostic('two distinct runtime processes; actual mc.heard rays; stored3/3; source0/hand0; questions0; wire/owner/RCON agree; recorded replies only');
});
