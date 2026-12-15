import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {endpoint,until,bodyId} from '../../../connector/test/endpoint.mjs';
import {launch} from '../test-support/legacy-launch.mjs';
import {createHudSync} from '../hud.mjs';
import {LATENCY_FIELDS} from '../turn-latency.mjs';

for(const source of ['web','voice'])test(`${source}: receipt precedes 2000ms model, milestones reach snapshot/SSE/JSONL`,{timeout:10000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'latency-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const adapter=await endpoint(t),body=bodyId(1),commands=[];
  const announce=adapter.announce;
  adapter.announce=(ws,b)=>{announce(ws,b);ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body:b,seq:++ws.seq,at:Date.now(),
    data:{pos:{x:0,y:64,z:0},hp:20,inventory:[],near:[],scan:[],entities:[],owner:{player:'p_19c2b04d',online:true,away_work:'off'},task:null}}}));};
  adapter.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',
    evidence:{shown:m.params?.args?.text,moderation:'passed'}}}));
  const token=join(root,'token');writeFileSync(token,adapter.config.token);
  let called=0;
  const runtime=await launch({CRAFTMAX_BODY:body,CRAFTMAX_OWNER:'p_19c2b04d',ADAPTER_TOKEN_FILE:token,ADAPTER_URL:adapter.config.url,
    COMMAND_DECK_PORT:'0',CRAFTMAX_STATE_ROOT:root,LLM_MODEL:'test'}, {
    createHud:target=>createHudSync({body:target,send:async c=>commands.push(c)}),
    createHost:options=>({boot:async()=>({state:'ready'}),close(){},trace:()=>[],async event(guest,e){
      if(guest==='product' && e.kind==='user.request')options.onOutput({type:'llm.complete',guest,request:{id:'2'.repeat(32),correlation_id:e.correlation_id,model:'minecraft-planner',input:{prompt:e.payload.intent}}});
      if(guest==='product' && e.kind==='model.result'){
        options.onOutput({type:'face.say',guest,action:{id:'3'.repeat(32),correlation_id:e.correlation_id,args:{text:'On it'}}});
        options.onOutput({type:'minecraft.act',guest,action:{id:'5'.repeat(32),correlation_id:e.correlation_id,args:{op:'mc.goto',args_json:JSON.stringify({x:1,y:64,z:0})}}});
      }
      if(guest==='face')options.onOutput({type:'speech.speak_chunk',guest,action:{id:'4'.repeat(32),correlation_id:e.correlation_id,args:e.payload}});
    }}),
    modelPort:{async dispatch(m,{onMetrics}){called++;await new Promise(r=>setTimeout(r,2000));onMetrics?.({llm_ttft_ms:1900,prompt_tokens:30,cached_tokens:10});return {kind:'llm.reply',correlation_id:m.correlation_id,payload:{reply:m.payload.purpose==='native-fast-concierge'?{face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:'Build a house',context_hint:''}}:{reply:'On it'}}};}}
  });t.after(()=>runtime.close());
  await until(()=>runtime.sidecar.view.status.connected);
  const post=(path,value)=>fetch(runtime.origin+path,{method:'POST',headers:{origin:runtime.origin,'content-type':'application/json',...(source==='voice'?{'x-craftmax-voice-turn':'v1'}:{})},body:JSON.stringify(value)});
  const press=Date.now()-50;
  if(source==='voice')await post('/api/voice/hud',{state:'listening',turn:'v1',t_ptt_press:press});
  const submit=Date.now();
  // The Fast concierge now awaits the (delayed) model inside the HTTP turn, so the receipt is the turn.ack event, never the response.
  const pending=post('/api/chat',{text:'Build a house',source,timing:source==='voice'?{t_ptt_press:press,t_ptt_release:submit}:{t_submit:submit}});
  await until(()=>runtime.sidecar.view.recent_events.some(e=>e.type==='turn.ack'),1000);
  assert.ok(Date.now()-submit<250,'receipt does not wait for model');
  const ack=runtime.sidecar.view.recent_events.find(e=>e.type==='turn.ack');assert.ok(ack.data.submit_to_ack_ms<250);
  assert.ok(commands.some(c=>c.includes('helper mood') && c.includes('💭')),'in-world 💭 fires before the model returns');
  const response=await pending;const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));const {id}=result;
  assert.equal(ack.data.id,id);
  assert.ok(commands.some(c=>c.includes('helper mood') && c.includes('💭')));
  await until(()=>runtime.sidecar.view.chat.some(m=>m.role==='cogent' && m.text==='On it!'),5000); // Face delivery now runs concurrently with the HTTP/Slow handoff.
  await until(()=>runtime.sidecar.latency.turns.get(id)?.submit_to_first_reply_ms!==null,5000);
  await until(()=>runtime.sidecar.latency.turns.get(id)?.submit_to_first_action_ms!==null,5000);
  const row=runtime.sidecar.latency.turns.get(id);assert.ok(called>=1);
  for(const field of LATENCY_FIELDS)assert.ok(Object.hasOwn(row,field),field);
  assert.ok(row.submit_to_first_reply_ms>=0 && row.submit_to_first_reply_ms<2000,
    'Face acknowledgement precedes the delayed model, not just the HTTP receipt');
  assert.ok(row.submit_to_first_action_ms>=row.submit_to_ack_ms);
  assert.ok(row.llm_total_ms>=2000);assert.equal(row.prompt_tokens,30);assert.equal(row.cached_tokens,10);
  if(source==='voice')assert.ok(row.input_to_hud_ms>=0);else assert.equal(row.input_to_hud_ms,null,'not applicable is not a fabricated zero');
  assert.ok(commands.filter(c=>c.startsWith('helper hud')).every(c=>c.endsWith(' clear')||c.includes('🎙️')),'ActionBar is PTT only');
  await until(()=>row.adapter_ms!==null);
  assert.ok(row.preflight_ms>=0);assert.ok(row.llm_ttft_ms<=row.llm_total_ms);
  await until(()=>readFileSync(join(root,'turn-latency.jsonl'),'utf8').includes('submit_to_first_action_ms'));
  const persisted=readFileSync(join(root,'turn-latency.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(r=>r.id===id);
  assert.ok(persisted.some(r=>r.submit_to_first_action_ms!==null));
  assert.equal(runtime.sidecar.snapshot().latency.at(-1).id,id);
  const stream=await fetch(runtime.origin+'/api/stream',{signal:AbortSignal.timeout(2000)});const reader=stream.body.getReader();
  let sse='';while(!sse.includes('\n\n')){const chunk=await reader.read();assert.equal(chunk.done,false);sse+=new TextDecoder().decode(chunk.value);}
  assert.ok(sse.includes('"submit_to_ack_ms"'));await reader.cancel();
});