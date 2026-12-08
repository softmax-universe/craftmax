// Fault-injected OS children exercise actual private IPC, not WASM acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeBody} from './body.mjs';
import {VillageSupervisor,VILLAGERS} from './supervisor.mjs';
import {endpoint} from '../../../connector/test/endpoint.mjs';
async function fixture(t,mode) {
  const dir=await mkdtemp(join(tmpdir(),'village-shutdown-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const script=join(dir,'child.cjs');
  await writeFile(script,`const readline=require('node:readline'),crypto=require('node:crypto');
const args=process.argv.slice(2),alias=args[1]||'tavi';
const send=v=>console.log(JSON.stringify(v));
send({ready:true,config:{alias:'coglet:'+alias,body:args[2],target:args[3],route:args[8],coglet:'coglet:'+crypto.randomBytes(32).toString('hex'),executor:'coglet:'+crypto.randomBytes(32).toString('hex')}});
readline.createInterface({input:process.stdin}).on('line',line=>{const q=JSON.parse(line);
if(q.op==='clock')send({logical_time_us:1});
else if(q.op==='shutdown'){
if(${JSON.stringify(mode)}==='refuse')send({stopped:false});
else if(${JSON.stringify(mode)}==='timeout')setInterval(()=>{},1000);
else {send({stopped:true});setTimeout(()=>process.exit(${mode==='exit7'?7:0}),10);}
}});`);
  return {dir,script};
}
for(const mode of ['clean','exit7','refuse','timeout'])test(`native shutdown ${mode} is reported honestly`,async t=>{
  const {script}=await fixture(t,mode),losses=[];
  const body=await NativeBody.start({binary:process.execPath,args:[script],timeoutMs:500,onLoss:e=>losses.push(e.message)});
  const closing=body.close();assert.equal(body.close(),closing,'one shutdown exchange');
  if(mode==='clean'){assert.deepEqual(await closing,{code:0,signal:null});assert.deepEqual(losses,[]);}
  else {await assert.rejects(closing,/native body/);assert.equal(losses.length,1);await assert.rejects(body.close(),/native body/);}
});
test('five acknowledged nonzero child exits survive the supervisor physical fence',async t=>{
  const {dir,script}=await fixture(t,'exit7');
  const wrapper=join(dir,'child');
  await writeFile(wrapper,`#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`,{mode:0o700});
  const e=await endpoint(t,{bodies:[]});
  const supervisor=await VillageSupervisor.start({binary:wrapper,wasm:'fixture',sourceArchive:'fixture',recipe:'fixture',policy:'fixture',stateDirectory:join(dir,'state'),textRoot:join(dir,'text'),route:'fixture',
    endpoint:e.config,observations:{attach:()=>()=>{},snapshot:()=>null},model:async()=>null,
    villagers:VILLAGERS.map(alias=>({alias,body:'h_'+alias,target:'fixture',persona:alias}))});
  await supervisor.close();
  assert.equal(supervisor.active,false);
  assert.match(supervisor.fault?.message??'',/native body/);
});
