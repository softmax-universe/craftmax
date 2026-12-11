import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGol01FullInventory,assertGol01HandoffIdentity,assertGol01Bodies,joinGol01CrossingArrival} from '../stories/product-gol01-contract.mjs';
test('physical body singleton rejects duplicates, wrong identity and endpoint',()=>{
 const worlds=()=>[{server:'demo-a',bodies:0,entityUuids:[],bodyIds:[]},{server:'demo-b',bodies:1,entityUuids:['[I;1,2,3,4]'],bodyIds:['h_expected']}];
 assertGol01Bodies(worlds(),'demo-b','h_expected');
 for(const mutate of [
  w=>{w[1].bodies=2;w[1].entityUuids.push('[I;5,6,7,8]');w[1].bodyIds.push('h_duplicate');},
  w=>w[1].bodyIds[0]='h_other',
  w=>{w[0].bodies=1;w[0].entityUuids.push('[I;1,2,3,4]');w[0].bodyIds.push('h_expected');},
  w=>delete w[1].entityUuids,
  w=>w[1].entityUuids.push('[I;5,6,7,8]'),
  w=>w[1].bodyIds=[]
 ]){const w=worlds();mutate(w);assert.throws(()=>assertGol01Bodies(w,'demo-b','h_expected'));}
});
const identity=()=>({name:'Pip',kind:'golem',capabilities:{moves:'walk',handoff:true},owner:{player:'owner-a',data_class:'minor',away_work:'off',delegates:[],online:true,delegation_epoch:'source-delegation',stop_epoch:'source-stop'}});
test('handoff preserves stable identity but arrival precedes owner migration and rotates endpoint epochs',()=>{
 const before=identity(),arrival=structuredClone(before);
 Object.assign(arrival.owner,{online:false,delegation_epoch:'destination-delegation',stop_epoch:'destination-stop'});
 assertGol01HandoffIdentity(arrival,before);
});
test('handoff rejects owner/class/delegation/capability drift and absent native epochs',()=>{
 for(const mutate of [x=>x.name='Other',x=>x.kind='allay',x=>x.capabilities.moves='fly',x=>x.owner.player='owner-b',x=>x.owner.data_class='adult',x=>x.owner.away_work='on',x=>x.owner.delegates.push('foreign'),x=>delete x.owner.stop_epoch,x=>x.owner.delegation_epoch='',x=>delete x.owner.online]){
  const arrival=identity();mutate(arrival);assert.throws(()=>assertGol01HandoffIdentity(arrival,identity()));
 }
});
const nativeEvent=(method,seq,data={},body='h_expected')=>({jsonrpc:'2.0',method,params:{body,seq,at:1234,data}});
const visit=(seq,data=identity())=>[
 nativeEvent('body.arrived',seq,{server:'demo-a'}),
 nativeEvent('body.appeared',seq+1,data),
 nativeEvent('mc.state',seq+2,{owner:{online:false}}),
 nativeEvent('mc.state',seq+3,{owner:{online:true}})
];
const crossingWindow=(arrivalSeq=10,reconciledSeq=13)=>({body:'h_expected',destination:'demo-a',arrivalSeq,reconciledSeq});
test('crossing joins its own native arrival, never the final good visit to that endpoint',()=>{
 for(const mutate of [x=>x.name='Other',x=>x.kind='allay',x=>x.capabilities.moves='fly',x=>x.owner.player='other',x=>x.owner.data_class='adult']){
  const bad=identity();mutate(bad);
  const events=[...visit(10,bad),nativeEvent('body.departed',20,{server:'demo-b'}),...visit(30)];
  const first=joinGol01CrossingArrival(events,crossingWindow());
  const second=joinGol01CrossingArrival(events,crossingWindow(30,33));
  assert.deepEqual(first.identity,bad);assert.throws(()=>assertGol01HandoffIdentity(first.identity,identity()));
  assertGol01HandoffIdentity(second.identity,identity());
  assert.deepEqual(first.arrivalEvents,events.slice(0,2));
  assert.deepEqual(second.arrivalEvents,events.slice(5,7));
 }
});
test('crossing window preserves endpoint-local sequence, body and identity without rewriting IDs',()=>{
 const arrived=identity();Object.assign(arrived.owner,{online:false,delegation_epoch:'native:epoch/01',stop_epoch:'native:stop/02'});
 const events=[nativeEvent('body.appeared',1,identity()),...visit(10,arrived),...visit(30),...visit(11,identity()).map(e=>({...e,params:{...e.params,body:'h_other'}}))];
 const joined=joinGol01CrossingArrival(events,crossingWindow());
 assert.deepEqual(joined.identity,arrived);assert.equal(joined.arrivalEvents[0].params.seq,10);
 assert.equal(joined.arrivalEvents[1].params.body,'h_expected');
 assertGol01HandoffIdentity(joined.identity,identity());
});
test('crossing rejects missing, ambiguous, misordered or wrong-endpoint native lifecycle evidence',()=>{
 const mutations=[
  es=>es.filter(e=>e.method!=='body.arrived'),
  es=>es.filter(e=>e.method!=='body.appeared'),
  es=>[...es,nativeEvent('body.arrived',12,{server:'demo-a'})],
  es=>[...es,nativeEvent('body.appeared',12,identity())],
  es=>[...es,nativeEvent('body.appeared',11,identity())],
  es=>[...es,nativeEvent('body.departed',12,{server:'demo-b'})],
  es=>[...es,nativeEvent('body.gone',12,{})],
  es=>{es[0].params.data.server='demo-b';return es;},
  es=>{es[0].params.body='h_other';return es;},
  es=>{es[1].params.body='h_other';return es;},
  es=>{es[0].params.seq=11;es[1].params.seq=10;return es;},
  es=>{es[1].params.seq=14;return es;},
  es=>{delete es[1].params.data;return es;}
 ];
 for(const mutate of mutations)assert.throws(()=>joinGol01CrossingArrival(mutate(visit(10)),crossingWindow()));
 // A later correct visit cannot supply either missing half of the first visit.
 for(const method of ['body.arrived','body.appeared'])assert.throws(()=>joinGol01CrossingArrival([...visit(10).filter(e=>e.method!==method),...visit(30)],crossingWindow()));
 for(const bounds of [{...crossingWindow(),arrivalSeq:undefined},{...crossingWindow(),reconciledSeq:undefined},crossingWindow(0,13),crossingWindow(10,10),crossingWindow(10,9),crossingWindow('10',13),crossingWindow(10,13.5)]){
  assert.throws(()=>joinGol01CrossingArrival(visit(10),bounds));
 }
});
test('full inventory binds all nine native golem stacks, not the three-stack excavation load',()=>{
 const inventories=[[],Array.from({length:9},()=>({item:'minecraft:dirt',count:64}))];
 assertGol01FullInventory(inventories,9);
 assert.throws(()=>assertGol01FullInventory(inventories,3));
 assert.throws(()=>assertGol01FullInventory([[],inventories[1].slice(0,3)],9));
 assert.throws(()=>assertGol01FullInventory([[],inventories[1].slice(0,8)],9));
});
