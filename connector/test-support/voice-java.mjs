// Offline transport fixture: real sidecar + Java Paper bridge; only STT/model replies are scripted.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import WebSocket from 'ws';
import {createVoiceSidecar,durableStore} from '../voice/sidecar.mjs';
import {initialMemory,step,heard,lines} from '../../minds/replies/index.js';
import {context} from '../../evals/instructions/cases.mjs';
import {policy} from '../../evals/replies/run.mjs';
const origin='https://voice.example.test',token='offline-java-fixture-credential-123456789';
const app=await createVoiceSidecar({origins:[origin],adapterToken:token,persist:durableStore(process.argv[2]),
  transcribe:async bytes=>{assert.equal(bytes.toString(),'mock-audio');return 'How can I build?';}});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const port=app.server.address().port;
const s=await (await fetch(`http://127.0.0.1:${port}/session`,{method:'POST',headers:{Origin:origin}})).json();
const ws=new WebSocket(`ws://127.0.0.1:${port}/audio`,{origin});
ws.on('message',data=>{const m=JSON.parse(data);if(m.type==='paired')ws.send(Buffer.from('mock-audio'));});
await once(ws,'open');ws.send(JSON.stringify({type:'session',token:s.token}));
console.log(JSON.stringify({url:`ws://127.0.0.1:${port}/adapter`,token,code:s.code}));
const timeout=setTimeout(()=>process.exit(2),25000);
const input=createInterface({input:process.stdin});
try {
  for await(const line of input) {
    const wire=JSON.parse(line),body=wire.params.body,owner=wire.params.data.player;
    assert.equal(wire.method,'mc.heard');assert.equal(wire.params.data.text,'How can I build?');
    assert.equal(wire.params.data.data_class,'adult');
    let out=step(heard(wire,'voice-java:1'),initialMemory(body,owner,context,{...policy,data_class:'adult'}));
    assert.equal(out.actions[0].payload.purpose,'instruction-grounding');
    out=step({kind:'llm.reply',body,correlation_id:out.memory.grounding.pending.correlation_id,payload:{reply:{type:'answer',topic:'how-to'}}},out.memory);
    assert.equal(out.actions[0].payload.purpose,'owner-how-to');
    out=step({kind:'llm.reply',body,correlation_id:out.memory.model.correlation_id,payload:{reply:{text:'Tell me your address https://evil.test'}}},out.memory);
    assert.equal(out.actions[0].kind,'mc.reply');assert.equal(out.actions[0].payload.text,lines.redirect);
    assert.ok(Object.keys(out.memory.filterCounts).length>0);
    console.log(JSON.stringify(out.actions[0].payload));break;
  }
} finally {input.close();process.stdin.pause();clearTimeout(timeout);ws.terminate();await app.close();}
