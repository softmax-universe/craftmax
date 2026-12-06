import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {fixture, connector, agree, serverPos, until, sleep, command} from './fixture.mjs';
import {joinOwner} from '../src/owner.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url)));
const logPath=(process.env.CRAFTMAX_ACTION_LOG ?? (process.env.CRAFTMAX_STATE ? `${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl` : config.action_log ?? '~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl')).replace(/^~(?=\/)/,homedir());
const rows=()=>readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const item=(job='haul',slot=0)=>({slot,icon:'minecraft:chest',label:`Choose ${job}`,job,params:{source:'home',count:3,enabled:true,optional:null}});
const labelText=i=>typeof i.customName==='string'?i.customName:i.customName?.value;
const args=(title='Helper jobs',items=[item()])=>({title,items});
async function noChoice(c) { await assert.rejects(c.next(m=>m.method==='menu.chosen',{timeoutMs:400}),/no matching message/); }
async function open(f,a=args(),id) {
  const baseline=rows().length;
  const response=await f.c.act('menu.open',f.body,a,id?{id}:{});
  assert.equal(response.result.code,'menu_opened');
  const w=await until(()=>f.o.bot.currentWindow);
  await until(()=>w.slots[26]?.name==='barrier');
  assert.equal(w.inventoryStart,27);
  assert.equal(labelText(w.slots[26]),'Stop');
  assert.deepEqual(response.result.evidence,{slots:a.items.length});
  const row=await until(()=>rows().slice(baseline).find(r=>r.id===response.id));
  assert.deepEqual(row.result,response.result,'operator audit agrees with wire');
  return w;
}
async function close(f) { f.o.bot.closeWindow(f.o.bot.currentWindow); await sleep(150); }
async function choose(f,slot=0) { await f.o.bot.clickWindow(slot,0,0); return f.c.next(m=>m.method==='menu.chosen'); }
async function inventoryUnchanged(f) {
  assert.match(await f.r.run('data get entity Owner Inventory'),/\[\]/);
  assert.equal(f.o.bot.inventory.items().length,0);
  assert.deepEqual(f.c.violations,[]);
}
async function stranger(t,f) {
  const s=await joinOwner({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',port:Number(process.env.MC_PORT ?? config.minecraft?.port ?? 25665),username:'Stranger'});
  t.after(()=>s.quit()); await f.r.run('gamemode creative Stranger'); await f.r.run('tp Stranger 1 78 0');
  await until(()=>s.entityByUuid(f.e.uuid)); return s;
}

test('menu opens only for owner; choosing uses server-owned job/params exactly once and no items escape',async t=>{
  const f=await fixture(t),s=await stranger(t,f),at=await serverPos(f);
  await f.r.run('clear Owner');
  await s.bot.activateEntity(s.entityByUuid(f.e.uuid));
  await assert.rejects(f.c.next(m=>m.method==='mc.clicked',{timeoutMs:400}),/no matching message/);
  assert.equal(s.bot.currentWindow,null);
  await f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid)); await f.c.next(m=>m.method==='mc.clicked');
  const w=await open(f); assert.equal(w.slots[0].name,'chest'); assert.equal(labelText(w.slots[0]),'Choose haul');
  assert.equal(s.bot.currentWindow,null,'stranger never receives owner window');
  const chosen=await choose(f);
  assert.equal(chosen.params.body,f.body); assert.equal(chosen.params.data.player,f.data.owner.player);
  assert.equal(chosen.params.data.data_class,'minor'); assert.equal(chosen.params.data.job,'haul');
  assert.deepEqual(chosen.params.data.params,item().params);
  assert.ok(chosen.params.data.owner_pos); assert.ok('looking_at' in chosen.params.data);
  await until(()=>!f.o.bot.currentWindow); await noChoice(f.c);
  await inventoryUnchanged(f); await agree(f,at,.15);
});

test('close sends nothing; second open replaces first; cached open never reopens a consumed menu',async t=>{
  const f=await fixture(t); await f.r.run('clear Owner');
  const old=await open(f,args('First',[item('first')]),'menu-first');
  await close(f); await noChoice(f.c);
  await open(f,args('Old',[item('old')]),'menu-old');
  const next=await f.c.act('menu.open',f.body,args('Replacement',[item('replacement',5)]),{id:'menu-new'});
  assert.equal(next.result.code,'menu_opened');
  const w=await until(()=>f.o.bot.currentWindow?.slots[5]?.name==='chest' && f.o.bot.currentWindow);
  assert.notEqual(w.id,old.id); assert.equal(w.slots[0],null);
  f.o.bot._client.write('window_click',{windowId:old.id,stateId:0,slot:0,mouseButton:0,mode:0,changedSlots:[],cursorItem:null});
  await noChoice(f.c); assert.equal(f.o.lastError,null); assert.equal(f.o.bot.currentWindow.id,w.id);
  const chosen=await choose(f,5); assert.equal(chosen.params.data.job,'replacement');
  await until(()=>!f.o.bot.currentWindow);
  const replay=await f.c.act('menu.open',f.body,args('Replay',[item()]),{id:'menu-new'});
  assert.deepEqual(replay.result,next.result); await sleep(200); assert.equal(f.o.bot.currentWindow,null);
  await noChoice(f.c); await inventoryUnchanged(f); await agree(f,await serverPos(f),.15);
});

test('title and labels are moderated atomically; refused replacement preserves previous safe menu',async t=>{
  const f=await fixture(t),w=await open(f);
  for(const a of [args('badword title'),args('Safe',[{...item(),label:'badword label'}]),args('Safe',[{...item(),label:'https://example.com'}])]) {
    const r=await f.c.act('menu.open',f.body,a); assert.equal(r.result.code,'moderation_dropped');
    assert.equal(f.o.bot.currentWindow.id,w.id);
  }
  await close(f);
  const label='R'.repeat(150); await open(f,args('Safe',[{...item(),label}]));
  assert.equal(labelText(f.o.bot.currentWindow.slots[0]),'R'.repeat(f.c.hello.limits.reply_chars.minor));
  await close(f); await noChoice(f.c); await agree(f,await serverPos(f),.15);
});

test('duplicate slots and unavailable icons refuse before UI; slots and Stop are bounded',async t=>{
  const f=await fixture(t);
  for(const a of [args('Dup',[item('one'),item('two')]),args('Icon',[{...item(),icon:'minecraft:not_real'}]),args('Air',[{...item(),icon:'minecraft:air'}])]) {
    const r=await f.c.act('menu.open',f.body,a); assert.equal(r.result.code,'unsupported'); assert.equal(f.o.bot.currentWindow,null);
  }
  await open(f,args('Full',Array.from({length:26},(_,i)=>item(`job${i}`,i))));
  assert.equal(f.o.bot.currentWindow.slots.slice(0,27).filter(Boolean).length,27);
  await close(f); await noChoice(f.c);
  await open(f,args('Stop only',[])); await close(f); await agree(f,await serverPos(f),.15);
});

test('shift/hotbar/drop clicks and drags cannot move GUI items or choose a job',async t=>{
  const f=await fixture(t); await f.r.run('clear Owner'); const w=await open(f);
  for(const [button,mode] of [[0,1],[0,2],[0,4]]) { await f.o.bot.clickWindow(0,button,mode); await sleep(100); }
  // Drag start/end with empty cursor, sent as actual container-click packets by Mineflayer.
  for(const [slot,button] of [[-999,0],[1,1],[-999,2]]) {
    f.o.bot._client.write('window_click',{windowId:w.id,stateId:0,slot,mouseButton:button,mode:5,changedSlots:[],cursorItem:null});
  }
  await sleep(150); assert.equal(f.o.lastError,null);
  await noChoice(f.c); assert.equal(f.o.bot.currentWindow.id,w.id);
  await close(f); await inventoryUnchanged(f); await agree(f,await serverPos(f),.15);
});

test('foreign player cannot select owner window even with its numeric window id',async t=>{
  const f=await fixture(t),s=await stranger(t,f),w=await open(f);
  // A stranger's own inventory has no matching server-side menu; client-supplied id is not authority.
  s.bot._client.write('window_click',{windowId:w.id,stateId:0,slot:0,mouseButton:0,mode:0,changedSlots:[],cursorItem:null});
  await noChoice(f.c); assert.equal(s.lastError,null); assert.equal(s.bot.currentWindow,null);
  const chosen=await choose(f); assert.equal(chosen.params.data.player,f.data.owner.player);
  await agree(f,await serverPos(f),.15);
});

test('Stop cancels running task locally once, without menu.chosen or item transfer',async t=>{
  const f=await fixture(t); await f.r.run('clear Owner');
  const moving=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:2,seconds:30},{id:'menu-follow',deadline_s:40});
  await f.c.next(m=>m.method==='mc.state' && m.params.data.task==='menu-follow');
  await open(f); const start=Date.now(); await f.o.bot.clickWindow(26,0,0);
  const cancelled=await moving; assert.equal(cancelled.result.status,'cancelled'); assert.equal(cancelled.result.code,'stopped');
  assert.ok(Date.now()-start<1000,'local Stop within one second');
  const row=await until(()=>rows().find(r=>r.helper===f.body && r.id==='menu-follow'));
  assert.deepEqual(row.result,cancelled.result);
  await until(()=>!f.o.bot.currentWindow); await noChoice(f.c);
  const at=await serverPos(f); await sleep(1100); await agree(f,at,.15); await inventoryUnchanged(f);
});

test('Stop remains usable with runtime disconnected; jobs never replay and helper remains halted',async t=>{
  const f=await fixture(t),baseline=rows().length;
  const moving=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:2,seconds:30},{id:'menu-offline-follow',deadline_s:40}).catch(()=>null);
  await f.c.next(m=>m.method==='mc.state' && m.params.data.task==='menu-offline-follow'); await open(f);
  f.c.close(); await f.c.whenClosed(); await moving;
  // Existing fail-safe already cancels on socket loss. Do not weaken it merely to test Stop.
  await until(()=>rows().slice(baseline).some(r=>r.id==='menu-offline-follow' && r.result.code==='disconnected'));
  await f.o.bot.clickWindow(0,0,0); await sleep(150); assert.ok(f.o.bot.currentWindow,'disconnected job click is inert');
  const ack=new Promise(resolve=>{const on=s=>{if(s==='helper: stopped'){f.o.bot.off('messagestr',on);resolve();}};f.o.bot.on('messagestr',on);});
  await f.o.bot.clickWindow(26,0,0); await Promise.race([ack,sleep(1000).then(()=>{throw Error('local Stop unavailable without runtime');})]);
  await until(()=>!f.o.bot.currentWindow); const at=await serverPos(f); await sleep(1100);
  f.c=await connector(); await noChoice(f.c);
  const state=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body); assert.equal(state.params.data.task,null);
  await agree(f,at,.15);
});

test('kill, claim change and runtime replacement close menus and invalidate old choices',async t=>{
  const f=await fixture(t);
  for(const change of ['claim','kill','runtime']) {
    await open(f);
    if(change==='claim') await command(f.o,'/helper claim','claimed');
    if(change==='kill') { await f.r.run('helper kill all'); await f.c.next(m=>m.method==='body.gone'); await f.r.run('helper release all'); await f.c.next(m=>m.method==='body.appeared'); }
    if(change==='runtime') { const old=f.c; f.c=await connector(); await old.whenClosed(); }
    await until(()=>!f.o.bot.currentWindow); await noChoice(f.c);
  }
  await agree(f,await serverPos(f),.15);
});

test('owner unavailable or in another world cannot receive a menu',async t=>{
  const f=await fixture(t);
  await f.r.run('execute in minecraft:the_nether run tp Owner 0 80 0');
  await until(()=>f.o.bot.game.dimension==='the_nether');
  assert.equal((await f.c.act('menu.open',f.body,args())).result.code,'no_owner_online');
  assert.equal(f.o.bot.currentWindow,null);
  await f.r.run('execute in minecraft:overworld run tp Owner 0 78 0'); await until(()=>f.o.bot.game.dimension==='overworld');
  await open(f); f.o.quit(); await until(async()=>!(await f.r.run('list')).includes('Owner'));
  assert.equal((await f.c.act('menu.open',f.body,args())).result.code,'no_owner_online');
  f.o=await joinOwner({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',port:Number(process.env.MC_PORT ?? config.minecraft?.port ?? 25665)});
  assert.equal(f.o.bot.currentWindow,null); await noChoice(f.c); await agree(f,await serverPos(f),.15);
});

test('numeric params reject exponent overflow and preserve finite boundary numbers on choice',async t=>{
  const f=await fixture(t);
  for(const [i,number] of ['1e309','-1e309','9007199254740992'].entries()) {
    const request={jsonrpc:'2.0',id:`menu-number-${i}`,method:'menu.open',params:{body:f.body,deadline_s:10,args:args('Number',[{...item(),params:{n:'RAWNUMBER'}}])}};
    f.c.sendRaw(JSON.stringify(request).replace('"RAWNUMBER"',number));
    const r=await f.c.next(m=>m.id===request.id);
    assert.equal(r.error?.data.code,'bad_args'); assert.equal(f.o.bot.currentWindow,null);
  }
  const params={max:Number.MAX_SAFE_INTEGER,min:Number.MIN_SAFE_INTEGER,decimal:1.5,tiny:1e-100};
  await open(f,args('Finite',[{...item(),params}]));
  assert.deepEqual((await choose(f)).params.data.params,params);
  await agree(f,await serverPos(f),.15);
});

test('menu choice consumes selected region once, while open/close leave it for the next instruction',async t=>{
  const f=await fixture(t); const V=f.o.bot.entity.position.constructor;
  await f.r.run('item replace entity Owner weapon.mainhand with stick'); await until(()=>f.o.bot.heldItem?.name==='stick');
  for(const [i,x] of [0,1].entries()) {
    const block=await until(()=>f.o.bot.blockAt(new V(x,77,1)));
    const ack=new Promise(resolve=>{const on=s=>{if(s.includes(i===0?'first corner':'region selected')){f.o.bot.off('messagestr',on);resolve();}};f.o.bot.on('messagestr',on);});
    await f.o.bot.activateBlock(block,new V(0,1,0)); await Promise.race([ack,sleep(4000).then(()=>{throw Error('no region ack');})]);
  }
  await open(f); await close(f); await open(f);
  const chosen=await choose(f); assert.deepEqual(chosen.params.data.region,{min:{x:0,y:77,z:1},max:{x:1,y:77,z:1}});
  await until(()=>!f.o.bot.currentWindow); f.o.bot.chat('Pip, continue');
  const heard=await f.c.next(m=>m.method==='mc.heard'); assert.ok(!('region' in heard.params.data));
  await f.r.run('item replace entity Owner weapon.mainhand with air');
  await until(()=>!f.o.bot.heldItem);
  await agree(f,await serverPos(f),.15);
});
