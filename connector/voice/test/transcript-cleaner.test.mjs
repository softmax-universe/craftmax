import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocketServer,WebSocket} from 'ws';
import {once} from 'node:events';
import {cleanTranscript,createTranscriptCleaner,CLEANER_SYSTEM} from '../transcript-cleaner.mjs';
import {buildVoiceContext} from '../voice-context.mjs';
import {realtimeSTT} from '../realtime-stt.mjs';
import {providerSTT} from '../sidecar.mjs';
import {createModelPort} from '../../../minds/model-port/index.js';
test('real host model port receives cleaner system instructions and a unique correlation',async()=>{
  const seen=[];const modelPort=createModelPort({backend:{complete:async request=>{seen.push(request);return {cleaned:'Stop'};}}});
  const result=await cleanTranscript({raw:'um stop',modelPort});
  assert.equal(result.ok,true);assert.equal(result.cleaned,'Stop');assert.equal(seen[0].systemPrompt,CLEANER_SYSTEM);
});

// Deterministic stand-in for the fast model: maps a transcript to its cleaned form like the real prompt asks.
const CASES={
  'Um, build another. another unicorn, uh, right here':'Build another unicorn right here',
  'Make it 5 by 5, actually make it 10 by 10':'Make it 10 by 10',
  'Meet Tuesday... wait no, Thursday':'Meet Thursday',
  'we need a color ceiling':'We need a taller ceiling',
  'dig 555-22 tiles deep':'Dig 5 by 5, 20 blocks deep',
};
const fetchModel=(seen=[])=>async(url,init)=>{
  const body=JSON.parse(init.body);seen.push({url,init,body});
  const raw=JSON.parse(body.messages[1].content.split('Transcript: ')[1]);
  return Response.json({choices:[{message:{content:JSON.stringify({cleaned:CASES[raw]??raw})}}]});
};
const portModel=(seen=[])=>({dispatch:async(message)=>{seen.push(message);
  assert.ok(message.correlation_id);assert.equal(message.payload.systemPrompt,CLEANER_SYSTEM);
  const raw=JSON.parse(message.payload.prompt.split('Transcript: ')[1]);
  return {kind:'llm.reply',payload:{reply:{cleaned:CASES[raw]??raw}}};}});

test('strips fillers and stutters',async()=>{
  const r=await cleanTranscript({raw:'Um, build another. another unicorn, uh, right here',fetchImpl:fetchModel(),apiKey:'k'});
  assert.equal(r.cleaned,'Build another unicorn right here');assert.equal(r.ok,true);assert.equal(r.changed,true);
  assert.equal(r.raw,'Um, build another. another unicorn, uh, right here');assert.ok(Number.isFinite(r.cleaner_ms));
});
test('resolves spoken backtracks',async()=>{
  for(const raw of ['Make it 5 by 5, actually make it 10 by 10','Meet Tuesday... wait no, Thursday']){
    assert.equal((await cleanTranscript({raw,modelPort:portModel()})).cleaned,CASES[raw]);
  }
});
test('repairs homophones from scene context; context and dictionary reach the model; fast non-reasoning request',async()=>{
  const seen=[],context=buildVoiceContext({helpers:[{name:'Pip'}],goal:'dig a hole',gaze:'dirt'});
  const r=await cleanTranscript({raw:'dig 555-22 tiles deep',context,dictionary:['blocks deep'],fetchImpl:fetchModel(seen),apiKey:'k',model:'gpt-4.1-mini'});
  assert.equal(r.cleaned,'Dig 5 by 5, 20 blocks deep');
  const user=seen[0].body.messages[0].content;
  assert.equal(seen[0].body.messages[1].content,'Transcript: "dig 555-22 tiles deep"');
  assert.match(user,/Current goal: dig a hole/);assert.match(user,/blocks deep/);
  assert.equal(seen[0].body.model,'gpt-4.1-mini');assert.equal(seen[0].body.temperature,0);assert.equal(seen[0].init.headers.authorization,'Bearer k');
  assert.match(CLEANER_SYSTEM,/Never add a request/);
  // Reasoning-family models get an explicit "none" effort.
  const gpt5=[];await cleanTranscript({raw:'x',fetchImpl:fetchModel(gpt5),apiKey:'k',model:'gpt-5-mini'});
  assert.equal(gpt5[0].body.reasoning_effort,'minimal');assert.equal(gpt5[0].body.max_completion_tokens,600);assert.equal('max_tokens' in gpt5[0].body,false);
  const o3=[];await cleanTranscript({raw:'x',fetchImpl:fetchModel(o3),model:'o3'});
  assert.equal(o3[0].body.reasoning_effort,'low');assert.equal(o3[0].body.max_completion_tokens,600);
  const port=[];await cleanTranscript({raw:'x',modelPort:portModel(port)});assert.equal(port[0].payload.reasoningEffort,'none');
});
test('fail-open to raw on timeout, HTTP error, bad JSON, invented output and missing provider',async()=>{
  const raw='build a house';
  const hang=(_u,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));
  const t0=performance.now();
  const slow=await cleanTranscript({raw,fetchImpl:hang,timeoutMs:30});
  assert.deepEqual([slow.cleaned,slow.ok,slow.error],[raw,false,'timeout']);assert.ok(performance.now()-t0<500);
  // A port that ignores the abort signal is still bounded.
  const ignore=await cleanTranscript({raw,modelPort:{dispatch:()=>new Promise(()=>{})},timeoutMs:30});
  assert.equal(ignore.cleaned,raw);assert.equal(ignore.error,'timeout');
  assert.equal((await cleanTranscript({raw,fetchImpl:async()=>new Response('no',{status:500})})).cleaned,raw);
  assert.equal((await cleanTranscript({raw,fetchImpl:async()=>{throw Error('down');}})).cleaned,raw);
  assert.equal((await cleanTranscript({raw,fetchImpl:async()=>Response.json({choices:[{message:{content:'not json'}}]})})).cleaned,raw);
  const essay=await cleanTranscript({raw,modelPort:{dispatch:async()=>({kind:'llm.reply',payload:{reply:{cleaned:'Sure! Here is a long answer. '.repeat(20)}}})}});
  assert.deepEqual([essay.cleaned,essay.error],[raw,'rejected']);
  assert.equal((await cleanTranscript({raw,fetchImpl:null})).cleaned,raw);
  assert.equal((await createTranscriptCleaner({env:{}})({raw})).cleaned,raw);
});
test('createTranscriptCleaner honours VOICE_CLEANER_MODEL',async()=>{
  const seen=[];
  const clean=createTranscriptCleaner({env:{OPENAI_API_KEY:'k',VOICE_CLEANER_MODEL:'fast-model'},fetchImpl:fetchModel(seen)});
  assert.equal((await clean({raw:'we need a color ceiling'})).cleaned,'We need a taller ceiling');assert.equal(seen[0].body.model,'fast-model');
});
test('dynamic context prompt includes helper names, goal, recent turns, gaze block, build names and vocabulary',()=>{
  const c=buildVoiceContext({helpers:[{name:'[AI] Pip'},{name:'Dot'}],goal:{title:'Build a castle'},
    history:['one','two','dig a hole',{text:'sure thing'}],gaze:'oak_planks',builds:[{name:'Moonlight Tower'},'Dragon Bridge']});
  for(const text of [c.scene])for(const needle of ['Pip','Dot','Build a castle','oak_planks','Moonlight Tower','Dragon Bridge'])assert.ok(text.includes(needle),needle);
  assert.deepEqual(c.history,['dig a hole','sure thing']);assert.ok(!c.scene.includes('one'));
  for(const term of ['oak planks','stone bricks','redstone','pistons','ceilings','stories','5 by 5','blocks deep'])assert.ok(c.terms.includes(term),term);
  assert.equal(c.asr_prompt,'Pip, Dot.');assert.ok(c.asr_prompt.length<=64);
  assert.doesNotMatch(c.asr_prompt,/Goal:|Recent:|Vocabulary:|Minecraft voice command/);
  assert.ok(c.terms.includes('Pip'));
  // Hostile/oversized live state stays bounded and control-free.
  const big=buildVoiceContext({helpers:['x'.repeat(500)],goal:'g\u0000'.repeat(500),builds:Array.from({length:50},(_,i)=>'b'.repeat(80)+i)});
  assert.equal(big.asr_prompt,'');assert.ok(big.asr_prompt.length<=80);assert.ok(!/[\u0000-\u001f]/.test(big.scene.replace(/\n/g,'')));assert.ok(big.scene.length<=1400);
  assert.equal(buildVoiceContext().asr_prompt,'');
  const nouns=buildVoiceContext({helpers:['Pip','Dot','minecraft:stone','oak log block #1','Goal: follow me','Recent: stop','Vocabulary: build', 'Minecraft voice command', 'A'.repeat(80),'Élodie', ...Array.from({length:8},(_,i)=>'LongHelperName'+String.fromCharCode(65+i))]});
  assert.equal(nouns.asr_prompt,'Pip, Dot.'); // only the first eight roster names are considered
  const bounded=buildVoiceContext({helpers:['Élodie', 'LongHelperNameA','LongHelperNameB','LongHelperNameC','LongHelperNameD']});
  assert.ok(bounded.asr_prompt.length<=64);assert.match(bounded.asr_prompt,/^Élodie, /);
  assert.ok(!bounded.asr_prompt.includes('…'));
});
test('dynamic prompt is sent in Realtime session.update and fallback WAV transcription',async t=>{
  const wss=new WebSocketServer({port:0,host:'127.0.0.1'});await once(wss,'listening');t.after(()=>{for(const c of wss.clients)c.terminate();wss.close();});
  const frames=[];wss.on('connection',ws=>ws.on('message',raw=>{const e=JSON.parse(raw);frames.push(e);if(e.type==='session.update')ws.send(JSON.stringify({type:'session.updated'}));}));
  const prompt=buildVoiceContext({helpers:['Pip'],gaze:'stone_bricks'}).asr_prompt;
  const stream=realtimeSTT({key:'k',timeoutMs:100,connect:()=>new WebSocket(`ws://127.0.0.1:${wss.address().port}`)})({prompt});
  t.after(()=>stream.close());await stream.append(Buffer.alloc(4800));
  assert.equal(frames[0].session.audio.input.transcription.prompt,prompt);
  const none=realtimeSTT({key:'k',timeoutMs:100,connect:()=>new WebSocket(`ws://127.0.0.1:${wss.address().port}`)})();t.after(()=>none.close());await none.append(Buffer.alloc(4800));
  assert.match(frames.find((e,i)=>i>0&&e.type==='session.update').session.audio.input.transcription.prompt,/Minecraft.*Pip.*ceiling/);
  const forms=[];const stt=providerSTT({key:'k',silenceRms:0,transport:async(_u,p)=>{forms.push(p.body);return Response.json({text:'ok'});}});
  await stt(Buffer.from('a'),{contentType:'audio/wav',prompt});await stt(Buffer.from('a'),{contentType:'audio/wav'});
  assert.equal(forms[0].get('prompt'),prompt);assert.equal(forms[1].get('prompt'),'Pip, Dot.');
});
test('ChatGPT hallucination alone or before an echoed prompt is rejected without inference',async()=>{
  const context=buildVoiceContext({helpers:['Pip','Dot'],goal:'Build a bench'});
  for(const raw of ['ChatGPT,','chatgpt.','ChatGPT, Pip, Dot.',
    'ChatGPT, Minecraft voice command to a helper. Names: Pip. Goal: Build a bench. Recent: come here. Vocabulary: oak planks.']){
    const r=await cleanTranscript({raw,context,modelPort:{dispatch:()=>{throw Error('must not infer');}}});
    assert.equal(r.cleaned,'');assert.equal(r.error,'asr prompt echo');assert.equal(r.raw,raw);
    const disabled=await createTranscriptCleaner({env:{}})({raw,context});assert.equal(disabled.cleaned,'');
  }
  const raw='ChatGPT, come here';
  assert.equal((await cleanTranscript({raw,context,fetchImpl:fetchModel()})).cleaned,raw);
});
test('full live scene and vocabulary reach only the cleaner system via host port',async()=>{
  const context=buildVoiceContext({helpers:['Pip','Dot'],goal:'Build a bench',history:['Come here'],gaze:'oak_log',builds:['Moon Tower']});
  const seen=[];
  await cleanTranscript({raw:'Stop',context,modelPort:{dispatch:async message=>{seen.push(message);return {kind:'llm.reply',payload:{reply:{cleaned:'Stop'}}};}}});
  const {systemPrompt,prompt}=seen[0].payload;
  for(const term of ['Pip','Dot','Build a bench','Come here','oak_log','Moon Tower','oak planks'])assert.ok(systemPrompt.includes(term),term);
  assert.equal(prompt,'Transcript: "Stop"');
});
test('WAV validates configured/turn bias and rejects echoes of the effective prompt',async()=>{
  const forms=[];let text='ChatGPT, Pip, Dot.';
  const transport=async(_u,p)=>{forms.push(p.body);return Response.json({text});};
  const stt=providerSTT({key:'k',transport,silenceRms:0});
  assert.equal(await stt(Buffer.from('audio')),'');
  text='ChatGPT, come here';assert.equal(await stt(Buffer.from('audio')),text);
  const bad='Minecraft voice command to a helper. Goal: follow me. Vocabulary: roof.';
  await providerSTT({key:'k',prompt:bad,transport})(Buffer.from('audio'));
  await stt(Buffer.from('audio'),{prompt:bad});
  await stt(Buffer.from('audio'),{prompt:''});
  assert.equal(forms[0].get('prompt'),'Pip, Dot.');
  for(const form of forms.slice(2))assert.equal(form.get('prompt'),null);
});
