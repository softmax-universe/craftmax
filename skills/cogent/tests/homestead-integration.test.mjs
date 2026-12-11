import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPolicy } from '../policy.mjs';
import { retrieveSkills } from '../skill-index.mjs';
import { skillRequirements } from '../capabilities.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';

for (const [skill, phrase] of [['farm-and-replant','farm and replant'],['fell-and-replant','fell and replant']]) {
  test(`${skill}: retrieval requires every action capability`,()=>{
    const advertisedOps=skillRequirements(skill);
    assert.equal(retrieveSkills(phrase,{advertisedOps})[0].id,skill);
    for (const op of advertisedOps) assert.equal(retrieveSkills(phrase,{advertisedOps:advertisedOps.filter(x=>x!==op)}).some(e=>e.id===skill),false,op);
  });
  test(`${skill}: real policy authorizes the whole command, executes and never replays completed ID`,async t=>{
    const dir=await mkdtemp(join(tmpdir(),'homestead-policy-'));t.after(()=>rm(dir,{recursive:true,force:true}));
    const taskFile=join(dir,'task.json'), io=new SurvivalAide();io.blocks.clear();io.items['minecraft:wooden_hoe']=1;
    if(skill==='fell-and-replant') {
      for(const [key,name] of [['2,63,0','dirt'],['2,64,0','oak_log'],['2,65,0','oak_log'],['3,65,0','oak_leaves']]) io.blocks.set(key,`minecraft:${name}`);
      io.items['minecraft:oak_sapling']=1;
      const act=io.act.bind(io);
      io.act=async (name,payload,app)=>{
        if(name!==fullConfig.operations['mc.dig']) return act(name,payload,app);
        io.calls.push({method:'act',name,payload,app});
        const a=payload.args,k=`${a.x},${a.y},${a.z}`,from=io.blocks.get(k);
        assert.equal(from,a.expectedBlock);io.blocks.set(k,'minecraft:air');io.items[from]=(io.items[from]||0)+1;
        return {status:'done',code:'broken',note:'',evidence:{changed:[{pos:{x:a.x,y:a.y,z:a.z},from,to:'minecraft:air'}],held:null}};
      };
    }
    await writeFile(taskFile,JSON.stringify({id:'upkeep',text:phrase,requester:fullConfig.owner}));
    const options={io,config:{...fullConfig,intervalMs:1},taskFile,dataDir:join(dir,'data'),synthesizedDir:join(dir,'skills'),once:true,provider:()=>{throw Error('must not synthesize');}};
    const result=await runPolicy(options);assert.equal(result.done,true,JSON.stringify(result));
    assert.ok(io.calls.some(c=>c.method==='act'));
    const count=io.calls.filter(c=>c.method==='act').length;
    assert.equal((await runPolicy(options)).done,true);assert.equal(io.calls.filter(c=>c.method==='act').length,count);
  });
  test(`${skill}: conjunction exemption never authorizes negative or compound prose`,async t=>{
    const dir=await mkdtemp(join(tmpdir(),'homestead-refuse-'));t.after(()=>rm(dir,{recursive:true,force:true}));
    const taskFile=join(dir,'task.json');
    for(const text of [`do not ${phrase}`,`${phrase} and gather wood`,`${phrase}; eat`,`${phrase} then eat`,`${phrase} without replanting`,`${phrase}?`]) {
      const io=new SurvivalAide();let generated=0;
      await writeFile(taskFile,JSON.stringify({id:'refuse',text,requester:fullConfig.owner}));
      await assert.rejects(runPolicy({io,config:fullConfig,taskFile,dataDir:join(dir,'data'),synthesizedDir:join(dir,'skills'),once:true,provider:()=>{generated++;}}),/control|malformed/);
      assert.equal(generated,0);assert.equal(io.calls.some(c=>c.method==='act'),false);
    }
  });
}
