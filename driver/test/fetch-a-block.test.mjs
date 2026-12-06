import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';

const source={x:4,y:78,z:0}, destination={x:4,y:78,z:2};
for(const dropped of [false,true]) test(`one fetch program uses observed inventory, ground drop=${dropped}`,async t=>{
  const calls=[];
  const endpoint=await startEndpoint({token:'synthetic-example-token',createSession:()=>({
    announce(emit) {emit('body.appeared',{body:'h_fetch',data:{kind:'player',name:'[AI] Fetch',owner:{player:'p_owner',data_class:'minor'},pos:{x:0,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:36,bare_hand_drops:'vanilla',handoff:false,data_class:true,ops:['mc.goto','mc.dig','mc.query','mc.pickup','mc.place']}}});},
    async act(request) {
      calls.push({op:request.method,args:request.params.args});
      const held={item:'minecraft:dirt',count:1};
      const values={
        'mc.goto':['arrived',{pos:request.params.args}],
        'mc.dig':['broken',{changed:[{pos:source,from:'minecraft:dirt',to:'minecraft:air'}],held:dropped?null:held}],
        'mc.query':['queried',{what:'inventory',inventory:dropped?[]:[held]}],
        'mc.pickup':['picked_up',{item:'minecraft:dirt',count:1,held}],
        'mc.place':['placed',{changed:[{pos:destination,from:'minecraft:air',to:'minecraft:dirt'}],held:null}],
      };
      const [code,evidence]=values[request.method];
      if(request.method==='mc.goto') evidence.pos={x:request.params.args.x,y:request.params.args.y,z:request.params.args.z};
      return {status:'done',code,evidence,note:''};
    },async close() {},
  })});
  t.after(()=>endpoint.close());
  const env={...process.env,CRAFTMAX_PROXY_URL:endpoint.url,ADAPTER_TOKEN:'synthetic-example-token'};
  delete env.NODE_TEST_CONTEXT;
  const child=spawn(process.execPath,[fileURLToPath(new URL('../examples/fetch-a-block.mjs',import.meta.url)),JSON.stringify(source),JSON.stringify(destination)],{env,stdio:['ignore','pipe','pipe']});
  let output=''; child.stdout.on('data',b=>output+=b); child.stderr.on('data',b=>output+=b);
  const timer=setTimeout(()=>child.kill(),10000);
  const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);}).finally(()=>clearTimeout(timer));
  assert.equal(code,0,output);
  assert.deepEqual(calls.map(c=>c.op),['mc.goto','mc.dig','mc.query',...(dropped?['mc.pickup']:[]),'mc.goto','mc.place']);
  assert.deepEqual(calls[0].args,{...source,r:2});
  assert.deepEqual(calls.at(-2).args,{...destination,r:2});
});
