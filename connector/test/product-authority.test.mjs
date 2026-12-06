import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveAuthority} from '../runtime/product/authority.mjs';
const config={surface:'surface:'+'1'.repeat(64),binding:{owner:'p_'+'2'.repeat(64)}};
const game=(kind,payload={},source=config.surface)=>({params:{data:{kind:'coglet.event',message:{type:'event',body:{source,kind,payload}}}}});
const appeared=()=>game('body.appeared',{owner:{player:config.binding.owner,online:true}});
test('live authority consumes the actual surface event source, not a forged coglet field',()=>{
 const a=new LiveAuthority(config);assert.throws(()=>a.authorize());a.observe(appeared());assert.doesNotThrow(()=>a.authorize());
});
test('foreign owner, offline appearance and foreign source permanently refuse',()=>{
 for(const m of [game('body.appeared',{owner:{player:'p_foreign',online:true}}),game('body.appeared',{owner:{player:config.binding.owner,online:false}}),game('body.appeared',{owner:{player:config.binding.owner,online:true}},'surface:foreign')]){
  const a=new LiveAuthority(config);assert.throws(()=>a.observe(m));assert.throws(()=>a.authorize());assert.throws(()=>a.observe(appeared()));
 }
});
test('owner offline, gone, and replacement cannot ABA-resume',()=>{
 for(const m of [game('mc.state',{owner:{online:false}}),game('mc.state',{}),game('body.gone'),appeared()]){
  const a=new LiveAuthority(config);a.observe(appeared());assert.throws(()=>a.observe(m));assert.throws(()=>a.authorize());assert.throws(()=>a.observe(appeared()));
 }
});
test('kill, stopped health and revoked grants latch before later data',()=>{
 for(const [kind,body] of [['kill',{}],['health',{state:'stopped'}],['grants',{entries:[]}]]){
  const a=new LiveAuthority(config);a.observe(appeared());assert.throws(()=>a.observe({params:{data:{kind:'coglet.'+kind,message:{body}}}}));assert.throws(()=>a.authorize());
 }
});
test('nonterminal controls never create owner authority; valid state does not regrant',()=>{
 const a=new LiveAuthority(config);a.observe({params:{data:{kind:'coglet.grants',message:{body:{entries:[{}]}}}}});assert.throws(()=>a.authorize());a.observe(appeared());a.observe(game('mc.state',{owner:{online:true}}));assert.doesNotThrow(()=>a.authorize());
 a.revoke();assert.throws(()=>a.observe(game('mc.state',{owner:{online:true}})));assert.throws(()=>a.authorize());
});
