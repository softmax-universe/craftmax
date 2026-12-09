// Actual product backend startup/AIDE2 round-trip, not Paper world acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
const source=process.env.PRODUCT_TEST_SOURCE;
const pin='a95c88151e4b7ad1cbe33f611f37be59cb43a2a1';
const until=async fn=>{const end=Date.now()+10000;while(!fn()){if(Date.now()>end)throw Error('timeout');await new Promise(r=>setTimeout(r,10));}};
for(const terminal of ['kill','eof','receipt'])test(`product boots on AIDE2, preserves exact action/receipt and stops on ${terminal}`,{skip:!source,timeout:30000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'product-aide2-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const state=join(dir,'state'),run=join(dir,'run'),general=join(state,'backend/data/general');mkdirSync(general,{recursive:true});mkdirSync(run);
 const body='h_7f3a9c2e',owner='p_19c2b04d',coglet='coglet:'+'1'.repeat(64),surface='surface:'+'2'.repeat(64);
 const config={state,backend:{revision:pin},surface,binding:{body,owner,coglet,events:['body.appeared','mc.state','body.gone'],operations:['mc.stop','mc.goto','mc.dig','mc.place','mc.reply']},servers:[{id:'test'}],limits:{actionDeadlineUs:2000000,grantUs:60000000},recordedModel:{url:'http://127.0.0.1:1',tokenFile:join(dir,'token')}};
 writeFileSync(config.recordedModel.tokenFile,'fixture-only');writeFileSync(join(dir,'config.json'),JSON.stringify(config));
 const job={id:'move-1',kind:'move-block',params:{from:{x:0,y:64,z:0},to:{x:1,y:64,z:0},block:'minecraft:stone'}};
 const {createHash}=await import('node:crypto');const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'):JSON.stringify(v);
 writeFileSync(join(general,'job.json'),JSON.stringify({job,goalHash:createHash('sha256').update(canonical(job)).digest('hex'),actions:[],status:'admitted',authorization:{grantEpoch:1}}));
 const child=spawn(process.execPath,['connector/runtime/product/backend.mjs',join(dir,'config.json')],{env:{...process.env,PRODUCT_BACKEND_SOURCE:resolve(source),PRODUCT_RUN_ROOT:run},stdio:['pipe','pipe','pipe']});
 let stderr='';child.stderr.on('data',x=>stderr+=x);const frames=[];createInterface({input:child.stdout}).on('line',line=>frames.push(JSON.parse(line)));
 t.after(()=>child.kill('SIGKILL'));
 await until(()=>frames.length||child.exitCode!==null);assert.equal(child.exitCode,null,stderr);assert.equal(frames[0].product,'ready');assert.equal(frames[0].aideVersion,'2');
 const appeared=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message.params.data;
 child.stdin.write(JSON.stringify({type:'event',body:{source:surface,kind:'body.appeared',seq:1,logical_time:Number(process.hrtime.bigint()/1000n),payload:appeared,correlation_id:'fixture'}})+'\n');
 await until(()=>frames.length>1||child.exitCode!==null);assert.equal(child.exitCode,null,stderr);
 const request=frames[1],journal=JSON.parse(readFileSync(join(general,'job.json')));
 assert.deepEqual(request.wire,journal.actions[0].wire);assert.equal(request.wire.action.capability,'mc.stop');assert.equal(request.wire.grant_epoch,1);
 const db=new DatabaseSync(join(state,'backend/data/aide-interface/aide.sqlite'),{readOnly:true});
 const rows=db.prepare('SELECT method FROM frontend_requests').all();assert.ok(rows.some(r=>r.method==='act'));db.close();
 if(terminal==='receipt'){
  const a=request.wire.action,outcome={id:a.id,correlation_id:a.correlation_id,status:'succeeded',result:{source:'adapter',result:{status:'done',code:'stopped'}}};
  child.stdin.write(JSON.stringify({id:request.id,result:outcome})+'\n');
  await until(()=>JSON.parse(readFileSync(join(general,'job.json'))).actions[0].status==='succeeded');
  assert.deepEqual(JSON.parse(readFileSync(join(general,'job.json'))).actions[0].outcome,outcome);
 }
 if(terminal==='kill')child.stdin.write(JSON.stringify({type:'kill',body:{reason:'fixture'}})+'\n');else if(terminal==='eof')child.stdin.end();
 const [code]=await once(child,'exit');assert.equal(code,terminal==='eof'?0:1,stderr);
 assert.equal(frames.length,2,'no replay or later action after revocation');
});
