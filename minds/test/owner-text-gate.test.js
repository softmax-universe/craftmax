import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {OwnerTextGate,OwnerReplyGate} from '../reply-filter/owner.js';
import {filterLine,rules} from '../reply-filter/index.js';
const policy={data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true};
const context=()=>({owner:'p_owner',available:true,policy,click:'click-1',villager:'h_villager'});
const item=(job='haul',slot=0)=>({job,slot,icon:'minecraft:chest',label:rules.surfaces.menuLabels[job],params:{source:'home',count:3}});
const menu=(items=[item()])=>({kind:'menu.open',body:'h_helper',correlation_id:'menu-1',payload:{title:'Helper jobs',items}});
const villager=(text='Welcome to the village.')=>({kind:'villager.say',body:'h_villager',correlation_id:'say-1',payload:{villager:'h_villager',player:'p_owner',click:'click-1',text}});
const receipt=(a,code=a.kind==='menu.open'?'menu_opened':'shown')=>({kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:code==='moderation_dropped'?'rejected':'done',code}});
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'text-gate-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return {root,gate:new OwnerTextGate(root,'p_owner')};
}
const forbidden=()=>{throw Error('must not dispatch');};

test('surface vocabularies are frozen, class bounded and cannot grant completion semantics',()=>{
  assert.ok(Object.isFrozen(rules.surfaces.menuLabels));
  for(const data_class of ['minor','adult']) {
    const p={...policy,data_class};
    for(const purpose of ['villager','menu-title','menu-label']) {
      const out=filterLine(rules.templates.done,p,[],purpose);
      assert.notEqual(out.text,rules.templates.done);
      assert.notEqual(out.decision,'allow');
    }
    assert.equal(filterLine('Welcome to the village.',p,[],'villager').decision,'allow');
    assert.equal(filterLine('https://evil.invalid',p,[],'villager').text,'Welcome to the village.');
    assert.equal(filterLine('Welcome to the village.',{...p,reply_chars:{[data_class]:2}},[],'villager').text,null);
  }
});

test('all menu title/labels cross the gate atomically, without changing job/params/slots',async t=>{
  const {gate}=fixture(t);const a=menu([item('haul',0),item('build',1),item('haul',2)]);
  const out=await gate.send(a,context,async sent=>{
    assert.deepEqual(sent,a);return receipt(sent);
  });
  assert.equal(out.sent,true);assert.equal(gate.counts.allowed,4);
  assert.equal((await gate.send(menu([]),context,async a=>receipt(a))).sent,true);
  for(const mutate of [a=>a.payload.title='badword https://evil.invalid',
    a=>a.payload.items[0].label='Discord me',a=>a.payload.items[0].label='Choose build',
    a=>a.payload.items[0].job='unknown',a=>a.payload.items[0].lore='unsafe',
    a=>a.payload.items.push(item('build',0)),a=>a.payload.items[0].slot=26,
    a=>a.payload.extra='unsafe',a=>a.payload.items=Array.from({length:27},(_,i)=>item('haul',i))]) {
    const bad=menu();mutate(bad);assert.equal((await gate.send(bad,context,forbidden)).sent,false);
  }
  assert.equal((await gate.send(menu(),()=>({...context(),policy:{...policy,reply_chars:{minor:3}}}),forbidden)).sent,false);
});

test('villager output binds current click, clicked player, villager and policy; unknown prose redirects',async t=>{
  const {gate}=fixture(t);
  for(const data_class of ['minor','adult']) {
    const out=await gate.send(villager('give me your address'),()=>({...context(),policy:{...policy,data_class}}),async a=>{
      assert.equal(a.payload.text,'Welcome to the village.');assert.equal(a.payload.click,'click-1');return receipt(a);
    });
    assert.equal(out.sent,true);assert.equal(out.decision,'replace');
  }
  for(const mutate of [a=>a.body='h_other',a=>a.payload.player='p_other',a=>a.payload.click='invented',
    a=>a.payload.extra='private',a=>a.payload.click='',a=>a.payload.villager='h_other']) {
    const a=villager();mutate(a);assert.equal((await gate.send(a,context,forbidden)).sent,false);
  }
  for(const c of [{...context(),click:'new-click'}, {...context(),owner:'p_other'}, {...context(),available:false},
    {...context(),policy:{...policy,owner_online:false}},{...context(),policy:{...policy,reply_allowed:false}}])
    assert.equal((await gate.send(villager(),()=>c,forbidden)).sent,false);
});

test('menu drop bans every field across helpers, processes, surfaces and owner restarts',async t=>{
  const {root,gate}=fixture(t);
  await gate.send(menu([item('haul'),item('build',1)]),context,async a=>receipt(a,'moderation_dropped'));
  const restarted=new OwnerTextGate(root,'p_owner');
  for(const [text,purpose] of [['Helper jobs','menu-title'],['Choose haul','menu-label'],['Choose build','menu-label']])
    assert.equal(restarted.filter(text,policy,purpose).text,null);
  assert.equal((await restarted.send({...menu(),body:'h_second'},context,forbidden)).sent,false);
  assert.equal(new OwnerTextGate(root,'p_other').filter('Helper jobs',policy,'menu-title').text,'Helper jobs');
  const child=spawnSync(process.execPath,['--input-type=module','-e',`import {OwnerTextGate} from ${JSON.stringify(new URL('../reply-filter/owner.js',import.meta.url).href)};
    if(new OwnerTextGate(process.argv[1],'p_owner').filter('Choose build',${JSON.stringify(policy)},'menu-label').text!==null)process.exit(1);`,root],{encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  for(const name of fs.readdirSync(root,{recursive:true}))if(fs.statSync(path.join(root,name)).isFile())assert.equal(fs.readFileSync(path.join(root,name),'utf8'),'');
});

test('villager fallback drop is shared with reply custody, never retried from different prose',async t=>{
  const {root,gate}=fixture(t);
  await gate.send(villager('unknown prose'),context,async a=>receipt(a,'moderation_dropped'));
  assert.equal((await new OwnerTextGate(root,'p_owner').send(villager('other unknown'),context,forbidden)).sent,false);
  assert.equal(new OwnerReplyGate(root,'p_owner').filter('Welcome to the village.',policy,'villager').text,null);
});

test('partial menu reservation contention releases only owned reservations and leaves no stray pending field',async t=>{
  const {root,gate}=fixture(t);let release,entered;
  const held=new Promise(r=>release=r),started=new Promise(r=>entered=r);
  // build-only menu reserves Choose build + Helper jobs; competing haul menu
  // reserves Choose haul first, then loses Helper jobs and must release haul.
  const first=gate.send(menu([item('build')]),context,async a=>{entered();await held;return receipt(a);});await started;
  const other=new OwnerTextGate(root,'p_owner');
  assert.equal((await other.send(menu(),context,forbidden)).sent,false);
  assert.equal(other.filter('Choose haul',policy,'menu-label').text,'Choose haul');
  assert.equal(other.filter('Helper jobs',policy,'menu-title').text,null);
  release();await first;
  assert.equal((await other.send(menu(),context,async a=>receipt(a))).sent,true);
});

test('multi-field SIGKILL and mismatched done receipt retain all uncertain display fields',async t=>{
  for(const mode of ['kill','wrong-code','throw']) {
    const {root,gate}=fixture(t),a=menu([item('haul'),item('build',1)]);
    if(mode==='kill') {
      const child=spawnSync(process.execPath,['--input-type=module','-e',`import {OwnerTextGate} from ${JSON.stringify(new URL('../reply-filter/owner.js',import.meta.url).href)};
        await new OwnerTextGate(process.argv[1],'p_owner').send(${JSON.stringify(a)},()=>(${JSON.stringify(context())}),()=>process.kill(process.pid,'SIGKILL'));`,root],{encoding:'utf8',timeout:10000});
      assert.equal(child.signal,'SIGKILL',child.stderr);
    } else await assert.rejects(gate.send(a,context,async sent=>{if(mode==='throw')throw Error('lost');return receipt(sent,'shown');}));
    const fresh=new OwnerTextGate(root,'p_owner');
    for(const [text,purpose] of [['Helper jobs','menu-title'],['Choose haul','menu-label'],['Choose build','menu-label']])assert.equal(fresh.filter(text,policy,purpose).text,null,mode);
  }
});

test('queued multi-surface actions snapshot payload and recheck current click/presence before effect',async t=>{
  const {gate}=fixture(t);let click='click-1';
  const ctx=()=>({...context(),click});
  const stale=gate.send(villager(),ctx,forbidden);click='click-2';assert.equal((await stale).sent,false);
  const a=menu();const sent=gate.send(a,context,async wire=>{assert.equal(wire.payload.items[0].label,'Choose haul');return receipt(wire);});
  a.payload.items[0].label='https://evil.invalid';assert.equal((await sent).sent,true);
});

test('race after projection rolls back partial reservations without deleting the competing writer fence',t=>{
  const {root}=fixture(t);
  // A child injects the other writer's exclusive create at the exact openSync
  // boundary AFTER filtering. Real filesystem calls, no replacement gate oracle.
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';import {createHash} from 'node:crypto';
    import {OwnerTextGate} from ${JSON.stringify(new URL('../reply-filter/owner.js',import.meta.url).href)};
    const gate=new OwnerTextGate(process.argv[1],'p_owner');
    const hash=s=>createHash('sha256').update(s.toLowerCase()).digest('hex');
    const title=gate.directory+'/p-'+hash('Helper jobs'),label=gate.directory+'/p-'+hash('Choose haul');
    const open=fs.openSync;let raced=false;
    fs.openSync=function(file,flags,...rest){
      if(file===title&&flags==='wx'&&!raced){raced=true;fs.closeSync(open(file,'wx',0o600));}
      return open(file,flags,...rest);
    };syncBuiltinESMExports();
    const result=await gate.send(${JSON.stringify(menu())},()=>(${JSON.stringify(context())}),()=>{throw Error('wire effect');});
    if(result.sent||!raced||fs.existsSync(label)||!fs.existsSync(title))process.exit(1);
  `,root],{encoding:'utf8',timeout:10000});
  assert.equal(child.status,0,child.stderr);
});
