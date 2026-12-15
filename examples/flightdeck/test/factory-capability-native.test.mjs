// Real compiled generic Factory + SQLite/WAL + sandbox; provider is recorded offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CogletHost } from '../coglet-host.mjs';
import { createModelPort, scriptedBackend } from '../../../minds/model-port/port.js';
import { generateSkill } from '../factory-skills.mjs';
import { minecraftTarget } from '../factory-skills.mjs';
const bin=fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion',import.meta.url));
test('provisioned profile equals the live embedding target',()=>{
 const target=minecraftTarget();
 assert.deepEqual(JSON.parse(readFileSync(new URL('../../coglet-companion/minecraft-target.json',import.meta.url))),target);
 // Include authenticated identities/model, not just the target: the whole policy
 // occupies one Database text cell, whose read limit is 4096 UTF-8 bytes.
 const policy={owner:'coglet:'+'a'.repeat(64),reply_sender:'coglet:'+'e'.repeat(64),model:'minecraft-factory',target};
 assert.ok(Buffer.byteLength(JSON.stringify(policy))<=4096,'provisioned policy must be readable by the generic guest');
});
test('actual generic Factory commits synthesis, immutable reply and retained executable before sandbox trial',{
 skip:!existsSync(bin)&&'build native companion first',timeout:120000,
},async()=>{
 const root=mkdtempSync(join(tmpdir(),'factory-capability-')),state=join(root,'state');
 execFileSync(bin,['--init','--approve-bootstrap',state],{timeout:60000});
 const host=new CogletHost({stateRoot:state,timeoutMs:60000,maxResponseBytes:262144});
 try {
  await host.boot();let calls=0,commits=0;
  const request=host.process.request.bind(host.process);
  host.process.request=async(...args)=>{
   if(args[0].op==='capability' && args[0].reply){
    assert.equal(args[0].request.status,'succeeded','provider success must use the pinned ABI status');
   }
   const result=await request(...args);
   if(args[0].op==='capability'){
    commits+=result.records.length;
    assert.ok(Buffer.byteLength(JSON.stringify(result))<262144);
    for(const record of result.records){
     assert.deepEqual(Object.keys(record).sort(),['llm_requests','logs','record_hash','status']);
     assert.equal(record.status,'committed');assert.match(record.record_hash,/^[a-f0-9]{64}$/);
    }
   }
   return result;
  };
  const port={submitCapability:input=>host.submitCapability(input,{modelPort:createModelPort({backend:scriptedBackend(async message=>{
   calls++;const prompt=JSON.parse(message.prompt);
   assert.equal(prompt.target.runtime_target,'js-sandbox-v1');assert.ok(prompt.target.primitives['mc.follow']);
   assert.match(prompt.goal,/jump/);
   return {outcome:'script',description:'Jump with live state',
    params_schema:{type:'object'},code:'async function run(ctx,params){const p=ctx.state().pos;await ctx.act("mc.goto",{x:Math.round(p.x),y:Math.round(p.y)+2,z:Math.round(p.z),r:1});}'};
  })})})};
  const artifact=await generateSkill(port,'a'.repeat(32),{requested_capability:'jump',user_intent:'jump'}, {},
   {observation_wire_json:JSON.stringify({pos:{x:10,y:70,z:10}})});
  assert.ok(commits>=2);assert.equal(calls,1);assert.equal(artifact.kind,'script');assert.equal(artifact.id,'learned_jump');
  assert.match(artifact.digest,/^sha256:[a-f0-9]{64}$/);
  await host.close();
  const reopened=new CogletHost({stateRoot:state,timeoutMs:60000});
  try { assert.equal((await reopened.boot()).state,'ready'); } finally {await reopened.close();}
 } finally {await host.close();rmSync(root,{recursive:true,force:true});}
});