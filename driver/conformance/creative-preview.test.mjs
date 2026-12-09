// Owned disposable Paper only: no inference. RCON arranges/asserts, never builds.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,command,owner,sleep} from './fixture.mjs';
import {Connector} from '../../connector/index.mjs';
import {endpointConfig} from '../src/client.mjs';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {blockViews} from './blocks-fixture.mjs';
import {CreativeBuilds} from '../../connector/creative-build.mjs';
import {previewApproval} from '../../connector/creative-preview.mjs';
import {buildRequest} from '../src/creative-build-job.mjs';
const source={x:-6,y:78,z:7},placements=[{x:0,y:78,z:0,block:'minecraft:oak_planks'},{x:1,y:78,z:0,block:'minecraft:oak_planks'}];
const args={source,placements,revision:'ghost-v1'};
test('CB-5 Paper: maximum design uploads within wire frames and renders only at commit',{timeout:90000},async t=>{
 const f=await fixture(t),cells=[];
 for(let y=78;y<94;y++)for(let x=-8;x<8;x++)for(let z=-8;z<8;z++)cells.push({x,y,z,block:'minecraft:stone'});
 // The source chest is protected independently of the design geometry.
 const outside={x:7,y:94,z:7};
 const u=await preview(f,{op:'begin',source:outside,revision:'max-v1',count:4096});
 assert.equal(u.state,'uploading');await displays(f,0);
 const incomplete=await f.c.act('mc.preview',f.body,{op:'commit',upload:u.upload});assert.equal(incomplete.result.code,'invalid_region');
 for(let offset=0;offset<cells.length;offset+=256){
  const args={op:'append',upload:u.upload,offset,placements:cells.slice(offset,offset+256)};
  assert.ok(Buffer.byteLength(JSON.stringify({jsonrpc:'2.0',id:'a'.repeat(128),method:'act',params:{body:f.body,op:'mc.preview',args}}))<65536);
  const progress=await preview(f,args);assert.equal(progress.received,offset+256);
 }
 await displays(f,0);
 const p=await preview(f,{op:'commit',upload:u.upload});assert.equal(p.count,4096);await displays(f,4096);
 const req=buildRequest({source:outside,design:{revision:'max-v1',origin:{x:0,y:0,z:0},cells},approval:'pending'});assert.equal(p.digest,req.digest);
 await preview(f,{op:'cancel'});await displays(f,0);
 const cancelled=await preview(f,{op:'begin',source:outside,revision:'cancelled',count:4096});
 await preview(f,{op:'cancel',upload:cancelled.upload});
 const late=await f.c.act('mc.preview',f.body,{op:'append',upload:cancelled.upload,offset:0,placements:cells.slice(0,256)});assert.equal(late.result.code,'authority_revoked');
 await displays(f,0);t.diagnostic('4096 cells/16 bounded chunks, zero displays until atomic commit; cancel removes4096; stale draft refused');
});
async function production(t,f) {
 const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??new URL('./config.demo.json',import.meta.url),'utf8'));
 const ep=endpointConfig(config),root=mkdtempSync(join(tmpdir(),'cb5-paper-'));
 // Connector speaks WS; retain the selected encrypted adapter hop and its CA
 // through the same transparent fixture bridge used by the CB-3 build exam.
 let url=ep.url;
 if(new URL(url).protocol!=='ws:') {
  const {FaultProxy}=await import('../src/faultproxy.mjs');
  const proxy=await new FaultProxy({upstream:url,tls:ep.tls}).start();
  t.after(()=>proxy.close());url=proxy.url;
 }
 const c=new Connector({servers:[{id:'reference',url,token:ep.token}],minIntervalMs:1,textSafety:{root,context:()=>({owner:f.data.owner.player,available:true,policy:{data_class:'minor',reply_chars:{minor:512,adult:512},owner_online:true,reply_allowed:true}})}});
 t.after(()=>{c.stop();rmSync(root,{recursive:true,force:true});});c.start();await until(()=>c.routes.has(f.body));
 f.c={routes:c.routes,servers:c.servers,options:c.options,close:()=>c.stop(),violations:[],act:async(...args)=>{await sleep(100);return c.act(...args);}};
}
async function preview(f,p){const r=await f.c.act('mc.preview',f.body,p);assert.equal(r.result?.status,'done',JSON.stringify(r));return r.result.evidence.preview;}
async function displays(f,n){await until(()=>f.o.entities('block_display').length===n);assert.match(await f.r.run(`execute if entity @e[type=block_display,tag=craftmax_preview]`),n?/Test passed/:/Test failed/);}
async function stock(f,n){
 const rows=[];for(let slot=0;slot<27;slot++) {
  const text=await f.r.run(`data get block -6 78 7 Items[{Slot:${slot}b}]`);if(/Found no elements|No elements/.test(text))continue;
  const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);rows.push({slot,item,count});
 }
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000),bot=f.o.bot;
 try{await Promise.all([once(bot,'forcedMove',{signal:abort.signal}),f.r.run('tp Owner -6 78 5')]);}finally{clearTimeout(timer);abort.abort();}
 const Vec=bot.entity.position.constructor,at=new Vec(-6,78,7);
 await until(()=>['chest','trapped_chest','barrel'].includes(bot.blockAt(at)?.name));
 const win=await bot.openContainer(bot.blockAt(at));
 const actual=()=>win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot);
 try{await until(()=>JSON.stringify(actual())===JSON.stringify(rows));assert.deepEqual(actual(),rows);}finally{await win.close();}
 assert.deepEqual(rows,n?[{slot:0,item:'minecraft:oak_planks',count:n}]:[],'source stock conservation (owner + individual RCON slots)');
}

test('CB-5 Paper: owner-only ghost, exact approval/edit fences, confirmed survival build and cleanup',{timeout:300000},async t=>{
 const f=await fixture(t);assert.ok(f.data.capabilities.ops.includes('mc.preview'));
 const old=f.c;old.close();await old.whenClosed();await production(t,f);
 await f.r.run('tp Owner -6 78 -6');
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item]');
 await f.r.run('setblock -6 78 7 chest');await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:2}]}');
 const other=await owner({username:'Neighbor'});t.after(()=>other.quit());await f.r.run('tp Neighbor 3 78 3');
 const p=await preview(f,{op:'show',...args});await displays(f,2);
 const req=buildRequest({source,design:{revision:args.revision,origin:{x:0,y:0,z:0},cells:placements},approval:'pending'});
 assert.equal(p.digest,req.digest,'Java canonical request digest matches actual controller request');
 await sleep(300);assert.equal(other.entities('block_display').length,0,'foreign client never receives ghost');
 for(const c of placements)await blockViews(f,c,'minecraft:air');await stock(f,2);
 let denied=await f.c.act('mc.preview',f.body,{op:'consume',approval:'invented',digest:p.digest});assert.equal(denied.result.code,'authority_revoked');
 await command(other,`/helper preview ${p.id} confirm`,'stale or foreign');assert.equal((await preview(f,{op:'status'})).state,'draft');
 await command(f.o,`/helper preview ${p.id} confirm`,'confirmed');const approved=await preview(f,{op:'status'});assert.equal(approved.state,'confirmed');
 await command(f.o,`/helper preview ${p.id} move 0 0 1`,'Ghost draft');const moved=await preview(f,{op:'status'});assert.notEqual(moved.id,p.id);assert.equal(moved.state,'draft');assert.notEqual(moved.digest,p.digest);
 denied=await f.c.act('mc.preview',f.body,{op:'consume',approval:approved.approval,digest:p.digest});assert.equal(denied.result.code,'authority_revoked');
 await command(f.o,`/helper preview ${p.id} confirm`,'stale or foreign');
 await command(f.o,`/helper preview ${moved.id} rotate 1`,'Ghost draft');let edited=await preview(f,{op:'status'});assert.equal(edited.count,2);
 await command(f.o,`/helper preview ${edited.id} scale 2`,'Ghost draft');edited=await preview(f,{op:'status'});assert.equal(edited.count,16);await displays(f,16);
 await command(f.o,`/helper preview ${edited.id} cancel`,'cancelled');await displays(f,0);await stock(f,2);
 // Fresh exact artifact, then execute the unchanged typed survival controller.
 const final=await preview(f,{op:'show',...args});await command(f.o,`/helper preview ${final.id} confirm`,'confirmed');
 const confirmation=await preview(f,{op:'status'});
 const jobs=new CreativeBuilds(f.c,previewApproval(f.c));t.after(()=>jobs.close());
 const out=await jobs.start({body:f.body,source,design:{revision:args.revision,origin:{x:0,y:0,z:0},cells:placements},approval:confirmation.approval});
 await displays(f,0);
 const done=await until(()=>{const x=jobs.status({body:f.body,job_id:out.job_id});if(!jobs.active(f.body))return x;},60000);
 assert.equal(done.done,true,JSON.stringify(done));assert.equal(done.placed,2);for(const c of placements)await blockViews(f,c,c.block);await stock(f,0);
 assert.match(await f.r.run('execute if entity @e[type=item]'),/Test failed/);const inv=await f.c.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(inv.result.evidence.inventory,[]);
 assert.equal(done.cells.filter(c=>c.receipt?.op==='mc.place'&&c.receipt.code==='placed').length,2);
 await f.r.run('item replace block -6 78 7 container.0 with minecraft:oak_planks 1');await assert.rejects(stock(f,0),/source stock conservation/);
 await f.r.run('item replace block -6 78 7 container.0 with minecraft:air');await stock(f,0);
 await assert.rejects(jobs.start({body:f.body,source,design:{revision:args.revision,origin:{x:0,y:0,z:0},cells:placements},approval:confirmation.approval}),/approval_required/);
 // Terminal controller settlement releases native capacity/authority automatically.
 await until(async()=>{const r=await f.c.act('mc.preview',f.body,{op:'status'});return r.result?.code==='authority_revoked';});
 // Native final-effect fence: even an already consumed lease is not reusable after cancel.
 const leaseDraft=await preview(f,{op:'show',...args});await command(f.o,`/helper preview ${leaseDraft.id} confirm`,'confirmed');
 const leaseGrant=await preview(f,{op:'status'});
 const activeLease=await preview(f,{op:'consume',approval:leaseGrant.approval,digest:leaseGrant.digest});
 const barrier=await f.c.act('mc.stop',f.body,{}, {previewLease:activeLease.lease});assert.equal(barrier.result.code,'stopped');
 assert.equal((await preview(f,{op:'check',lease:activeLease.lease,digest:activeLease.digest})).state,'leased','exact internal barrier preserves material-wait lease');
 const wrong=await f.c.act('mc.place',f.body,{...placements[0],block:'minecraft:stone'},{previewLease:activeLease.lease});assert.equal(wrong.result.code,'authority_revoked');
 const explicit=await f.c.act('mc.stop',f.body,{});assert.equal(explicit.result.code,'stopped');
 const absence=await preview(f,{op:'cancel',lease:activeLease.lease});assert.equal(absence.state,'cancelled');
 const stale=await f.c.act('mc.place',f.body,placements[0],{previewLease:activeLease.lease});assert.equal(stale.result.code,'authority_revoked');
 for(const c of placements)await blockViews(f,c,c.block);
 // Preview custody can change without a body/route replacement. A late native
 // revoked scoped barrier must not close this socket and erase its successor.
 const successor=await preview(f,{op:'show',...args});await displays(f,2);
 const sameRoute=f.c.routes.get(f.body);
 const revoked=await f.c.act('mc.stop',f.body,{}, {safetyStop:true,previewLease:activeLease.lease});
 assert.equal(revoked.source,'adapter');assert.equal(revoked.result.code,'authority_revoked');
 assert.equal(f.c.routes.get(f.body),sameRoute);await displays(f,2);
 assert.equal((await preview(f,{op:'status'})).id,successor.id);
 assert.equal((await f.c.act('mc.stop',f.body,{}, {safetyStop:true})).result.code,'stopped');await displays(f,0);
 // Connection replacement and owner disconnect both remove all displays.
 await preview(f,{op:'show',...args});await displays(f,2);f.c.close();await displays(f,0);
 await production(t,f);
 await preview(f,{op:'show',...args});await displays(f,2);f.o.quit();
 await until(async()=>/Test failed/.test(await f.r.run('execute if entity @e[type=block_display,tag=craftmax_preview]')));
 assert.deepEqual(f.c.violations,[]);
 t.diagnostic('ghost N=2; foreign visibility=0; edit N=16; stale/foreign/duplicate grants refused; confirmed build=2/2; source2+hand0+world0+drops0 -> source0+hand0+world2+drops0; cancel/transport/owner cleanup=0');
});

test('CB-5 Paper: scoped Stop preserves unrelated follow; leased stock is material/budget bounded',{timeout:60000},async t=>{
 const f=await fixture(t);
 // The hostile fixture's act helper intentionally projects only ordinary args;
 // preserve the lease envelope explicitly through its ordinary pacing lane.
 const leased=(op,args,id)=>f.c.pacer.enqueue(f.body,()=>f.c.request(op,{body:f.body,deadline_s:10,args,preview_lease:id}));
 await f.r.run('setblock -6 78 7 chest');await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:3}]}');
 const draft=await preview(f,{op:'show',...args});await command(f.o,`/helper preview ${draft.id} confirm`,'confirmed');
 let followed=false;const follow=f.c.act('mc.follow',f.body,{dist:3,seconds:30},{deadline_s:40}).then(r=>{followed=true;return r;});
 await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.task!==null);
 const grant=await preview(f,{op:'status'}),lease=await preview(f,{op:'consume',approval:grant.approval,digest:grant.digest});
 const rejected=await leased('mc.stop',{},lease.lease);assert.equal(rejected.result.code,'authority_revoked');
 await sleep(100);assert.equal(followed,false,'scoped Stop did not cancel ordinary follow');
 await f.c.act('mc.stop',f.body,{});assert.equal((await follow).result.code,'stopped');
 const p=await preview(f,{op:'show',...args});await command(f.o,`/helper preview ${p.id} confirm`,'confirmed');
 const g=await preview(f,{op:'status'}),l=await preview(f,{op:'consume',approval:g.approval,digest:g.digest});
 for(const [item,count] of [['minecraft:diamond',1],['minecraft:oak_planks',3]]) {
  const out=await leased('mc.take',{...source,item,count},l.lease);assert.equal(out.result.code,'authority_revoked');
 }
 await stock(f,3);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 const move=await leased('mc.goto',{x:-6,y:78,z:5},l.lease);assert.equal(move.result.status,'done');
 const take=await leased('mc.take',{...source,item:'minecraft:oak_planks',count:2},l.lease);assert.equal(take.result.code,'taken');assert.equal(take.result.evidence.count,2);
 const extra=await leased('mc.take',{...source,item:'minecraft:oak_planks',count:1},l.lease);assert.equal(extra.result.code,'authority_revoked');await stock(f,1);
 const store=await leased('mc.store',{...source,item:'minecraft:oak_planks',count:2},l.lease);assert.equal(store.result.code,'stored');await stock(f,3);
 await f.c.act('mc.stop',f.body,{});
 t.diagnostic('ordinary follow survives scoped Stop; wrong-material/over-budget/repeated takes refused with source+hand conservation; unload preserved');
});

test('CB-5 Paper: supported draft moved into air stays visible but cannot approve or consume',{timeout:60000},async t=>{
 const f=await fixture(t);
 await f.r.run('setblock -6 78 7 chest');
 await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:2}]}');
 const inventory=async()=>{const r=await f.c.act('mc.query',f.body,{what:'inventory'});assert.equal(r.result.status,'done');return r.result.evidence.inventory;};
 await stock(f,2);
 const before=await inventory();
 const p=await preview(f,{op:'show',...args});await displays(f,2);
 await command(f.o,`/helper preview ${p.id} confirm`,'confirmed');
 const grant=await preview(f,{op:'status'});assert.equal(grant.state,'confirmed');
 for(const operation of [{op:'cancel'},{op:'show',...args},{op:'begin',source,revision:'replacement',count:2}])
  assert.equal((await f.c.act('mc.preview',f.body,operation)).result.code,'authority_revoked');
 // Fixture removes exactly the two observed planks before removing the chest;
 // restoration below adds exactly two, with no helper transfer or item drops.
 await f.r.run('data remove block -6 78 7 Items');
 await f.r.run('setblock -6 78 7 air');
 assert.equal((await f.c.act('mc.preview',f.body,{op:'consume',approval:grant.approval,digest:grant.digest})).result.code,'invalid_region');
 await f.r.run('setblock -6 78 7 chest');
 await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:2}]}');
 await command(f.o,`/helper preview ${p.id} move 0 4 0`,'Ghost draft');
 const floating=await preview(f,{op:'status'});assert.notEqual(floating.id,p.id);assert.equal(floating.state,'draft');
 await displays(f,2);
 await command(f.o,`/helper preview ${floating.id} confirm`,'unsupported draft');
 const refused=await preview(f,{op:'status'});assert.equal(refused.state,'draft');assert.equal(refused.approval,undefined);
 const denied=await f.c.act('mc.preview',f.body,{op:'consume',approval:grant.approval,digest:floating.digest});
 assert.equal(denied.result.code,'authority_revoked');await displays(f,2);
 for(const c of placements){await blockViews(f,c,'minecraft:air');await blockViews(f,{...c,y:c.y+4},'minecraft:air');}
 await stock(f,2);assert.deepEqual(await inventory(),before);
 // Current support is checked again after a legitimate confirmation, not cached at the click.
 await command(f.o,`/helper preview ${floating.id} move 0 -4 0`,'Ghost draft');
 const grounded=await preview(f,{op:'status'});
 await command(f.o,`/helper preview ${grounded.id} confirm`,'confirmed');
 const fresh=await preview(f,{op:'status'});
 try {
  await f.r.run('fill 0 77 0 1 77 0 air');
  const changed=await f.c.act('mc.preview',f.body,{op:'consume',approval:fresh.approval,digest:fresh.digest});
  assert.equal(changed.result.code,'no_support');await displays(f,2);
  assert.equal((await preview(f,{op:'status'})).lease,undefined);
  for(const c of placements)await blockViews(f,c,'minecraft:air');
  await stock(f,2);assert.deepEqual(await inventory(),before);
 } finally {
  await f.r.run('fill 0 77 0 1 77 0 stone');
  await command(f.o,`/helper preview ${grounded.id} cancel`,'cancelled');await displays(f,0);
 }
 t.diagnostic('unsupported transformed draft remains2 visible cells; no approval/lease, terrain or stock effects; terrain support rechecked at consume');
});

test('CB-5 Paper: refused overflow edits and native menu Stop revoke confirmed consent',{timeout:30000},async t=>{
 const f=await fixture(t);
 await f.r.run('setblock -6 78 7 chest');
 await Promise.all([once(f.o.bot,'forcedMove'),f.r.run('tp Owner -6 78 5')]);
 for(const control of ['overflow','menu-stop']) {
  const p=await preview(f,{op:'show',...args});
  await command(f.o,`/helper preview ${p.id} confirm`,'confirmed');
  const grant=await preview(f,{op:'status'});
  if(control==='overflow')await command(f.o,`/helper preview ${p.id} move 2147483647 0 0`,'edit refused');
  else {
   const opened=await f.c.act('menu.open',f.body,{title:'Ghost controls',items:[]});assert.equal(opened.result.code,'menu_opened');
   await until(()=>f.o.bot.currentWindow?.slots[26]?.name==='barrier');
   await f.o.bot.clickWindow(26,0,0);
  }
  await displays(f,0);
  const stale=await f.c.act('mc.preview',f.body,{op:'consume',approval:grant.approval,digest:p.digest});assert.equal(stale.result.code,'authority_revoked',control);
 }
 for(const c of placements)await blockViews(f,c,'minecraft:air');
});

test('CB-5 Paper: idle ghost expires within server hard lifetime; malformed cells never spawn',{timeout:150000},async t=>{
 const f=await fixture(t);const p=await preview(f,{op:'show',...args});await displays(f,2);
 const bad=await f.c.act('mc.preview',f.body,{op:'show',...args,placements:[placements[0],placements[0]]});assert.equal(bad.result.code,'invalid_region');
 // The invalid replacement did not create extra entities. No polling drives expiry.
 await sleep(120500);await displays(f,0);
 const expired=await f.c.act('mc.preview',f.body,{op:'consume',approval:'expired',digest:p.digest});assert.equal(expired.result.code,'authority_revoked');
 for(const c of placements)await blockViews(f,c,'minecraft:air');
 t.diagnostic('server-tick expiry <=120s (+ observation allowance), zero terrain mutation; duplicate cells rejected');
});
