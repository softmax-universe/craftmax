// Owned disposable Paper qualification; RCON only arranges/grades inventories.
import test from 'node:test';
import assert from 'node:assert/strict';
import {productFixture} from '../stories/product-fixture.mjs';
import {setHand,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {until} from '../../driver/conformance/fixture.mjs';
const enabled=process.env.CRAFTMAX_GIVE_PAPER==='1';
for(const dataClass of ['minor','adult'])test(`required owner transfer full/partial/components/replay ${dataClass}`,{skip:!enabled,timeout:120000},async t=>{
 const f=await productFixture(t,{dataClass});
 await f.r.run('clear Owner');
 await setHand(f,'minecraft:cobblestone',16);
 const args={item:'minecraft:cobblestone',count:16},id=`give-components-${dataClass}`;
 // Component-bearing stack must arrive unchanged rather than stack with plain cobble.
 await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with minecraft:cobblestone[minecraft:custom_data={craftmax_give:1}] 16`);
 const first=await f.session.connector.act('mc.give',f.body,args,{id});assert.equal(first.result.code,'given');assert.equal(first.result.evidence.given,16);
 await handViews(f,null);
 await until(()=>f.o.bot.inventory.items().filter(s=>s.name==='cobblestone').reduce((n,s)=>n+s.count,0)===16);
 assert.match(await f.r.run('execute if items entity Owner container.* minecraft:cobblestone[minecraft:custom_data~{craftmax_give:1}]'),/Test passed/);
 const duplicate=await f.session.connector.act('mc.give',f.body,args,{id});assert.deepEqual(duplicate.result,first.result);await handViews(f,null);
 // Every storage slot full except one compatible stack with a single free item.
 for(let i=0;i<36;i++)await f.r.run(`item replace entity Owner ${i<9?'hotbar.'+i:'inventory.'+(i-9)} with stone 64`);
 await f.r.run('item replace entity Owner hotbar.0 with cobblestone 63');await setHand(f,'minecraft:cobblestone',16);
 const partial=await f.session.act('mc.give',f.body,args);assert.equal(partial.code,'given');assert.equal(partial.evidence.given,1);await handViews(f,{item:args.item,count:15});
 await until(()=>f.o.bot.inventory.slots[36]?.count===64);
 const full=await f.session.act('mc.give',f.body,args);assert.equal(full.status,'rejected');assert.equal(full.code,'inventory_full');await handViews(f,{item:args.item,count:15});
 assert.match(await f.r.run('execute if data entity Owner Inventory[{Slot:0b,id:"minecraft:cobblestone",count:64}]'),/Test passed/);
 assert.deepEqual(f.c.violations,[]);
});
for(const dataClass of ['minor','adult'])test(`required owner transfer protection/deadline/reach denial ${dataClass}`,{skip:!enabled,timeout:120000},async t=>{
 let f;t.after(()=>f?.r.run('cmprotect off'));f=await productFixture(t,{dataClass});
 const item='minecraft:cobblestone',args={item,count:16};
 await f.r.run('clear Owner');await until(()=>f.o.bot.inventory.items().length===0);await setHand(f,item,16);
 for(const mode of ['open-deny','click-deny']){
  assert.match(await f.r.run(`cmprotect ${mode}`),new RegExp(`mode=${mode}`));
  const r=await f.session.act('mc.give',f.body,args);assert.equal(r.status,'failed');assert.equal(r.code,'interrupted');
  await handViews(f,{item,count:16});assert.equal(f.o.bot.inventory.items().length,0);
  assert.match(await f.r.run('cmprotect status'),new RegExp(`${mode==='open-deny'?'open':'click'}:Owner`));
 }
 await f.r.run('cmprotect slow');
 const late=await f.session.act('mc.give',f.body,args,1);assert.equal(late.status,'timed_out');assert.equal(late.code,'deadline');
 await handViews(f,{item,count:16});assert.equal(f.o.bot.inventory.items().length,0);
 await f.r.run('tp Owner 6 78 0');await until(()=>f.o.bot.entity.position.x>5);
 const far=await f.session.act('mc.give',f.body,args);assert.equal(far.status,'rejected');assert.equal(far.code,'out_of_reach');
 await handViews(f,{item,count:16});assert.equal(f.o.bot.inventory.items().length,0);
 assert.deepEqual(f.c.violations,[]);
});

