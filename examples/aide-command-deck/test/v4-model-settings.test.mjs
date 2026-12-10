// Opt-in real pinned harness; Pi/bwrap transport is doubled, no inference or Paper.
import {readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {Sidecar} from '../sidecar.mjs';
import {modelSettings} from '../model-settings.mjs';
const harness=process.env.AIDE2_HARNESS_V4 && resolve(process.env.AIDE2_HARNESS_V4);
test('real v4 Speaker replacement and next Factory builder consume selected models', {skip:!harness,timeout:30000},async t=>{
const saved={...process.env};
const {workspace}=await import(harness+'/controller/test/workspace.mjs');
const {Controller}=await import(harness+'/controller/controller.ts');
assert.equal(typeof Controller.prototype.reload,'function','Harness must support Registry reload');
const directory=workspace(['memory','factory','speaker','message-router'],{asker:{entrypoint:'asker.mjs',mode:'daemon',publishes:['task.create','task.get','task.update'],subscribes:['test.ask']}});
const path=join(directory,'registry.json'),log=join(directory,'launches.jsonl'),config=join(directory,'models.json');
writeFileSync(config,'{}');
let registry=JSON.parse(readFileSync(path));
for (const record of [registry.speaker,registry.factory.members.builder]) record.environment.push('NODE_OPTIONS','SPEAKER_TEST_LAUNCHES');
writeFileSync(path,JSON.stringify(registry));
process.env.NODE_OPTIONS='--import='+harness+'/controller/test/speaker-spawn.mjs';
process.env.SPEAKER_TEST_LAUNCHES=log;
process.env.AIDE_SPEAKER_MODEL_CONFIG=config;
process.env.AIDE_BUILDER_MODEL_CONFIG=config;
const initial={speaker_model:'fixture/old-speaker',factory_model:'fixture/old-builder',speaker_thinking:'off'};
const next={speaker_model:'fixture/new-speaker',factory_model:'fixture/new-builder',speaker_thinking:'medium'};
const sidecar=new Sidecar(),events=[];let runtime;
const settings=modelSettings({directory,env:{AIDE_SPEAKER_MODEL:initial.speaker_model,AIDE_PI_MODEL:initial.factory_model,AIDE_SPEAKER_THINKING:initial.speaker_thinking},sidecar,controller:()=>runtime});
const launches=()=>existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const wait=async f=>{const end=Date.now()+15000;while(!await f()){if(Date.now()>end)throw Error('Timeout: '+f);await new Promise(r=>setTimeout(r,20));}};
const send=()=>runtime.call('speaker',{id:randomUUID(),type:'message',origin:{author:'user',conversation_id:'model-probe'},metadata:{source:'user'},messages:[{role:'user',content:'[]'}],conversation_ids:['model-probe'],task_ids:[]},'message-router');
const ask=async(type,params)=>(await runtime.request({id:randomUUID(),type:'test.ask',params:{type,params}})).result['factory/orchestrator'];
try {
 runtime=new Controller(directory,e=>{events.push(e);settings.observe(e);});
 const beforePid=runtime.daemons.get('speaker').process.pid;
 await send();await wait(()=>launches().length===1 && events.some(e=>e.name==='speaker'&&e.event?.type==='chat.state'&&e.event.params.busy===false));
 const orchestratorPid=runtime.daemons.get('factory/orchestrator').process.pid;
 await settings.apply(next);
 const afterPid=runtime.daemons.get('speaker').process.pid;
 await send();await wait(()=>launches().length===2);
 const task=await ask('task.create',{title:'Model probe',description:'deterministic launcher observation'});
 await wait(()=>launches().length>=3);
 const all=launches();
 const summaries=all.map(a=>({model:a[a.indexOf('--model')+1],thinking:a.includes('--thinking')?a[a.indexOf('--thinking')+1]:null}));
 assert.deepEqual(summaries.slice(0,2),[{model:initial.speaker_model,thinking:'off'},{model:next.speaker_model,thinking:'medium'}]);
 assert.ok(summaries.some(a=>a.model===next.factory_model));assert.notEqual(beforePid,afterPid);assert.equal(runtime.daemons.get('factory/orchestrator').process.pid,orchestratorPid);
 assert.equal(sidecar.snapshot().status.factory_model,next.factory_model);
 assert.equal(sidecar.snapshot().status.speaker_model,next.speaker_model);
 t.diagnostic(JSON.stringify({launches:summaries,speakerReplaced:beforePid!==afterPid,orchestratorPreserved:true}));
} finally {
 runtime?.stop();settings.close();sidecar.close();
 for(const key of Object.keys(process.env))if(!(key in saved))delete process.env[key];
 Object.assign(process.env,saved);
 await new Promise(r=>setTimeout(r,500));rmSync(directory,{recursive:true,force:true});
}
});