import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once,EventEmitter} from 'node:events';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
import {modelSettings,validateSettings} from '../model-settings.mjs';

const initial={speaker_model:'vendor/speaker',factory_model:'vendor/builder',speaker_thinking:'off'};
const next={speaker_model:'other/speaker',factory_model:'other/builder',speaker_thinking:'medium'};
function fixture(t) {
  const directory=mkdtempSync(join(tmpdir(),'deck-settings-')),path=join(directory,'registry.json');
  const registry={speaker:{environment:['PATH'],entrypoint:'speaker'},factory:{config:{keep:'memory'},members:{builder:{environment:['PATH']},orchestrator:{keep:true}}}};
  writeFileSync(path,JSON.stringify(registry));
  const sidecar=new Sidecar(),registrations=[];let reloads=0,mode='accept',settings;
  const runtime={reload(){registrations.push(JSON.parse(readFileSync(path,'utf8')));reloads++;if(mode==='throw')throw Error('reload failed');if(['accept','starting'].includes(mode))settings.observe({kind:'coglet.status',name:'speaker',health:'running'});if(mode==='accept')settings.observe({kind:'event',name:'controller',event:{type:'coglet.started',params:{coglet:'speaker'}}});}};
  settings=modelSettings({directory,env:{AIDE_SPEAKER_MODEL:initial.speaker_model,AIDE_PI_MODEL:initial.factory_model,AIDE_SPEAKER_THINKING:initial.speaker_thinking},sidecar,controller:()=>runtime});
  t.after(()=>{settings.close();sidecar.close();rmSync(directory,{recursive:true,force:true});});
  return {settings,sidecar,path,registry,registrations,runtime,reloads:()=>reloads,mode:value=>{mode=value;}};
}
test('settings validate both models and thinking, trim model whitespace and reject malformed input',()=>{
  assert.deepEqual(validateSettings({...initial,speaker_model:' vendor/speaker '}),initial);
  for(const value of [null,[],{},'model',...['', ' ',4,'a\nb','vendor/\ud800model','vendor/\udc00model','x'.repeat(513)].flatMap(model=>[{...initial,speaker_model:model},{...initial,factory_model:model}]),...['high','',null,4].map(speaker_thinking=>({...initial,speaker_thinking}))])assert.throws(()=>validateSettings(value));
  assert.equal(validateSettings({...initial,speaker_model:'vendor/🚀'}).speaker_model,'vendor/🚀');
});
test('apply updates child env, registry identity and live SSE status, preserving unrelated config',async t=>{
  const f=fixture(t),res=new EventEmitter(),frames=[];
  res.writeHead=()=>{};res.write=frame=>{frames.push(frame);return true;};res.end=()=>res.emit('close');res.writableLength=0;
  f.sidecar.stream({},res);
  assert.deepEqual(f.settings.get(),initial);assert.deepEqual(await f.settings.apply(next),next);
  assert.equal(process.env.AIDE_SPEAKER_MODEL,next.speaker_model);assert.equal(process.env.AIDE_PI_MODEL,next.factory_model);assert.equal(process.env.AIDE_SPEAKER_THINKING,'medium');
  const registry=JSON.parse(readFileSync(f.path,'utf8'));
  assert.deepEqual(registry.speaker.command_deck_models,next);
  assert.deepEqual(registry.factory.members.builder.command_deck_models,{factory_model:next.factory_model});
  assert.deepEqual(registry.factory.config,f.registry.factory.config);assert.deepEqual(registry.factory.members.orchestrator,f.registry.factory.members.orchestrator);
  assert.ok(registry.speaker.environment.includes('AIDE_SPEAKER_THINKING'));assert.ok(registry.factory.members.builder.environment.includes('AIDE_PI_MODEL'));
  assert.equal(f.sidecar.snapshot().status.speaker_model,next.speaker_model);
  assert.match(frames.at(-1),/event: state.update/);assert.match(frames.at(-1),/other\/builder/);
  assert.deepEqual(await f.settings.apply(next),next);assert.equal(f.reloads(),1);
  const persisted=modelSettings({directory:join(f.path,'..'),env:{},sidecar:f.sidecar,controller:()=>({})});
  assert.deepEqual(persisted.get(),next);persisted.close();
});
test('busy Speaker threads, calls and builder lifetimes refuse changes without touching disk',async t=>{
  const f=fixture(t),before=readFileSync(f.path,'utf8');
  const blocked=async()=>{await assert.rejects(f.settings.apply(next),/Wait for/);assert.equal(readFileSync(f.path,'utf8'),before);};
  f.sidecar.view.status.busy=true;await blocked();f.sidecar.view.status.busy=false;
  f.settings.observe({kind:'event',name:'speaker',event:{type:'chat.state',params:{thread:'not-the-deck',busy:true}}});await blocked();
  f.settings.observe({kind:'event',name:'speaker',event:{type:'chat.state',params:{thread:'not-the-deck',busy:false}}});
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'one'});await blocked();f.settings.observe({kind:'call.result',name:'speaker',call_id:'one'});
  f.settings.observe({kind:'coglet.status',name:'factory/builder/task',health:'running'});await blocked();f.settings.observe({kind:'coglet.status',name:'factory/builder/task',health:'stopped'});
  f.sidecar.view.tasks=[{status:'pending'}];await blocked();f.sidecar.view.tasks=[];
  assert.deepEqual(await f.settings.apply(next),next);
});
test('unqualified reload restoration rolls back disk and env but fences further changes',async t=>{
  for(const mode of ['silent','throw']) {
    const f=fixture(t);
    f.mode(mode);await assert.rejects(f.settings.apply(next),/restart Speaker|reload failed/);
    assert.deepEqual(f.settings.get(),initial);
    const rolledBack=JSON.parse(readFileSync(f.path,'utf8'));
    assert.deepEqual(rolledBack.speaker,f.registry.speaker);
    assert.deepEqual(rolledBack.factory.members.builder.command_deck_models,{factory_model:next.factory_model});
    assert.equal(process.env.AIDE_PI_MODEL,initial.factory_model);assert.equal(f.sidecar.view.status.speaker_model,initial.speaker_model);
    f.mode('accept');await assert.rejects(f.settings.apply(next),/unavailable.*restart/i);
  }
});
test('spawn attempt cannot publish success; qualified startup and failure settle one apply',async t=>{
  const f=fixture(t);f.mode('starting');
  const applying=f.settings.apply(next);
  assert.deepEqual(f.settings.get(),initial);
  await assert.rejects(f.settings.apply(next),/already being applied/);
  const ready={type:'coglet.started',params:{coglet:'speaker'}};
  f.settings.observe({kind:'event',name:'speaker',event:ready});
  assert.deepEqual(f.settings.get(),initial);
  f.settings.observe({kind:'event',name:'controller',event:ready});
  assert.deepEqual(await applying,next);
  const failed=f.settings.apply(initial);
  const rejection=assert.rejects(failed,/failed to start/);
  f.mode('accept');
  f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
  await rejection;assert.deepEqual(f.settings.get(),next);
  assert.deepEqual(JSON.parse(readFileSync(f.path,'utf8')).speaker.command_deck_models,next);
});
test('admission custody closes the send-to-observation gap and fences reload',async t=>{
  const f=fixture(t);
  const refuse=f.settings.admit('queued-turn');
  await assert.rejects(f.settings.apply(next),/Wait for/);
  assert.equal(f.reloads(),0);
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'call',event:{id:'queued-turn'}});
  refuse(); // An error/reply cannot release the active Controller call.
  await assert.rejects(f.settings.apply(next),/Wait for/);
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'call'});
  f.mode('starting');const applying=f.settings.apply(next);
  assert.throws(()=>f.settings.admit('late-turn'),/being applied/);
  f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.started',params:{coglet:'speaker'}}});
  await applying;
});
test('Speaker calls arriving during reload wait through success or rollback',async t=>{
  for(const fails of [false,true]) {
    const f=fixture(t),calls=[];
    f.runtime.call=(name,event)=>{calls.push({name,event,reloads:f.reloads()});return Promise.resolve('done');};
    f.mode('starting');const applying=f.settings.apply(next);
    const result=f.runtime.call('speaker',{id:'late'});
    assert.equal(calls.length,0);
    const completion=fails?assert.rejects(applying,/failed to start/):applying;
    if(fails)f.mode('accept');
    f.settings.observe({kind:'event',name:'controller',event:{type:fails?'coglet.failing':'coglet.started',params:{coglet:'speaker'}}});
    await completion;assert.equal(await result,'done');
    assert.equal(calls.length,1);assert.equal(calls[0].reloads,fails?2:1);
  }
});
test('failed Speaker restoration resolves deferred deliveries with an unavailable Reply, never rejection',async t=>{
  for(const restore of ['silent','throw','failing']) {
    const f=fixture(t),calls=[];
    const originalCall=(name,event)=>{calls.push({name,event});return Promise.resolve({result:'done'});};
    f.runtime.call=originalCall;f.mode('starting');
    const applying=f.settings.apply(next),rejected=assert.rejects(applying,/failed to start/);
    // Controller publication consumes Replies with Promise.all(...).then(...),
    // not rejection handlers. Any rejected delivery fails this Node test too.
    const delivery=Promise.all([f.runtime.call('speaker',{id:'waiting'})]).then(replies=>replies[0]);
    f.mode(restore==='failing'?'starting':restore);
    f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
    await Promise.resolve();
    if(restore==='failing')f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
    await rejected;
    assert.deepEqual(await delivery,{error:{code:-32000,message:'Speaker is unavailable after model settings rollback',data:{code:'unavailable'}}});
    assert.deepEqual(calls,[]);
    assert.equal((await f.runtime.call('speaker',{id:'new-after-failure'})).error?.data?.code,'unavailable');
    assert.throws(()=>f.settings.admit('new-chat'),/unavailable.*restart/i);
    assert.match(f.sidecar.view.status.settings_error,/unavailable.*restart/i);
    assert.deepEqual(f.settings.get(),initial);assert.equal(process.env.AIDE_PI_MODEL,initial.factory_model);
    assert.equal(f.sidecar.view.status.speaker_model,initial.speaker_model);
    f.mode('accept');
    await assert.rejects(f.settings.apply(initial),/unavailable.*restart/i);
    await assert.rejects(f.settings.apply(next),/unavailable.*restart/i);
  }
});
test('registry restoration write failure restores env and refuses deferred Speaker delivery',async t=>{
  const f=fixture(t),calls=[];
  f.runtime.call=(...args)=>{calls.push(args);return Promise.resolve({result:'done'});};
  f.mode('starting');
  const applying=f.settings.apply(next),rejected=assert.rejects(applying);
  const delivery=f.runtime.call('speaker',{id:'waiting'});
  // A real filesystem failure, independent of user permissions (including root).
  rmSync(f.path);mkdirSync(f.path);
  f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
  await rejected;
  assert.equal(process.env.AIDE_SPEAKER_MODEL,initial.speaker_model);
  assert.equal(process.env.AIDE_SPEAKER_THINKING,initial.speaker_thinking);
  assert.equal(process.env.AIDE_PI_MODEL,initial.factory_model);
  assert.equal((await delivery).error?.data?.code,'unavailable');
  assert.deepEqual(calls,[]);assert.deepEqual(f.settings.get(),initial);
  assert.equal(f.sidecar.view.status.speaker_model,initial.speaker_model);
});
test('failed rollback retains accepted selection for restart and recovery fails closed',async t=>{
  const f=fixture(t),directory=join(f.path,'..');f.mode('starting');
  const applying=f.settings.apply(next),rejected=assert.rejects(applying);
  const candidate=readFileSync(f.path,'utf8');
  rmSync(f.path);mkdirSync(f.path);
  f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
  await rejected;
  const reopen=()=>modelSettings({directory,env:{},sidecar:f.sidecar,controller:()=>({})});
  assert.throws(reopen,/EISDIR|ENOTEMPTY/,'cannot trust rejected registry when recovery is unwritable');
  rmSync(f.path,{recursive:true});writeFileSync(f.path,candidate);f.settings.close();
  const recovered=reopen();
  assert.deepEqual(recovered.get(),initial,'restart must restore accepted models, not rejected candidate');
  assert.deepEqual(JSON.parse(readFileSync(f.path,'utf8')).speaker.command_deck_models,initial);
  recovered.close();
});
test('uncertain chat preserves custody with actionable Deck-only recovery and retires on exact event',async t=>{
  const f=fixture(t),settle=f.settings.admit('lost-chat');settle.uncertain();
  await assert.rejects(f.settings.apply(next),/Chat outcome unknown.*restart the Command Deck.*Do not replay chat/);
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'unrelated',event:{id:'other'}});
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'unrelated'});
  await assert.rejects(f.settings.apply(next),/Chat outcome unknown/);
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'actual',event:{id:'lost-chat'}});
  await assert.rejects(f.settings.apply(next),/Wait for/);
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'actual'});
  assert.deepEqual(await f.settings.apply(next),next);
});
for(const alreadyCovered of [false,true])test('uncertain chat ignores late receipts and unrelated watermarks: '+alreadyCovered,async t=>{
  const f=fixture(t),settle=f.settings.admit('uncertain');settle.uncertain();
  const unrelated=seq=>{
    f.settings.observe({kind:'call.start',name:'speaker',call_id:'other',event:{type:'message',id:'other',sequences:{shared:seq}}});
    f.settings.observe({kind:'call.result',name:'speaker',call_id:'other'});
  };
  if(alreadyCovered)unrelated(2);
  settle({thread:'shared',seq:1});
  await assert.rejects(f.settings.apply(next),/Chat outcome unknown/);
  unrelated(3);settle();
  await assert.rejects(f.settings.apply(next),/Chat outcome unknown/);
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'exact',event:{id:'uncertain'}});
  await assert.rejects(f.settings.apply(next),/Wait for/);
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'exact'});
  assert.deepEqual(await f.settings.apply(next),next);
});
test('builders admitted during Speaker startup consume only accepted models through commit or rollback',async t=>{
  for(const fails of [false,true]) {
    const f=fixture(t),launches=[];f.mode('starting');
    // Like Controller child launch, capture the allowlisted env at spawn time.
    const launch=id=>{
      launches.push(process.env.AIDE_PI_MODEL);
      f.settings.observe({kind:'coglet.status',name:'factory/builder/'+id,health:'running'});
    };
    const applying=f.settings.apply(next);
    const completion=fails?assert.rejects(applying,/failed to start/):applying;
    launch('during-startup');
    assert.equal(launches[0],initial.factory_model);
    assert.equal(process.env.AIDE_SPEAKER_MODEL,next.speaker_model);
    assert.deepEqual(f.settings.get(),initial);
    if(fails)f.mode('accept');
    f.settings.observe({kind:'event',name:'controller',event:{type:fails?'coglet.failing':'coglet.started',params:{coglet:'speaker'}}});
    await completion;
    launch('after-settlement');
    assert.deepEqual(launches,[initial.factory_model,fails?initial.factory_model:next.factory_model]);
    assert.deepEqual(f.settings.get(),fails?initial:next);
    assert.equal(f.sidecar.view.status.factory_model,launches[1]);
    assert.equal(f.registrations.length,fails?2:1);
    if(fails)assert.deepEqual(f.registrations[1].factory.members.builder,f.registrations[0].factory.members.builder);
  }
});
test('close during qualified rollback wait tolerates an already removed recovery journal',async t=>{
  const f=fixture(t);f.mode('starting');
  const applying=f.settings.apply(next),rejected=assert.rejects(applying,/failed to start/);
  f.settings.observe({kind:'event',name:'controller',event:{type:'coglet.failing',params:{coglet:'speaker'}}});
  await Promise.resolve();assert.equal(f.reloads(),2);
  assert.doesNotThrow(()=>f.settings.close());
  await rejected;assert.deepEqual(f.settings.get(),initial);
});
test('close fences pending Apply, deferred delivery and late startup success or failure',async t=>{
  for(const type of ['coglet.started','coglet.failing']) {
    const before=Object.fromEntries(['AIDE_SPEAKER_MODEL','AIDE_PI_MODEL','AIDE_SPEAKER_THINKING'].map(key=>[key,process.env[key]]));
    const f=fixture(t),calls=[];
    f.runtime.call=(...args)=>{calls.push(args);return Promise.resolve({result:'done'});};
    f.mode('starting');
    const applying=f.settings.apply(next),rejected=assert.rejects(applying,/closed/i);
    const delivery=f.runtime.call('speaker',{id:'waiting'});
    f.settings.close();
    f.settings.observe({kind:'event',name:'controller',event:{type,params:{coglet:'speaker'}}});
    await rejected;
    assert.equal((await delivery).error?.data?.code,'unavailable');
    assert.deepEqual(calls,[]);assert.equal(f.reloads(),1);
    assert.deepEqual(f.settings.get(),initial);
    assert.deepEqual(JSON.parse(readFileSync(f.path,'utf8')),f.registry);
    assert.deepEqual(Object.fromEntries(Object.keys(before).map(key=>[key,process.env[key]])),before);
    assert.equal(f.sidecar.view.status.speaker_model,initial.speaker_model);
    assert.equal(f.sidecar.view.status.settings_error,undefined);
    assert.throws(()=>f.settings.admit('after-close'),/closed/i);
    await assert.rejects(f.settings.apply(next),/closed/i);
    f.settings.close();
  }
});
async function serve(t,f) {
  let handler;const server=createServer((req,res)=>handler(req,res));
  await once(server.listen(0,'127.0.0.1'),'listening');const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(f.sidecar,{html:'',origin,...deckControls({settings:f.settings})});
  t.after(()=>{server.closeAllConnections();server.close();});return origin;
}
test('GET/POST settings validate at the HTTP boundary and publish live status',async t=>{
  const f=fixture(t),origin=await serve(t,f);
  const get=await fetch(origin+'/api/settings');assert.equal(get.status,200);assert.equal(get.headers.get('cache-control'),'no-store');assert.deepEqual(await get.json(),initial);
  const post=value=>fetch(origin+'/api/settings',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(value)});
  for(const bad of [null,{},[],{...next,speaker_model:''},{...next,factory_model:4},{...next,speaker_thinking:'high'},{...next,speaker_model:'custom/sk-model'},{...next,factory_model:'custom/ghp_model'},{...next,speaker_model:'vendor/\ud800model'},{...next,factory_model:'vendor/\udc00model'}])assert.equal((await post(bad)).status,400);
  assert.deepEqual(f.settings.get(),initial);const response=await post(next);assert.equal(response.status,200);assert.deepEqual(await response.json(),next);
  assert.deepEqual(await fetch(origin+'/api/settings').then(r=>r.json()),next);assert.equal(f.sidecar.view.status.factory_model,next.factory_model);
  assert.equal((await fetch(origin+'/api/settings',{method:'POST',headers:{'content-type':'text/plain'},body:'{}'})).status,400);
  assert.equal((await fetch(origin+'/api/settings',{method:'PUT'})).status,400);
});
test('settings require exact JSON media type, with case-insensitive type and optional parameters',async t=>{
  const f=fixture(t),origin=await serve(t,f),original=readFileSync(f.path,'utf8');
  for(const type of ['application/json-invalid','application/jsonp','application/json garbage','text/plain']) {
    const response=await fetch(origin+'/api/settings',{method:'POST',headers:{'content-type':type,origin},body:JSON.stringify(next)});
    assert.equal(response.status,400);assert.equal(readFileSync(f.path,'utf8'),original);assert.equal(f.reloads(),0);
  }
  const response=await fetch(origin+'/api/settings',{method:'POST',headers:{'content-type':'Application/JSON; charset=utf-8',origin},body:JSON.stringify(next)});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),next);
});
test('settings GET and POST reject foreign Host and Origin before invoking controls',async t=>{
  const f=fixture(t),origin=await serve(t,f);
  for(const method of ['GET','POST']) {
    for(const headers of [{host:'attacker.example'},{origin:'https://attacker.example'},{origin:'null'},...(method==='POST'?[{}]:[])]) {
      const status=await new Promise((resolve,reject)=>{const r=request(origin+'/api/settings',{method,headers:{'content-type':'application/json',...headers}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end(method==='POST'?JSON.stringify(next):undefined);});
      assert.equal(status,400);
    }
  }
  assert.equal(f.reloads(),0);assert.deepEqual(f.settings.get(),initial);
});
test('settings JSON decodes split UTF-8 exactly and rejects malformed bytes before Apply',async t=>{
  const f=fixture(t),origin='http://127.0.0.1:25800';
  const handler=createSidecarHandler(f.sidecar,{html:'',origin,...deckControls({settings:f.settings})});
  const selected={...next,speaker_model:'custom/café'};
  const bytes=Buffer.from(JSON.stringify(selected)),split=bytes.indexOf(Buffer.from('é'))+1;
  const call=async chunks=>{
    let status,body;
    const req={url:'/api/settings',method:'POST',headers:{host:'127.0.0.1:25800',origin,'content-type':'application/json'},async *[Symbol.asyncIterator](){for(const chunk of chunks)yield chunk;}};
    const res={headersSent:false,writeHead(code){status=code;this.headersSent=true;},end(value){body=JSON.parse(value);}};
    await handler(req,res);return {status,body};
  };
  assert.deepEqual(await call([bytes.subarray(0,split),bytes.subarray(split)]),{status:200,body:selected});
  assert.deepEqual(f.settings.get(),selected);
  const before=f.reloads();
  assert.equal((await call([Buffer.from('{"speaker_model":"'),Buffer.from([0xc3]),Buffer.from('"}')])).status,400);
  assert.equal(f.reloads(),before);assert.deepEqual(f.settings.get(),selected);
});
test('model IDs containing configured credentials are rejected before registry or env changes',async t=>{
  const f=fixture(t),key='CRAFTMAX_TEST_SETTINGS_SECRET',before=process.env[key];
  process.env[key]='fixture-private-marker';t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
  const original=readFileSync(f.path,'utf8');
  await assert.rejects(f.settings.apply({...next,speaker_model:'custom/fixture-private-marker'}),/must not contain credentials/);
  assert.equal(readFileSync(f.path,'utf8'),original);assert.equal(f.reloads(),0);assert.deepEqual(f.settings.get(),initial);
});
test('cached chat receipts retire only after Speaker sequence custody, including duplicates',async t=>{
  const f=fixture(t),receipt={thread:'shared',seq:1};
  const first=f.settings.admit('turn'),duplicate=f.settings.admit('turn');
  first(receipt);duplicate(receipt);
  await assert.rejects(f.settings.apply(next),/Wait for/,'ACK precedes Router outbox publication');
  const refused=f.settings.admit('turn');refused();
  await assert.rejects(f.settings.apply(next),/Wait for/,'a refused duplicate cannot release original custody');
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'call',event:{type:'message',id:'turn',sequences:{shared:1}}});
  f.settings.admit('turn')(receipt);
  await assert.rejects(f.settings.apply(next),/Wait for/,'duplicate ACK cannot release the active Speaker call');
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'call'});
  f.settings.admit('turn')(receipt);
  assert.deepEqual(await f.settings.apply(next),next,'settled duplicate needs no second Speaker event');
  const unseen=f.settings.admit('future');unseen({thread:'shared',seq:2});
  await assert.rejects(f.settings.apply(initial),/Wait for/,'old watermark cannot retire a newer publication');
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'future',event:{type:'message',id:'future',sequences:{shared:2}}});
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'future'});
  assert.deepEqual(await f.settings.apply(initial),initial);
});
for(const loss of ['timeout','backend','frontend'])test('lost chat '+loss+' exposes recovery without releasing uncertain custody', {timeout:10000},async t=>{
  const f=fixture(t);
  const {default:WebSocket}=await import('../../../connector/node_modules/ws/wrapper.mjs');
  const {localRelay,chatEventId}=await import('../../../connector/local-relay.mjs');
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`ws://127.0.0.1:${server.address().port}`,workspace='settings-loss',token='private-fixture';
  let uncertain=0;
  const relay=localRelay(server,workspace,token,{admitChat:id=>{const settle=f.settings.admit(id);const mark=settle.uncertain;settle.uncertain=()=>{uncertain++;mark();};return settle;},timeoutMs:50});
  const peers=[];t.after(()=>{for(const peer of peers)peer.terminate();relay.close();server.close();});
  const wait=async predicate=>{const end=Date.now()+3000;while(!predicate()){if(Date.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,5));}};
  let chatId;
  const backend=new WebSocket(`${origin}/v2/workspaces/${workspace}/aide/2/backend`,'aide.2');peers.push(backend);
  backend.on('message',data=>{const frame=JSON.parse(data),m=frame.message;
    if(m?.method==='chat.send')chatId=chatEventId('shared',m.id);
    if(m?.method==='hello')backend.send(JSON.stringify({frontend_id:frame.frontend_id,message:{jsonrpc:'2.0',id:m.id,result:{chat:{thread:'shared',last_seq:0}}}}));
  });
  await once(backend,'open');backend.send(JSON.stringify({auth:{token}}));
  const frontend=new WebSocket(`${origin}/v2/workspaces/${workspace}/aide/2/frontend`,'aide.2');peers.push(frontend);
  frontend.on('message',data=>{if(JSON.parse(data).binding)frontend.send(JSON.stringify({jsonrpc:'2.0',id:'hello',method:'hello',params:{app:{id:'craftmax'}}}));});
  await once(frontend,'open');frontend.send(JSON.stringify({auth:{token}}));await wait(()=>relay.ready);
  const completion=relay.request('chat.send',{text:'do not replay'}),rejected=assert.rejects(completion,/timed out|outcome unknown/);
  await wait(()=>chatId);
  if(loss==='backend')backend.close();if(loss==='frontend')frontend.close();
  await rejected;
  assert.equal(uncertain,1);relay.close();assert.equal(uncertain,1,'timeout must release relay callbacks without retiring settings custody');
  await assert.rejects(f.settings.apply(next),/Chat outcome unknown.*restart the Command Deck/);
  f.settings.observe({kind:'call.start',name:'speaker',call_id:'recovered',event:{id:chatId}});
  f.settings.observe({kind:'call.result',name:'speaker',call_id:'recovered'});
  assert.deepEqual(await f.settings.apply(next),next);
});
test('unsent frontend chat releases model admission before a reconnect', {timeout:10000},async t=>{
  const f=fixture(t);
  const {default:WebSocket}=await import('../../../connector/node_modules/ws/wrapper.mjs');
  const {localRelay}=await import('../relay.mjs');
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`ws://127.0.0.1:${server.address().port}`,workspace='settings-refusal',token='private-fixture';
  const relay=localRelay(server,workspace,token,{admitChat:id=>f.settings.admit(id)});
  const peers=[];t.after(()=>{for(const peer of peers)peer.terminate();relay.close();server.close();});
  const wait=async predicate=>{const end=Date.now()+3000;while(!predicate()){if(Date.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,5));}};
  let backendSocket,chatFrames=0;
  const originalSend=WebSocket.prototype.send;
  WebSocket.prototype.send=function(data,...args){
    if(this._isServer && JSON.parse(data).binding)backendSocket=this;
    return originalSend.call(this,data,...args);
  };
  t.after(()=>{WebSocket.prototype.send=originalSend;});
  const backend=new WebSocket(`${origin}/v2/workspaces/${workspace}/aide/2/backend`,'aide.2');peers.push(backend);
  backend.on('message',data=>{const frame=JSON.parse(data),m=frame.message;
    if(m?.method==='chat.send')chatFrames++;
    if(m?.method==='hello')backend.send(JSON.stringify({frontend_id:frame.frontend_id,message:{jsonrpc:'2.0',id:m.id,result:{chat:{thread:'shared',last_seq:0}}}}));
  });
  await once(backend,'open');backend.send(JSON.stringify({auth:{token}}));await wait(()=>backendSocket);
  WebSocket.prototype.send=originalSend;
  const connect=async()=>{
    const peer=new WebSocket(`${origin}/v2/workspaces/${workspace}/aide/2/frontend`,'aide.2');peers.push(peer);
    peer.on('message',data=>{if(JSON.parse(data).binding)peer.send(JSON.stringify({jsonrpc:'2.0',id:'hello',method:'hello',params:{app:{id:'craftmax'}}}));});
    await once(peer,'open');peer.send(JSON.stringify({auth:{token}}));await wait(()=>relay.ready);return peer;
  };
  const frontend=await connect();
  Object.defineProperty(backendSocket,'bufferedAmount',{configurable:true,get:()=>1048576});
  const closed=once(frontend,'close');frontend.send(JSON.stringify({jsonrpc:'2.0',id:'unsent',method:'chat.send',params:{text:'not dispatched'}}));
  assert.equal((await closed)[0],1008);assert.equal(chatFrames,0);
  delete backendSocket.bufferedAmount;
  await connect();assert.deepEqual(await f.settings.apply(next),next);
});
