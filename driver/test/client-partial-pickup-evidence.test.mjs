import test from 'node:test';
import assert from 'node:assert/strict';
import {partialPickupCount} from '../../client-adapter/partial-pickup.mjs';
const observation=n=>({inventory:[...Array.from({length:35},(_,i)=>({slot:i+9,name:'stone',count:64})),{slot:44,name:'dirt',count:n}]});
const sources=[{id:2,name:'dirt',count:3}],updates=[{slot:44,item:'dirt',count:64}];
test('capacity-limited pickup requires authoritative changed player slot without inventing collect',()=>{
 assert.equal(partialPickupCount(observation(63),observation(64),sources,updates,'minecraft:dirt'),1);
});
for(const variant of ['no-packet','wrong-count','wrong-item','wrong-slot','multiple-drops','not-partial','not-full','other-change']) test(`partial pickup rejects ${variant}`,()=>{
 const a=observation(63),b=observation(64);let s=sources,u=updates;
 if(variant==='no-packet') u=[];
 if(variant==='wrong-count') u=[{slot:44,item:'dirt',count:63}];
 if(variant==='wrong-item') u=[{slot:44,item:'stone',count:64}];
 if(variant==='wrong-slot') u=[{slot:43,item:'dirt',count:64}];
 if(variant==='multiple-drops') s=[...sources,...sources];
 if(variant==='not-partial') s=[{...sources[0],count:1}];
 if(variant==='not-full') b.inventory.at(-1).count=63;
 if(variant==='other-change') b.inventory[0].count=63;
 assert.equal(partialPickupCount(a,b,s,u,'minecraft:dirt'),0);
});
