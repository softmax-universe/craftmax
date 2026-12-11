import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGol01HandoffIdentity,assertGol01Bodies} from '../stories/product-gol01-contract.mjs';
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
