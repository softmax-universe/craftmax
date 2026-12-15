import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {launch} from '../run.mjs';
import {endpoint,until,bodyId} from '../../../connector/test/endpoint.mjs';
import {validateResult} from '../../../driver/src/schema.mjs';
import {planOptional,validateCompositeReceipt} from '../../../driver/src/optional-acts.mjs';
const appearance=JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
const body=bodyId(1),owner='p_19c2b04d',pos={x:0,y:64,z:0};
for(const scenario of ['occupied baseline','partial retry'])test(scenario,async context=>{
  const adapter=await endpoint(context,{limits:{actions_per_s_body:100}});
  adapter.announce=(socket,target)=>{
    const event=structuredClone(appearance);
    Object.assign(event.params,{body:target,seq:++socket.seq,at:Date.now()});
    event.params.data.capabilities.creative=true;
    event.params.data.capabilities.ops.push('mc.clear_area','mc.fill_area');
    socket.send(JSON.stringify(event));
    socket.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body:target,seq:++socket.seq,at:Date.now(),data:{pos,hp:20,inventory:[],near:[],scan:[],entities:[],owner:{player:owner,online:true,away_work:'off',stop_epoch:'s'},task:null}}}));
  };
  const world=new Map([[0,'minecraft:stone'],[1,'minecraft:stone']]);
  let denySecond=true;
  adapter.respond=(socket,frame)=>{
    const args=frame.params.args,op=frame.method;
    let result;
    if(op==='mc.stop')result={status:'done',code:'stopped',note:'',evidence:{cancelled:null}};
    else if(op==='mc.goto')result={status:'done',code:'arrived',note:'',evidence:{pos:{x:args.x,y:args.y,z:args.z}}};
    else {
      const target={x:args.x,y:args.y,z:args.z},current=world.get(args.x);
      const changed=[],skipped=[];
      if(args.x===1&&denySecond)result={status:'rejected',code:'not_in_claim',note:'fixture refusal',evidence:{}};
      else {
        if(op==='mc.fill_area'&&current!=='minecraft:air')skipped.push({pos:target,code:'occupied'});
        else if(op==='mc.clear_area'&&current==='minecraft:air')skipped.push({pos:target,code:'already_air'});
        else {const next=op==='mc.clear_area'?'minecraft:air':args.block;changed.push({pos:target,from:current,to:next});world.set(args.x,next);}
        result={status:'done',code:op==='mc.clear_area'?'area_cleared':'area_filled',note:'',evidence:{changed,skipped,completed:changed.length}};
      }
      validateCompositeReceipt(op,args,planOptional(op,args),result);
    }
    assert.equal(validateResult(op,result).ok,true,JSON.stringify(result));
    socket.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,result}));
  };
  const root=mkdtempSync(join(tmpdir(),'review636-')),token=join(root,'token');writeFileSync(token,adapter.config.token);
  const runtime=await launch({CRAFTMAX_BODY:body,CRAFTMAX_OWNER:owner,ADAPTER_TOKEN_FILE:token,ADAPTER_URL:adapter.config.url,COMMAND_DECK_PORT:'0',CRAFTMAX_STATE_ROOT:root,LLM_MODEL:'one'}, {createHost:()=>({boot:async()=>{},close(){},trace:()=>[],event:async()=>{}}),modelPort:{dispatch(){throw Error('No inference allowed');}}});
  context.after(async()=>{await runtime.close();rmSync(root,{recursive:true,force:true});});
  await until(()=>runtime.sidecar.view.status.connected);
  const send=(type,data)=>runtime.sidecar.emit(type,{body,task_id:'task',part_id:'roof',...data});
  const scan=(target,block)=>send('action.result',{op:'mc.query',receipt:{source:'adapter',id:'q',result:{status:'done',code:'queried',note:'',evidence:{what:'nearest_blocks',blocks:[{pos:target,block}]}}}});
  const mutate=(target,op,from,to,id)=>{
    send('action.start',{id,op,args:{...target,...(op==='mc.place'?{block:to}:{expectedBlock:from})}});
    const result={status:'done',code:op==='mc.place'?'placed':'broken',note:'',evidence:{held:null,changed:[{pos:target,from,to}]}};
    assert.equal(validateResult(op,result).ok,true);
    send('action.result',{id,op,receipt:{id,source:'adapter',result}});
  };
  if(scenario==='occupied baseline'){
    scan(pos,'minecraft:dirt');mutate(pos,'mc.dig','minecraft:dirt','minecraft:air','dig');mutate(pos,'mc.place','minecraft:air','minecraft:stone','place');
  }else for(const coordinate of [0,1]){const target={...pos,x:coordinate};scan(target,'minecraft:air');mutate(target,'mc.place','minecraft:air','minecraft:stone','place'+coordinate);}
  const ledger=runtime.sidecar.creativeLedger;
  const undo=async()=>{const response=await fetch(runtime.origin+'/api/creative-undo',{method:'POST',headers:{origin:runtime.origin,'content-type':'application/json'},body:JSON.stringify({body,task_id:'task',part_id:'roof',revision:ledger.preview({body}).revision})});return {status:response.status,data:await response.json()};};
  const before=ledger.preview({body});assert.equal(before.restorable,scenario==='occupied baseline'?1:2);
  const first=await undo();
  if(scenario==='partial retry'){
    assert.equal(first.status,400);
    assert.equal(world.get(0),'minecraft:air');assert.equal(ledger.preview({body}).restorable,1);
    denySecond=false;const second=await undo();assert.equal(second.status,200);assert.equal(world.get(1),'minecraft:air');
    assert.equal(ledger.preview({body}).restorable,0);
  }else {
    assert.equal(first.status,200);assert.equal(world.get(0),'minecraft:dirt');
    assert.equal(ledger.preview({body}).restorable,0);
    assert.deepEqual(adapter.applications.map(frame=>frame.method),['mc.stop','mc.goto','mc.clear_area','mc.fill_area']);
  }
});
