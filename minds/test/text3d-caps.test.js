import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {textTo3D,admitPrompt,MODELS} from '../text3d/index.js';
import {createReplicateProvider} from '../text3d/replicate.js';
const policy={data_class:'adult',mode:'blocklist-moderation',reply_chars:{adult:200,minor:200}};
const glb=await readFile(new URL('../../evals/creative-import/fixtures/painted-cube.glb',import.meta.url));
function fixture(failPrimary=false){
  const calls=[];
  return {calls,name:'recorded',submit:async r=>{calls.push(r);return {id:String(calls.length)};},
    poll:async id=>id==='1'?{status:'succeeded',output:['https://replicate.delivery/cow.png']}:
      failPrimary&&id==='2'?{status:'failed'}:{status:'succeeded',output:id==='3'?{mesh:'https://replicate.delivery/cow.glb'}:{model_file:'https://replicate.delivery/cow.glb'}},
    download:async()=>glb};
}
test('adapter refuses missing, nonfinite and expired download deadlines without I/O',async()=>{
  let calls=0;
  const provider=createReplicateProvider({token:'recorded-token',now:()=>100,fetch:async()=>{calls++;throw Error('unexpected I/O');}});
  for(const deadlineAt of [undefined,NaN,Infinity]) {
    await assert.rejects(provider.poll('abcdefgh',deadlineAt),{code:'bad_args'});
    await assert.rejects(provider.download('https://replicate.delivery/cow.glb',{maxBytes:1024,deadlineAt}),{code:'bad_args'});
  }
  await assert.rejects(provider.download('https://replicate.delivery/cow.glb',{maxBytes:1024,deadlineAt:99}),{code:'deadline'});
  assert.equal(calls,0);
});
test('poll failures cancel billed work and preserve the original error',async()=>{
  for(const failure of ['network','http','abort']) {
    const calls=[];
    const provider=createReplicateProvider({token:'recorded-token',fetch:async(url,options)=>{
      calls.push({url,options});
      if(url.endsWith('/cancel'))throw Error('cancel unavailable');
      if(failure==='http')return new Response('',{status:503});
      if(failure==='abort')return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
      throw Error('network unavailable');
    }});
    await assert.rejects(provider.poll('abcdefgh',Date.now()+(failure==='abort'?20:10000)),{code:failure==='http'?'http_503':failure==='abort'?'deadline':'network'});
    assert.equal(calls.length,2);
    assert.equal(calls[1].url,'https://api.replicate.com/v1/predictions/abcdefgh/cancel');
    assert.equal(calls[1].options.method,'POST');
    assert.notEqual(calls[1].options.signal,calls[0].options.signal);
  }
});
const args=provider=>({prompt:'a small cow',policy,provider,size:[8,8,8]});
test('cost cap refuses next submission; failed primary is charged before fallback',async()=>{
  const provider=fixture(true),log=[];
  await assert.rejects(textTo3D({...args(provider),caps:{maxUsd:0.06},log:e=>log.push(e)}),{code:'cost_cap'});
  assert.equal(provider.calls.length,2);assert.equal(log.length,2);
  assert.equal(log[1].status,'provider_failed');assert.equal(log[1].estimatedUsd,0.05);
  const fallback=fixture(true),result=await textTo3D(args(fallback));
  assert.equal(result.model,MODELS.fallback.model);assert.equal(result.cost.estimatedUsd,0.153);
  assert.equal(fallback.calls[2].version,MODELS.fallback.version);
});
test('minor prompt filter runs before any hosted call and strips no identity into inputs',async()=>{
  const provider=fixture();
  await assert.rejects(textTo3D({...args(provider),policy:{...policy,data_class:'minor'}}),{code:'prompt_filtered'});
  assert.equal(provider.calls.length,0);
  await assert.rejects(textTo3D({...args(provider),prompt:'a statue of Alice',identities:['Alice']}),{code:'prompt_identity'});
  assert.equal(provider.calls.length,0);
  assert.throws(()=>admitPrompt('a cow\nsecret',policy),{code:'bad_prompt'});
  await textTo3D({...args(provider),owner:'private-owner',chat:'private-chat'});
  assert.ok(!JSON.stringify(provider.calls).includes('private-'));
  assert.deepEqual(Object.keys(provider.calls[0].input).sort(),['aspect_ratio','disable_safety_checker','go_fast','num_outputs','output_format','prompt','seed']);
});
test('deadline, size cap and invalid GLB stop before importer',async()=>{
  const provider=fixture();let clock=0;
  provider.poll=async()=>{clock=100;return {status:'succeeded',output:['https://replicate.delivery/cow.png']};};
  await assert.rejects(textTo3D({...args(provider),now:()=>clock,caps:{maxMs:50}}),{code:'deadline'});
  assert.equal(provider.calls.length,1);
  await assert.rejects(textTo3D({...args(fixture()),caps:{maxGlbBytes:20}}),{code:'size_cap'});
  await assert.rejects(textTo3D({...args(fixture()),provider:{...fixture(),download:async()=>Buffer.alloc(24)}}),{code:'bad_glb'});
});
test('size cap cancels response; delivery URLs refuse credentials and ports',async()=>{
  let cancelled=false;
  const provider=createReplicateProvider({token:'recorded-token',fetch:async()=>({ok:true,headers:new Headers({'content-length':'999'}),body:{cancel:async()=>{cancelled=true;}}})});
  await assert.rejects(provider.download('https://replicate.delivery/a.glb',{maxBytes:10,deadlineAt:Date.now()+5000}),{code:'size_cap'});
  assert.ok(cancelled);
  for(const url of ['https://replicate.delivery:8443/a.glb','https://u:p@replicate.delivery/a.glb'])await assert.rejects(provider.download(url,{maxBytes:10,deadlineAt:Date.now()+5000}),{code:'bad_url'});
});
test('HTTP adapter uses pinned request, bounded recorded poll and credential-free delivery',async()=>{
  const calls=[];let n=0;
  const provider=createReplicateProvider({token:'recorded-token',sleep:async()=>{},fetch:async(url,options)=>{
    calls.push({url,options});
    if(url.includes('replicate.delivery'))return new Response(glb);
    n++;return Response.json({id:'abcdefgh',status:n===1?'starting':'succeeded',output:{model_file:'https://replicate.delivery/cow.glb'},metrics:{predict_time:2}});
  }});
  const sub=await provider.submit({version:MODELS.primary.version,input:{images:['https://replicate.delivery/cow.png']}},Date.now()+10000);
  assert.equal((await provider.poll(sub.id,Date.now()+10000)).status,'succeeded');
  assert.deepEqual(await provider.download('https://replicate.delivery/cow.glb',{maxBytes:glb.length,deadlineAt:Date.now()+10000}),glb);
  assert.equal(calls[0].options.redirect,'error');assert.ok(calls[0].options.headers['user-agent']);
  assert.equal(calls[2].options.headers.authorization,undefined);
  await assert.rejects(provider.download('https://example.org/model.glb',{maxBytes:100,deadlineAt:Date.now()+10000}),{code:'bad_url'});
});
test('time cap is rechecked after download and after import',async()=>{
  const {mkdtempSync,readdirSync,existsSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  for(const afterImport of [false,true]) {
    const tmp=mkdtempSync(tmpdir()+'/t3d-cap-');let t=1000;
    const provider={...fixture(),download:async()=>{if(!afterImport)t+=100000;return glb;}};
    // The clock jumps once the importer's temp GLB exists (i.e. during/after import).
    const now=()=>{if(afterImport&&readdirSync(tmp).some(d=>existsSync(tmp+'/'+d+'/model.glb')))t+=100000;return t;};
    await assert.rejects(textTo3D({...args(provider),caps:{maxMs:50000},now,tmp}),{code:'deadline'});
  }
});
