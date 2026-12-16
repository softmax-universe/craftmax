import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {getEventListeners} from 'node:events';
import {HelperUI} from '../owner/helper-ui.mjs';
import {PlayerOwner} from '../owner/player.mjs';
const menu={title:'Jobs',items:[{slot:3,job:'haul',label:'Haul',icon:'minecraft:chest'}]};
function fixture(options={}) {
  const bot=new EventEmitter(), e={id:7,uuid:'entity',position:{}};
  Object.assign(bot,{entities:{7:e},entity:{position:{distanceTo:()=>1}},currentWindow:null});
  const owner={bot,client:{entityByUuid:()=>bot.entities[7]}};
  const w=Object.assign(new EventEmitter(),{title:'Jobs',inventoryStart:27,slots:Array(63).fill(null)});
  w.slots[3]={name:'chest',customName:'Haul'}; w.slots[26]={name:'barrier',customName:'Stop'};
  const calls=[];
  bot.activateEntity=async target=>{calls.push(['activate',target]); bot.currentWindow=w; bot.emit('windowOpen',w);};
  bot.clickWindow=async(...args)=>{calls.push(args); bot.currentWindow=null;bot.emit('windowClose',w);};
  const ui=new HelperUI({helper:'body',entityUuid:'entity',menu,timeoutMs:30,...options});
  return {bot,e,owner,w,calls,ui};
}
function clean(f) { assert.equal(f.bot.eventNames().length,0); assert.equal(f.w.eventNames().length,0); }
test('PlayerOwner constructs real UI from explicit configuration',()=>{
  const p=new PlayerOwner({}, {helperUI:{helper:'body',entityUuid:'entity',menu}});
  assert.ok(p.helperUI instanceof HelperUI);
});
test('real API surface selects exact slot once',async()=>{
  const f=fixture(); await f.ui.clickHelper(f.owner,{helper:'body'});
  await f.ui.chooseMenu(f.owner,{job:'haul'}); assert.deepEqual(f.calls,[['activate',f.e],[3,0,0]]);
  await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/stale/); clean(f);
});
test('foreign/absent helpers and existing windows have no input',async()=>{
  for(const change of [f=>{},f=>{f.bot.entities={};},f=>{f.bot.currentWindow=f.w;}]) {
    const f=fixture(); change(f);
    await assert.rejects(f.ui.clickHelper(f.owner,{helper:f.bot.entities[7] && !f.bot.currentWindow?'foreign':'body'}));
    assert.deepEqual(f.calls,[]);clean(f);
  }
});
test('missing, mutated, replaced and ambiguous menus never click',async()=>{
  for(const change of [f=>{f.bot.currentWindow=null;},f=>{f.bot.currentWindow={...f.w};},f=>{f.w.slots[3].customName='Other';},f=>{f.bot.entities[7]={...f.e};}]) {
    const f=fixture(); await f.ui.clickHelper(f.owner,{helper:'body'});change(f);
    await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}));assert.equal(f.calls.length,1);clean(f);
  }
  const f=fixture({menu:{...menu,items:[...menu.items,{...menu.items[0],slot:4}]}});
  f.w.slots[4]={...f.w.slots[3]};await f.ui.clickHelper(f.owner,{helper:'body'});
  await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/ambiguous/);clean(f);
});
test('bounded waits, abort, disconnect and replacement clean listeners',async()=>{
  for(const action of ['timeout','abort','end','replace','gone','error']) {
    const f=fixture(), ac=new AbortController(); f.bot.activateEntity=async()=>{};
    const pending=f.ui.clickHelper(f.owner,{helper:'body'},{signal:ac.signal});
    const rejected=assert.rejects(pending);
    if(action==='abort')ac.abort(new Error('cancelled'));
    if(action==='end')f.bot.emit('end');
    if(action==='error')f.bot.emit('error',new Error('connection failed'));
    if(action==='gone')f.bot.emit('entityGone',f.e);
    if(action==='replace') {const other=Object.assign(new EventEmitter(),{slots:[]});f.bot.currentWindow=other;f.bot.emit('windowOpen',other);f.bot.currentWindow=f.w;f.bot.emit('windowOpen',f.w);}
    await rejected;clean(f);assert.equal(getEventListeners(ac.signal,'abort').length,0);
  }
});
test('in-emission abort and disconnect cannot recreate selection authority',async()=>{
  for(const action of ['abort','end']) {
    const f=fixture(), ac=new AbortController();
    const cancel=()=>action==='abort'?ac.abort(new Error('cancelled')):f.bot.emit('end');
    f.bot.on('windowOpen',cancel);
    await assert.rejects(f.ui.clickHelper(f.owner,{helper:'body'},{signal:ac.signal}));
    f.bot.off('windowOpen',cancel);
    await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/stale/);
    assert.equal(f.calls.length,1);clean(f);
    assert.equal(getEventListeners(ac.signal,'abort').length,0);
  }
});
test('overdue timers cannot extend opening deadline or binding TTL',async()=>{
  const stall=()=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60);
  const f=fixture({timeoutMs:20});await f.ui.clickHelper(f.owner,{helper:'body'});stall();
  await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/stale/);
  assert.equal(f.calls.length,1);clean(f);
  const late=fixture({timeoutMs:20});late.bot.activateEntity=()=>{};
  const pending=late.ui.clickHelper(late.owner,{helper:'body'});stall();
  late.bot.currentWindow=late.w;late.bot.emit('windowOpen',late.w);
  await assert.rejects(pending,/timeout/);
  await assert.rejects(late.ui.chooseMenu(late.owner,{job:'haul'}),/stale/);clean(late);
});
test('late activate resolution after abort cannot select',async()=>{
  const f=fixture(), ac=new AbortController(); let release;
  f.bot.activateEntity=()=>new Promise(r=>{release=r;});
  const p=f.ui.clickHelper(f.owner,{helper:'body'},{signal:ac.signal});ac.abort();await assert.rejects(p);
  release();f.bot.currentWindow=f.w;f.bot.emit('windowOpen',f.w);
  await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}));clean(f);
});
test('closed, replaced, expired and lost-helper bindings cannot be revived',async()=>{
  for(const event of ['windowOpen','windowClose','entityGone','end','expiry']) {
    const f=fixture();await f.ui.clickHelper(f.owner,{helper:'body'});
    if(event==='expiry') await new Promise(r=>setTimeout(r,50));
    else f.bot.emit(event,event==='entityGone'?f.e:f.w);
    await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/stale/);clean(f);
  }
});
test('partial windows converge, mismatches time out and missing jobs never click',async()=>{
  const f=fixture(); const item=f.w.slots[3];f.w.slots[3]=null;
  const p=f.ui.clickHelper(f.owner,{helper:'body'}); f.w.slots[3]=item;f.w.emit('updateSlot',3);await p;
  await assert.rejects(f.ui.chooseMenu(f.owner,{job:'ha'}),/absent/);clean(f);
  for(const mutate of [w=>{w.title='Other';},w=>{w.slots[26]=null;},w=>{w.slots[0]={name:'chest'};}]) {
    const f=fixture();mutate(f.w);await assert.rejects(f.ui.clickHelper(f.owner,{helper:'body'}),/timeout/);clean(f);
  }
});
test('hung click is bounded and single-use, including abort and concurrency',async()=>{
  for(const abort of [false,true]) {
    const f=fixture(),ac=new AbortController();await f.ui.clickHelper(f.owner,{helper:'body'});
    f.bot.clickWindow=()=>new Promise(()=>{});
    const p=f.ui.chooseMenu(f.owner,{job:'haul'},{signal:ac.signal});
    await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/busy/);
    if(abort) ac.abort();await assert.rejects(p);clean(f);
    assert.equal(getEventListeners(ac.signal,'abort').length,0);
    await assert.rejects(f.ui.chooseMenu(f.owner,{job:'haul'}),/stale/);
  }
});
