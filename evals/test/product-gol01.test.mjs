import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGol01HandoffIdentity} from '../stories/product-gol01-contract.mjs';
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
