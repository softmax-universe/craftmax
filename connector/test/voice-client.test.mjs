import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../voice/client.js',import.meta.url),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(){
  const elements=Object.fromEntries(['pair','record','unpair','status','transcript'].map(id=>[id,{}]));
  const sockets=[],recorders=[],streams=[],pending=[];
  class Socket {static OPEN=1;readyState=1;sent=[];constructor(){sockets.push(this);}send(m){this.sent.push(m);}close(){this.readyState=3;}message(m){this.onmessage({data:JSON.stringify(m)});}}
  class Recorder {static isTypeSupported(){return true;}state='inactive';constructor(stream){this.stream=stream;recorders.push(this);}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['audio'])});this.finished=this.onstop();}}
  vm.runInNewContext(source,{document:{getElementById:id=>elements[id]},window:{addEventListener(){}},fetch:async()=>({ok:true,json:async()=>({code:'ABCD-EFGH',token:'session-only'})}),WebSocket:Socket,MediaRecorder:Recorder,navigator:{mediaDevices:{getUserMedia:()=>{const d=deferred();pending.push(d);return d.promise;}}},location:{protocol:'https:',host:'voice.test'},Blob,setTimeout,clearTimeout});
  return {elements,sockets,recorders,pending,async pair(){await elements.pair.onclick();const s=sockets.at(-1);s.onopen();s.message({type:'paired'});return s;},stream(){const s={stopped:false,getTracks(){return [{stop(){s.stopped=true;}}];}};streams.push(s);return s;}};
}
test('unpair during microphone permission discards the late stream',async()=>{
  const f=fixture(),s=await f.pair();const start=f.elements.record.onclick();
  f.elements.unpair.onclick();const stream=f.stream();f.pending[0].resolve(stream);await start;
  assert.equal(stream.stopped,true);assert.equal(f.recorders.length,0);
  assert.equal(s.sent.filter(x=>typeof x!=='string').length,0);
});
test('unpair discards onstop audio; ordinary stop sends one bounded turn',async()=>{
  const f=fixture(),s=await f.pair();let start=f.elements.record.onclick();f.pending[0].resolve(f.stream());await start;
  f.elements.unpair.onclick();await f.recorders[0].finished;
  assert.equal(s.sent.filter(x=>typeof x!=='string').length,0);
  const next=await f.pair();start=f.elements.record.onclick();f.pending[1].resolve(f.stream());await start;
  await f.elements.record.onclick();await f.recorders[1].finished;
  assert.equal(next.sent.filter(x=>typeof x!=='string').length,1);
});
test('old socket close cannot revoke a newly paired browser session',async()=>{
  const f=fixture(),old=await f.pair();await f.pair();old.onclose();
  assert.equal(f.elements.record.disabled,false);assert.equal(f.elements.unpair.disabled,false);
});
