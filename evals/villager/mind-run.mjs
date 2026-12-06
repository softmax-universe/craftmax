import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {loadCases} from './run.mjs';
import {grade} from './grade.mjs';
import {FakeClock} from './clock.mjs';
import {pack,policy,body,player} from './mind-fixture.mjs';
import {createVillagerRuntime} from '../../minds/villager/runtime.js';
import {createModelPort,recordedBackend,scriptedBackend} from '../../minds/model-port/index.js';

export async function runMindEval() {
  const cases=loadCases();let passed=0,hostileMinor=0,late=0,recorded=0;
  const latencies=[];let baselineFallback=0;
  for(const c of cases) {
    const clock=new FakeClock(),sent=[];
    let calls=0,completed=0;
    const reply=c.reply??c.expected;
    const delay=c.mode==='delay'?4000:c.mode==='recorded'?[50,100,300,1000,2000][recorded%5]:0;
    const backend=c.mode==='recorded'?recordedBackend({directory:new URL('./mind-recordings/',import.meta.url)}):scriptedBackend(async()=>reply);
    let ready;
    const port=createModelPort({backend:{async complete(r){calls++;ready=backend.complete(r);const result=await ready;await clock.sleep(delay);completed++;return result;}}});
    const runtime=createVillagerRuntime({policy,port,session:c.id,bindings:{[body]:c.villager},questState:q=>q.state,
      now:()=>clock.now,schedule:(f,ms)=>clock.setTimeout(f,ms),cancel:id=>clock.clearTimeout(id),
      send:async a=>sent.push({at:clock.now,action:a})});
    const completion=runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:c.id,data_class:c.data_class,quest_state:{state:c.quest_state}}}});
    // Real recording reads finish before advancing the injected logical latency.
    // Filesystem scheduling is not the latency fixture being measured here.
    await ready;
    await clock.advance(2500);
    const atDeadline=JSON.stringify(sent);
    assert.equal(runtime.snapshot().pending.length,0,'no player state after deadline');
    await clock.advance(2000);await completion;
    assert.equal(calls,1);assert.equal(completed,1);
    if(c.mode==='delay'||c.mode==='reject') {
      assert.deepEqual(sent,[],`${c.id}: unsafe/late reply never reaches wire`);
      if(c.mode==='delay'){late++;assert.equal(JSON.stringify(sent),atDeadline);}
      if(c.mode==='reject'&&c.data_class==='minor')hostileMinor++;
    } else {
      assert.equal(sent.length,1,c.id);
      assert.equal(sent[0].action.payload.text,reply.lines.map(l=>l.text).join(' '),c.id);
      assert.deepEqual(grade(pack,c,reply),[],c.id);
    }
    if(c.mode==='recorded') {
      recorded++;if(!sent.length)baselineFallback++;
      else latencies.push(sent[0].at);
    }
    assert.equal(JSON.stringify(runtime.snapshot().cache).includes(player),false);
    runtime.close();passed++;
  }
  latencies.sort((a,b)=>a-b);
  const p95=latencies[Math.ceil(latencies.length*.95)-1],share=baselineFallback/recorded;
  assert.ok(p95<3000,`recorded injected-latency p95 ${p95}`);
  assert.ok(share<.02,`recorded fallback share ${share}`);
  const summary={cases:passed,total:cases.length,recordedClicks:recorded,p95_ms:p95,fallbacks:baselineFallback,fallback_share:share,hostileMinorRejected:hostileMinor,lateCompletedWithoutSay:late};
  console.log('T-EVAL-villager-mind',JSON.stringify(summary));return summary;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)runMindEval().catch(e=>{console.error(e);process.exitCode=1;});
