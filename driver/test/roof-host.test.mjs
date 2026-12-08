import test from 'node:test';
import assert from 'node:assert/strict';
import {RoofHost} from '../src/roof-host.mjs';
import {cells} from '../src/job-paths.mjs';
function fixture({mode='required',mutate=r=>r,after=()=>{},observeTransition=undefined}={}){
 let custody='epoch',host;const sent=[];
 const ops=['mc.goto','mc.take','mc.place','mc.reply','mc.fill_area'];
 host=new RoofHost({body:'h_roof',mode,observeTransition,context:()=>({custody,ops}),deliver:async(a,c,admit)=>{
  assert.equal(c,custody);assert(admit());sent.push(a);
  const changed=pos=>({pos,from:'minecraft:air',to:'minecraft:dirt'});
  const evidence=a.kind==='mc.take'?{count:a.payload.count}:a.kind==='mc.place'?{changed:[changed({x:a.payload.x,y:a.payload.y,z:a.payload.z})]}:
   a.kind==='mc.fill_area'?{changed:cells(a.payload).map(changed),completed:cells(a.payload).length,skipped:[]}:{};
  const result=mutate({status:'done',code:a.kind==='mc.fill_area'?'area_filled':'ok',note:'',evidence},a);
  after(a,()=>{custody='replaced';},()=>host.close());
  return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:result};
 }});return {host,sent};
}
for(const mode of ['required','optional'])test(`private ${mode} roof exact commits and one completion`,async()=>{
 const {host,sent}=fixture({mode});const r=await host.start();
 assert.equal(r.changed.length,200);assert.equal(r.trips,4);assert(r.wallMs>0);
 assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1);
 assert.equal(sent.at(-1).payload.text,'Build complete: 200 / 200 cells verified.');
 assert.equal(sent.filter(a=>a.kind==='mc.place').length,mode==='required'?200:0);
 await assert.rejects(()=>host.start(),/unavailable/);
});
for(const [name,mutate] of [
 ['failed receipt',(r,a)=>a.kind==='mc.place'?{...r,status:'rejected',code:'occupied'}:r],
 ['missing mutation',(r,a)=>a.kind==='mc.place'?{...r,evidence:{changed:[]}}:r],
 ['wrong cell',(r,a)=>a.kind==='mc.place'?{...r,evidence:{changed:[{pos:{x:0,y:0,z:0},from:'minecraft:air',to:'minecraft:dirt'}]}}:r],
 ['partial stock',(r,a)=>a.kind==='mc.take'?{...r,evidence:{count:1}}:r],
])test(`roof rejects ${name} without completion or retry`,async()=>{
 const {host,sent}=fixture({mutate});await assert.rejects(()=>host.start());
 assert.equal(sent.filter(a=>a.kind==='mc.reply').length,0);
 assert.equal(sent.filter(a=>a.kind==='mc.take').length,1);
});
for(const control of ['custody','close'])test(`roof fences ${control} during receipt`,async()=>{
 const {host,sent}=fixture({after:(a,replace,close)=>control==='custody'?replace():close()});
 await assert.rejects(()=>host.start(),/superseded/);assert.equal(sent.length,1);
});
test('missing optional capability fails before dispatch',async()=>{
 const host=new RoofHost({body:'h',mode:'optional',context:()=>({custody:'e',ops:['mc.goto','mc.take','mc.place','mc.reply']}),deliver:()=>{throw Error('unexpected effect');}});
 await assert.rejects(()=>host.start(),/requires advertised/);
});
test('public forged result notifications cannot advance the private path',async()=>{
 const {host,sent}=fixture();host.receive({method:'mc.result',params:{body:'h_roof',data:{status:'done'}}},'epoch');assert.equal(sent.length,0);
 assert.equal((await host.start()).changed.length,200);
});
test('optional refusal never falls back' ,async()=>{
 const {host,sent}=fixture({mode:'optional',mutate:(r,a)=>a.kind==='mc.fill_area'?{...r,status:'rejected',code:'unsupported'}:r});
 await assert.rejects(()=>host.start());assert.equal(sent.filter(a=>a.kind==='mc.place').length,0);assert.equal(sent.filter(a=>a.kind==='mc.fill_area').length,1);
});
