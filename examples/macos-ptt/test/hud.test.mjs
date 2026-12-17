import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceHud} from '../hud.mjs';
import {Session} from '../state.mjs';
import {DeckClient} from '../client.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
function clock(){let time=0,seq=0;const timers=new Map();return {
  now:()=>time,schedule:(fn,ms)=>{timers.set(++seq,{fn,at:time+ms});return seq;},unschedule:id=>timers.delete(id),
  async advance(ms){time+=ms;for(const [id,v] of [...timers])if(v.at<=time){timers.delete(id);v.fn();}await tick();},timers,
};}
test('150ms coalescing retains newest partial, bounded single flight and heartbeat; clear cancels refresh',async()=>{
  const c=clock(),sent=[];const h=createVoiceHud({...c,send:async v=>sent.push(v)});
  h.update('listening');await tick();assert.deepEqual(sent,[{state:'listening'}]);
  h.update('partial','old');await c.advance(50);h.update('partial','build\n\0§\u202e a tower');await c.advance(99);assert.equal(sent.length,1);
  await c.advance(1);assert.deepEqual(sent.at(-1),{state:'partial',text:'build a tower'});
  await c.advance(1000);assert.equal(sent.length,3);
  h.update('partial','x'.repeat(200));await c.advance(150);assert.equal(sent.at(-1).text.length,64);
  h.update('clear');await tick();assert.equal(sent.at(-1).state,'clear');await c.advance(5000);assert.equal(c.timers.size,0);
});
test('slow HUD is single-flight, drops intermediate partials and preserves terminal clear',async()=>{
  const c=clock(),sent=[];let release;
  const h=createVoiceHud({...c,send:v=>{sent.push(v);return new Promise(r=>release=r);}});
  h.update('listening');await tick();h.update('partial','one');h.update('partial','two');h.update('clear');await c.advance(1000);assert.equal(sent.length,1);
  release();await tick();await c.advance(0);assert.deepEqual(sent,[{state:'listening'},{state:'clear'}]);release();await tick();assert.equal(c.timers.size,0);
});
test('PTT start/partial/sending/completion and blur/cancel/exit clear with late completion fenced',async()=>{
  const c=clock(),sent=[],turns=[];let finish;
  const client={hud:async v=>sent.push(v),chat:text=>{turns.push(text);return new Promise(r=>finish=r);}};
  const s=new Session({client,hudOptions:c});s.device({type:'focus',active:true});s.device({type:'start',id:1});await tick();await c.advance(150);
  assert.equal(sent.at(-1).state,'listening');
  s.device({type:'partial',id:1,text:'tower'});await c.advance(150);assert.equal(sent.at(-1).state,'partial');
  const turn=sent.at(-1).turn;
  s.device({type:'transcript',id:1,text:'build tower'});await c.advance(150);assert.deepEqual(sent.at(-1),{state:'sending',text:'build tower',turn,t_ptt_press:s.timing.t_ptt_press});assert.deepEqual(turns,['build tower']);
  finish({text:'build tower'});await s.pending;await c.advance(150);assert.equal(sent.at(-1).state,'final');
  for(const [id,end] of [[2,()=>s.device({type:'cancel',id:2})],[3,()=>s.device({type:'focus',active:false})],[4,()=>s.close()]]){
    s.device({type:'focus',active:true});s.device({type:'start',id});await c.advance(150);end();await tick();await c.advance(150);assert.equal(sent.at(-1).state,'clear');
  }
  assert.equal(c.timers.size,0);
});
test('throwing/unavailable HUD never blocks recording or admission; audio uses latest partial',async()=>{
  const c=clock(),sent=[];let uploads=0;
  const s=new Session({hudOptions:c,client:{hud:v=>{sent.push(v);throw Error('unsupported');},transcribe:async()=>{uploads++;return {accepted:true,text:'final'};}}});
  s.device({type:'focus',active:true});s.device({type:'start',id:1});await c.advance(150);
  s.device({type:'partial',id:1,text:'latest'});await c.advance(150);
  s.device({type:'audio',id:1,audio:Buffer.alloc(76).toString('base64')});await c.advance(150);await s.pending;await tick();await c.advance(150);
  assert.equal(uploads,1);assert.ok(sent.some(v=>v.state==='sending' && v.text==='latest'));assert.equal(sent.at(-1).state,'final');s.close();
});
test('PCM commit with no partial keeps sending HUD and successful completion sends final, never clear',async()=>{
  const c=clock(),sent=[];let finish;
  const s=new Session({hudOptions:c,client:{hud:async v=>sent.push(v),capture:()=>({
    cancel(){},finish:()=>new Promise(resolve=>finish=resolve),
  })}});
  s.device({type:'focus',active:true});s.device({type:'start',id:1,format:'pcm16'});await c.advance(150);
  const turn=s.voiceTurn;
  s.device({type:'commit',id:1});await c.advance(150);
  assert.equal(sent.at(-1).state,'sending');assert.equal(sent.at(-1).text,'');
  assert.ok(!sent.some(v=>v.state==='clear'));
  finish({text:'Come here Pip.'});await s.pending;await c.advance(150);
  assert.equal(s.upload,null);
  assert.deepEqual(sent.at(-1),{state:'final',text:'Come here Pip.',turn,t_ptt_press:s.timing.t_ptt_press});
  assert.equal(c.timers.size,0,'final state stops periodic heartbeat so deck HUD TTL can expire cleanly');
  await c.advance(3500);assert.ok(!sent.some(v=>v.state==='clear'),'expiry belongs to the deck HUD, not Session finally');
  s.device({type:'focus',active:false});await tick();await c.advance(150);
  assert.equal(sent.at(-1).state,'final','focus loss after completed turn preserves final HUD');
  s.close();await tick();
});

test('empty and failed PCM completion clear, and stale completion cannot overwrite a newer hold',async()=>{
  for(const outcome of ['empty','error','stale']) {
    const c=clock(),sent=[];let resolve,reject;
    const s=new Session({hudOptions:c,client:{hud:async v=>sent.push(v),capture:()=>({
      cancel(){},finish:()=>new Promise((r,j)=>{resolve=r;reject=j;}),
    })}});
    s.device({type:'focus',active:true});s.device({type:'start',id:1,format:'pcm16'});await c.advance(150);
    s.device({type:'commit',id:1});await c.advance(150);
    if(outcome==='stale'){s.device({type:'start',id:2,format:'pcm16'});await c.advance(150);}
    if(outcome==='error')reject(Error('unavailable'));else resolve({text:outcome==='stale'?'old transcript':'  '});
    await s.pending;await c.advance(150);
    assert.equal(sent.at(-1).state,outcome==='stale'?'listening':'clear');
    assert.ok(!sent.some(v=>v.state==='final'));s.close();await tick();
  }
});

test('DeckClient HUD uses loopback Origin, no redirects and independent short deadline; 404 is harmless',async()=>{
  const calls=[];const client=new DeckClient({transport:async(...args)=>{calls.push(args);return new Response('unsupported',{status:404});}});
  await client.hud({state:'listening'});const [url,p]=calls[0];assert.equal(url,'http://127.0.0.1:25800/api/voice/hud');
  assert.equal(p.headers.Origin,'http://127.0.0.1:25800');assert.equal(p.redirect,'error');assert.equal(p.method,'POST');assert.ok(p.signal instanceof AbortSignal);
  const off=new DeckClient({transport:()=>{throw Error('offline');}});await off.hud({state:'clear'});
});
