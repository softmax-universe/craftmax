import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {joinNativeOwner} from '../../client-adapter/native-owner.mjs';
function rig(){const bot=new EventEmitter();bot._client=new EventEmitter();let destroyed=0,ended=0;bot._client.socket={destroy:()=>destroyed++};bot.end=()=>ended++;return {bot,get destroyed(){return destroyed;},get ended(){return ended;}};}
test('native join requires the upstream factory and leaves observer construction independent',async()=>{
 await assert.rejects(joinNativeOwner({port:1}),/pinned upstream/);
 const f=rig();let options;
 const p=joinNativeOwner({port:1234,physicsEnabled:false,viewDistance:4,createBot:o=>{options=o;return f.bot;}});
 f.bot.emit('spawn');const owner=await p;
 assert.equal(owner.bot,f.bot);assert.deepEqual(options,{host:'127.0.0.1',port:1234,username:'ClientProof',version:'1.21.8',auth:'offline',hideErrors:false,physicsEnabled:false,viewDistance:4});
 assert.equal(f.bot.listenerCount('spawn'),0);assert.equal(f.ended,0);
 f.bot.emit('error',new Error('late'));assert.equal(owner.lastError.message,'late');
});
for(const kind of ['kicked','end','error','abort','deadline']) test(`native join ${kind} destroys only the owned connection and removes listeners`,async()=>{
 const f=rig(),controller=new AbortController();
 const p=joinNativeOwner({port:1,signal:controller.signal,spawnTimeoutMs:kind==='deadline'?5:1000,createBot:()=>f.bot});
 if(kind==='abort') controller.abort(new Error('aborted'));
 else if(kind!=='deadline') f.bot.emit(kind,new Error('failure'));
 await assert.rejects(p);assert.equal(f.destroyed,1);assert.equal(f.ended,1);
 for(const event of ['spawn','kicked','end']) assert.equal(f.bot.listenerCount(event),0);
 assert.equal(f.bot.listenerCount('error'),1);
});
