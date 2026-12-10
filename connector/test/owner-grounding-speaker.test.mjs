// Opt-in production Controller -> router -> Speaker -> sandboxed Pi -> recorded provider.
// Transport proof, not live-model accuracy or Paper/world-action execution proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {Connector} from '../index.mjs';
import {Aide2Bridge} from '../aide2.mjs';
import {localRelay} from '../local-relay.mjs';
import {deckControls} from '../../examples/aide-command-deck/controls.mjs';
import {Sidecar} from '../../examples/aide-command-deck/sidecar.mjs';
import {endpoint,bodyId} from './endpoint.mjs';
import {snapshot} from './owner-grounding-recording.mjs';
const pin='a95c88151e4b7ad1cbe33f611f37be59cb43a2a1';
async function until(check,timeout=30000){const end=Date.now()+timeout;while(!await check()){if(Date.now()>end)throw Error('Speaker condition timed out');await new Promise(r=>setTimeout(r,20));}}
const enabled=process.env.AIDE2_HARNESS_V4 && process.env.CRAFTMAX_TEST_SPEAKER;
test('actual v4 Speaker receives unprojected owner command context from game and Deck', {skip:!enabled,timeout:150000},async t=>{
  const root=path.resolve(process.env.AIDE2_HARNESS_V4);
  const git=(...args)=>spawnSync('git',['-C',root,...args],{encoding:'utf8'});
  assert.equal(git('rev-parse','HEAD').stdout.trim(),pin);
  assert.equal(git('diff','--exit-code','HEAD','--').status,0,'no upstream source changes');
  const load=p=>import(pathToFileURL(path.join(root,p)));
  const {Controller}=await load('controller/controller.ts');
  const {workspace}=await load('controller/test/workspace.mjs');
  // Retain workspace/transcripts on failure for diagnosis. TMPDIR must be inside the owning workspace.
  const directory=workspace(['aide-interface','message-router','memory','factory','speaker']);
  console.log('Speaker workspace: '+directory);
  const envNames=['AIDE_BOOTSTRAP','AIDE_SPEAKER_MODEL_CONFIG','AIDE_PI_MODEL'];
  const previous=Object.fromEntries(envNames.map(k=>[k,process.env[k]]));
  t.after(()=>{for(const k of envNames)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];});
  const captures=[],errors=[];let expected;
  const provider=createServer(async(req,res)=>{
    try{
      assert.equal(req.url,'/v1/chat/completions');
      let raw='';for await(const chunk of req)raw+=chunk;
      const request=JSON.parse(raw),last=request.messages.at(-1);
      assert.ok(request.tools.some(x=>x.function.name==='send_message'));
      let delta,tool=false;
      if(last.role==='user'){
        const text=typeof last.content==='string'?last.content:last.content.filter(p=>p.type==='text').map(p=>p.text).join('');
        assert.match(text,/^Input [^\n]+\n/);
        const input=JSON.parse(text.slice(text.indexOf('\n')+1));
        const context=input.metadata.context;
        assert.ok(expected,'no unsolicited model input');
        assert.equal(input.messages[0].content,'Pip, break that');
        // Compare the entire snapshot: epochs, clock, pose, angles, vector, ray face/distance, entity and feet.
        assert.deepEqual(context.owner_snapshot,expected.snapshot);
        assert.equal(context.body,bodyId(1));assert.equal(context.owner,owner);
        assert.match(context.command_id,/^ground-[0-9a-f-]{36}$/);
        assert.equal(context.command_id,bridge.grounding.latest.get(bodyId(1)).command_id);
        assert.deepEqual(bridge.grounding.latest.get(bodyId(1)).snapshot,expected.snapshot);
        captures.push({source:expected.source,case:expected.name,context,rawInput:text});
        // Advance the adapter's gaze AFTER ingress; the provider must still see the command-time ray.
        queriedSnapshot=structuredClone(changed);
        tool=true;
        delta={tool_calls:[{index:0,id:randomUUID(),type:'function',function:{name:'send_message',arguments:JSON.stringify({content:expected.reply})}}]};
      }else delta={content:'Done.'};
      res.writeHead(200,{'content-type':'text/event-stream'});
      for(const [part,finish_reason] of [[{role:'assistant',...delta},null],[{},tool?'tool_calls':'stop']])res.write('data: '+JSON.stringify({id:'recorded',object:'chat.completion.chunk',created:1,model:'local',choices:[{index:0,delta:part,finish_reason}]})+'\n\n');
      res.end('data: [DONE]\n\n');
    }catch(e){errors.push(e);res.writeHead(500);res.end(String(e.stack));}
  });
  provider.listen(0,'127.0.0.1');await once(provider,'listening');t.after(()=>{provider.closeAllConnections();provider.close();});
  const config=path.join(directory,'models.json');
  writeFileSync(config,JSON.stringify({providers:{fixture:{baseUrl:`http://127.0.0.1:${provider.address().port}/v1`,api:'openai-completions',apiKey:'offline-fixture',models:[{id:'local',name:'local'}]}}}));
  process.env.AIDE_SPEAKER_MODEL_CONFIG=config;process.env.AIDE_PI_MODEL='fixture/local';
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const platformURL=`http://127.0.0.1:${server.address().port}`,workspaceId=randomUUID(),token='local-speaker-fixture';
  const relay=localRelay(server,workspaceId,token);t.after(()=>{relay.close();server.closeAllConnections();server.close();});
  process.env.AIDE_BOOTSTRAP=path.join(directory,'bootstrap.json');
  writeFileSync(process.env.AIDE_BOOTSTRAP,JSON.stringify({workspace_id:workspaceId,credential:token,aide_version:'2',platform_url:platformURL}));
  const controller=new Controller(directory);t.after(()=>controller.stop());
  const e=await endpoint(t);
  const owner=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message.params.data.owner.player;
  const changed={...structuredClone(snapshot),captured_at:2001,yaw:-90,pitch:32.3,look:{x:0.845,y:-0.534,z:0},looking_at:{x:3,y:77,z:0,block:'minecraft:stone',face:'up',distance:3.2}};
  let queriedSnapshot=structuredClone(snapshot);
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='mc.query'?{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:structuredClone(queriedSnapshot)}}:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const connector=new Connector({servers:[e.config],minIntervalMs:1});
  const bridge=new Aide2Bridge({connector,platformURL,workspaceId,token,chatBody:bodyId(1),chatOwner:owner,ownerChat:{send:p=>relay.request('chat.send',p),live:thread=>relay.ready&&relay.thread===thread}});
  t.after(()=>bridge.stop());bridge.on('status',s=>console.log('bridge status',s));connector.on('status',s=>console.log('connector status',s));bridge.start();
  await until(()=>bridge.ready&&bridge.bodies.size===1&&!bridge.registering&&relay.ready);
  const controls=deckControls({sidecar:new Sidecar(),relay,connector,bridge,body:bodyId(1),owner});
  const variants=[{name:'original',snapshot:structuredClone(snapshot),reply:'The command target is the oak log at 0 79 3.'},{name:'changed-gaze',snapshot:changed,reply:'The command target is the stone at 3 77 0.'},{name:'no-target',snapshot:{...structuredClone(changed),looking_at:null},reply:'Which block do you mean? Please point at it.'}];
  for(const source of ['game','deck'])for(const sample of variants){
    expected={...sample,source};queriedSnapshot=structuredClone(sample.snapshot);
    const before=captures.length,noticeStart=relay.notices.length;
    if(source==='game')e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'mc.heard',params:{body:bodyId(1),seq:++e.latest.seq,at:Date.now(),data:{player:owner,data_class:'adult',text:'Pip, break that',owner_pos:{x:0,y:78,z:0},looking_at:null,owner_snapshot:structuredClone(sample.snapshot)}}}));
    else assert.equal((await controls.chat('Pip, break that')).accepted,true);
    await until(()=>errors.length||captures.length===before+1);
    if(errors.length)throw errors[0];
    await until(()=>relay.notices.slice(noticeStart).some(n=>n.method==='chat.message'&&n.params.message.role==='cogent'&&n.params.message.text===sample.reply));
    // Require the real Speaker run to settle, not merely a provider request or an injected post.
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync(path.join(directory,'data/speaker/speaker.sqlite'),{readOnly:true});
    try{await until(()=>db.prepare("SELECT count(*) AS n FROM inbox WHERE stage!='done'").get().n===0);}finally{db.close();}
    assert.deepEqual(e.applications.filter(m=>!['mc.query','mc.reply'].includes(m.method)),[],'recorded clarifications cannot mutate the world');
  }
  assert.equal(errors.length,0);assert.equal(captures.length,6);
  assert.equal(new Set(captures.map(c=>c.context.command_id)).size,6);
  const {DatabaseSync}=await import('node:sqlite');
  const aide=new DatabaseSync(path.join(directory,'data/aide-interface/aide.sqlite'),{readOnly:true});
  try {let requests;await until(()=>{requests=aide.prepare('SELECT outcome FROM requests').all();return requests.length===6&&requests.every(r=>r.outcome==='completed');});assert.equal(requests.length,6);}finally{aide.close();}
  writeFileSync(path.join(directory,'provider-inputs.json'),JSON.stringify(captures,null,2)+'\n');
  console.log(JSON.stringify({harness:pin,controller:'actual',speaker:'actual',pi:'actual sandbox',provider:'authored offline SSE',cases:captures.map(c=>({source:c.source,case:c.case,command_id:c.context.command_id})),worldActions:0,paper:false,limitation:'Proves full production context and Speaker conversation clarification, not world-action execution or adapter-shown grounding wording.'}));
});
