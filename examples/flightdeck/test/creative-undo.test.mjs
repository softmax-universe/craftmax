import test from 'node:test';
import assert from 'node:assert/strict';
import {createCreativeLedger} from '../build-plan.mjs';
import {restoreCreative} from '../../../connector/creative-undo.mjs';
const body='h_pip',owner='p_owner',p={x:0,y:64,z:0},block='minecraft:stone';
const query=(cells)=>({source:'adapter',id:'q',result:{note:'',status:'done',code:'queried',evidence:{what:'nearest_blocks',blocks:cells}}});
function fixture(...options) {
 const creative=options.length?options[0]:true;
 const ledger=createCreativeLedger({owner});
 const send=(type,d)=>ledger.consume(type,{body,owner,task_id:'task',...d},{creative});
 const scan=cells=>send('action.result',{op:'mc.query',receipt:query(cells)});
 const change=(pos=p,id='a')=>{
  send('action.start',{id,op:'mc.place',args:{...pos,block},part_id:'roof'});
  send('action.result',{id,op:'mc.place',receipt:{source:'adapter',id:'wire:'+id,result:{note:'',status:'done',code:'placed',evidence:{held:null,changed:[{pos,from:'minecraft:air',to:block}]}}}});
 };
 return {ledger,send,scan,change,preview:()=>ledger.preview({body,task_id:'task'})};
}
test('observed pre-images only; unknown never inferred from changed.from',()=>{
 const f=fixture();f.scan([{pos:p,block:'minecraft:air'}]);f.change();f.change({...p,x:1},'b');
 const view=f.preview();assert.equal(view.total,2);assert.equal(view.restorable,1);
 assert.deepEqual(view.cells.map(c=>c.prior_block),['minecraft:air','unknown']);
 assert.equal(f.ledger.preview({body,task_id:'task',part_id:'roof'}).total,2);
 view.cells[0].prior_block='bad';assert.equal(f.preview().cells[0].prior_block,'minecraft:air');
});
test('strict Creative and owner custody; no result-only or controller authority',()=>{
 for(const creative of [false,undefined,'true',1]){const f=fixture(creative);f.scan([{pos:p,block:'minecraft:air'}]);f.change();assert.equal(f.preview().total,0);}
 const f=fixture();f.send('action.start',{owner:'p_other',id:'a',op:'mc.place',args:{...p,block}});f.change();assert.equal(f.preview().cells[0].prior_block,'unknown');
});
test('ledger is globally bounded at 4096 cells and reports truncation',()=>{
 const f=fixture();for(let x=0;x<4097;x++)f.change({...p,x},String(x));
 assert.equal(f.preview().total,4096);assert.equal(f.preview().truncated,true);
});
test('restore stops first, orders top-down and uses normal fenced Connector actions',async()=>{
 const calls=[];let stopped=false;
 const cells=[{...p,prior_block:'minecraft:air'},{...p,y:65,prior_block:block},{...p,x:2,prior_block:'unknown'}];
 const connector={act:async(op,body,args,options)=>{
  assert.ok(stopped);assert.equal(options.admit()(),true);assert.equal(args.owner_stop_epoch,undefined);calls.push([op,args]);
  return {source:'adapter',result:{status:'done',evidence:{changed:[{pos:{x:args.x,y:args.y,z:args.z},from:'minecraft:dirt',to:args.block??'minecraft:air'}]}}};
 }};
 assert.deepEqual(await restoreCreative({cells,body,connector,stop:async()=>{stopped=true;return {paused:true};},valid:()=>true,epoch:()=> 's'}),{restored:2});
 assert.deepEqual(calls.map(([op])=>op),['mc.goto','mc.clear_area','mc.fill_area','mc.goto','mc.clear_area']);assert.equal(calls[1][1].y,65);
});
test('epoch rotation during goto prevents any restore write',async()=>{
 let epoch='s';const calls=[];
 await assert.rejects(restoreCreative({cells:[{...p,prior_block:block}],body,stop:async()=>({paused:true}),valid:()=>true,epoch:()=>epoch,connector:{act:async op=>{calls.push(op);epoch='new';return {source:'adapter',result:{status:'done'}};}}}));
 assert.deepEqual(calls,['mc.goto']);
});
